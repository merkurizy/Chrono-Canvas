/**
 * Museum API service layer for ChronoCanvas.
 *
 * Talks to two keyless, CORS-enabled open-access APIs and normalizes their
 * responses into one artwork shape the UI can render:
 *
 *   - Art Institute of Chicago — https://api.artic.edu/docs/
 *     Elasticsearch-backed search. Filters public-domain works by place,
 *     date overlap and image availability in a single request.
 *   - The Met Collection API — https://metmuseum.github.io/
 *     v1.1 search returns object IDs (paginated with `offset` / `limit`);
 *     each object's details are fetched from the v1 object endpoint.
 *
 * Both museums are asked in parallel and their results are interleaved. A
 * failure on one side degrades gracefully: works from the other museum are
 * still returned alongside a warning (the UI shows it as a notice). Only when
 * both sources fail does `searchArtworks` throw.
 *
 * Every network response is memoized in a small in-memory LRU cache so
 * shifting filters back and forth (or re-mounting the gallery) stays swift
 * and respects the museums' rate limits. Pass an `AbortSignal` to cancel
 * in-flight requests when filters change.
 */

import { formatYearShort } from '../utils/timeline.js'
import { resolveMuseumPlaces } from './placeNames.js'

const AIC_BASE = 'https://api.artic.edu/api/v1'
const AIC_IIIF_BASE = 'https://www.artic.edu/iiif/2'
const AIC_USER_AGENT = 'ChronoCanvas/0.1 (static client-side art explorer)'
const AIC_PAGE_WEBSITE = 'https://www.artic.edu/artworks'

const MET_BASE = 'https://collectionapi.metmuseum.org/public/collection'
const MET_OBJECTS_PAGE = 'https://www.metmuseum.org/art/collection/search'

export const DEFAULT_PAGE_SIZE = 10

export const SOURCE_LABELS = {
  aic: 'Art Institute of Chicago',
  met: 'The Met',
}

/*
 * The Art Institute's search endpoint paginates with `page` (not `offset`),
 * so every request uses the same page size and pages advance in lockstep.
 */
const AIC_BATCH_LIMIT = 5

const AIC_FIELDS = [
  'id',
  'title',
  'image_id',
  'is_public_domain',
  'artist_title',
  'artist_display',
  'place_of_origin',
  'date_start',
  'date_end',
  'date_display',
  'medium_display',
  'department_title',
  'classification_title',
  'credit_line',
  'main_reference_number',
  'thumbnail',
  'short_description',
  'color',
  'colorfulness',
].join(',')

const REQUEST_TIMEOUT_MS = 15000
const AIC_SEARCH_TTL_MS = 5 * 60 * 1000
const MET_SEARCH_TTL_MS = 5 * 60 * 1000
const MET_OBJECT_TTL_MS = 30 * 60 * 1000
const CACHE_LIMIT = 160

/* --------------------------------------------------------------------------
   Small utilities
   -------------------------------------------------------------------------- */

export function isAbortError(error) {
  return error?.name === 'AbortError'
}

/** Human-readable, user-facing reason for a failed request. */
export function describeMuseumError(error) {
  if (!error) return 'Something went wrong.'
  if (error.name === 'TimeoutError') return 'The request timed out.'
  if (error.status === 429) return 'The museum is rate-limiting requests (HTTP 429).'
  if (error.status === 403) return 'The museum declined the request (HTTP 403).'
  if (error.status >= 500) return `The museum is having trouble (HTTP ${error.status}).`
  if (error.status) return `The museum returned HTTP ${error.status}.`
  if (error instanceof TypeError) return 'The network request failed.'
  return 'The museum could not be reached.'
}

function createLruCache(limit = CACHE_LIMIT) {
  const store = new Map()
  return {
    get(key) {
      const entry = store.get(key)
      if (!entry) return undefined
      if (entry.expiresAt <= Date.now()) {
        store.delete(key)
        return undefined
      }
      // Refresh recency.
      store.delete(key)
      store.set(key, entry)
      return entry.value
    },
    set(key, value, ttlMs) {
      if (store.has(key)) store.delete(key)
      store.set(key, { value, expiresAt: Date.now() + ttlMs })
      if (store.size > limit) {
        const oldest = store.keys().next().value
        store.delete(oldest)
      }
    },
    clear() {
      store.clear()
    },
  }
}

const searchCache = createLruCache()
const objectCache = createLruCache(240)

/** Combine an external AbortSignal with a per-request timeout when supported. */
function withTimeout(signal, timeoutMs = REQUEST_TIMEOUT_MS) {
  const timeout = AbortSignal.timeout?.(timeoutMs)
  if (!timeout) return signal
  if (!signal) return timeout
  if (typeof AbortSignal.any === 'function') return AbortSignal.any([signal, timeout])
  return signal
}

async function fetchJson(url, { signal, headers, cache, ttlMs } = {}) {
  const cacheKey = url
  if (cache) {
    const cached = cache.get(cacheKey)
    if (cached !== undefined) return cached
  }

  const response = await fetch(url, {
    signal: withTimeout(signal),
    headers,
    // The Art Institute's CDN rejects cross-origin requests that carry a
    // localhost Referer, so never send one to the museum APIs.
    referrerPolicy: 'no-referrer',
  })

  if (!response.ok) {
    const error = new Error(`Request failed with HTTP ${response.status}`)
    error.status = response.status
    throw error
  }

  const data = await response.json()
  if (cache) cache.set(cacheKey, data, ttlMs)
  return data
}

function formatDateFallback(start, end) {
  const startOk = Number.isFinite(start)
  const endOk = Number.isFinite(end)
  if (!startOk && !endOk) return ''
  if (startOk && endOk && start === end) return formatYearShort(start)
  if (startOk && endOk) return `${formatYearShort(start)}–${formatYearShort(end)}`
  return formatYearShort(startOk ? start : end)
}

function intersectsRange(start, end, from, to) {
  const startOk = Number.isFinite(start)
  const endOk = Number.isFinite(end)
  if (!startOk && !endOk) return false
  const effectiveStart = startOk ? start : end
  const effectiveEnd = endOk ? end : start
  return effectiveEnd >= from && effectiveStart <= to
}

function firstLine(text) {
  return String(text ?? '').split('\n')[0].trim()
}

/* --------------------------------------------------------------------------
   Art Institute of Chicago
   -------------------------------------------------------------------------- */

function buildAicUrl({ places, from, to, page }) {
  const parts = [
    'query[bool][must][0][term][is_public_domain]=true',
    `query[bool][must][1][range][date_end][gte]=${from}`,
    `query[bool][must][2][range][date_start][lte]=${to}`,
  ]

  if (places?.length === 1) {
    parts.push(
      `query[bool][must][3][term][place_of_origin.keyword]=${encodeURIComponent(places[0])}`,
    )
  } else if (places?.length > 1) {
    places.forEach((place, index) => {
      parts.push(
        `query[bool][must][3][bool][should][${index}][term][place_of_origin.keyword]=${encodeURIComponent(place)}`,
      )
    })
  }

  parts.push(
    `page=${page}`,
    `limit=${AIC_BATCH_LIMIT}`,
    `fields=${AIC_FIELDS}`,
  )
  return `${AIC_BASE}/artworks/search?${parts.join('&')}`
}

async function searchAic({ places, from, to, page, signal }) {
  if (places !== null && places.length === 0) {
    return { rows: [], total: 0 }
  }
  const url = buildAicUrl({ places, from, to, page })
  const data = await fetchJson(url, {
    signal,
    headers: { 'AIC-User-Agent': AIC_USER_AGENT },
    cache: searchCache,
    ttlMs: AIC_SEARCH_TTL_MS,
  })
  return {
    rows: Array.isArray(data?.data) ? data.data : [],
    total: Number.isFinite(data?.pagination?.total) ? data.pagination.total : 0,
  }
}

function normalizeAicArtwork(raw, from, to) {
  if (!raw?.id || !raw.image_id) return null
  if (!raw.is_public_domain) return null

  const dateStart = Number.isFinite(raw.date_start) ? raw.date_start : null
  const dateEnd = Number.isFinite(raw.date_end) ? raw.date_end : null
  if (!intersectsRange(dateStart, dateEnd, from, to)) return null

  const title = String(raw.title ?? '').trim() || 'Untitled'
  const artist =
    String(raw.artist_title ?? '').trim() ||
    firstLine(raw.artist_display) ||
    'Unknown artist'
  const imageAlt = String(raw.thumbnail?.alt_text ?? '').trim() || title

  return {
    key: `aic:${raw.id}`,
    source: 'aic',
    sourceLabel: SOURCE_LABELS.aic,
    id: raw.id,
    title,
    artist,
    dateDisplay: String(raw.date_display ?? '').trim() || formatDateFallback(dateStart, dateEnd),
    dateStart,
    dateEnd,
    place: String(raw.place_of_origin ?? '').trim(),
    medium: String(raw.medium_display ?? '').trim(),
    creditLine: String(raw.credit_line ?? '').trim(),
    department: String(raw.department_title ?? '').trim(),
    classification: String(raw.classification_title ?? '').trim(),
    reference: String(raw.main_reference_number ?? '').trim(),
    shortDescription: String(raw.short_description ?? '').trim(),
    imageUrl: `${AIC_IIIF_BASE}/${raw.image_id}/full/600,/0/default.jpg`,
    imageFallback: raw.thumbnail?.lqip ?? null,
    imageAlt,
    museumUrl: `${AIC_PAGE_WEBSITE}/${raw.id}`,
  }
}

/* --------------------------------------------------------------------------
   The Met
   -------------------------------------------------------------------------- */

async function searchMet({ place, from, to, offset, limit, signal }) {
  // The Met's date filter can miss works whose date range straddles the
  // requested window, so widen the server query and filter precisely below.
  const pad = 25
  const dateBegin = Math.max(-4000, from - pad)
  const dateEnd = Math.min(2100, to + pad)

  const params = new URLSearchParams({
    dateBegin: String(dateBegin),
    dateEnd: String(dateEnd),
    hasImages: 'true',
    limit: String(limit),
    offset: String(offset),
  })
  if (place) params.set('geoLocation', place)

  const url = `${MET_BASE}/v1.1/search?${params.toString()}`
  const data = await fetchJson(url, {
    signal,
    cache: searchCache,
    ttlMs: MET_SEARCH_TTL_MS,
  })
  return {
    ids: Array.isArray(data?.objectIDs) ? data.objectIDs : [],
    total: Number.isFinite(data?.total) ? data.total : 0,
  }
}

async function fetchMetObject(id, signal) {
  const url = `${MET_BASE}/v1/objects/${id}`
  return fetchJson(url, {
    signal,
    cache: objectCache,
    ttlMs: MET_OBJECT_TTL_MS,
  })
}

/** Fetch object details with bounded concurrency, preserving ID order. */
async function fetchMetObjects(ids, signal) {
  if (ids.length === 0) return []
  const results = new Array(ids.length)
  let nextIndex = 0
  let firstSystemicError = null

  const workers = Array.from({ length: Math.min(3, ids.length) }, async () => {
    while (nextIndex < ids.length) {
      const index = nextIndex
      nextIndex += 1
      try {
        results[index] = await fetchMetObject(ids[index], signal)
      } catch (error) {
        if (isAbortError(error)) throw error
        // Deleted or restricted objects simply drop out of the list.
        if (error.status !== 404 && !firstSystemicError) firstSystemicError = error
      }
    }
  })

  const settled = await Promise.allSettled(workers)
  const aborted = settled.find(
    (result) => result.status === 'rejected' && isAbortError(result.reason),
  )
  if (aborted) throw aborted.reason

  const objects = results.filter(Boolean)
  if (objects.length === 0 && firstSystemicError) throw firstSystemicError
  return objects
}

function normalizeMetArtwork(raw, from, to) {
  if (!raw?.objectID) return null
  if (!raw.isPublicDomain) return null
  const imageUrl = raw.primaryImageSmall || raw.primaryImage
  if (!imageUrl) return null

  const dateStart = Number.isFinite(raw.objectBeginDate) ? raw.objectBeginDate : null
  const dateEnd = Number.isFinite(raw.objectEndDate) ? raw.objectEndDate : null
  if (!intersectsRange(dateStart, dateEnd, from, to)) return null

  const title = String(raw.title ?? '').trim() || 'Untitled'
  const artist = String(raw.artistDisplayName ?? '').trim() || 'Unknown artist'

  return {
    key: `met:${raw.objectID}`,
    source: 'met',
    sourceLabel: SOURCE_LABELS.met,
    id: raw.objectID,
    title,
    artist,
    dateDisplay:
      String(raw.objectDate ?? '').trim() || formatDateFallback(dateStart, dateEnd),
    dateStart,
    dateEnd,
    place: String(raw.country ?? '').trim() || String(raw.culture ?? '').trim(),
    medium: String(raw.medium ?? '').trim(),
    creditLine: String(raw.creditLine ?? '').trim(),
    department: String(raw.department ?? '').trim(),
    classification: String(raw.classification ?? '').trim(),
    reference: String(raw.accessionNumber ?? '').trim(),
    shortDescription: '',
    imageUrl,
    imageFallback: null,
    imageAlt: title,
    museumUrl: raw.objectURL || `${MET_OBJECTS_PAGE}/${raw.objectID}`,
  }
}

/* --------------------------------------------------------------------------
   Pagination cursor
   -------------------------------------------------------------------------- */

export function createSearchCursor() {
  return {
    aic: { page: 1, offset: 0, total: null, exhausted: false },
    met: { offset: 0, total: null, exhausted: false },
  }
}

function cloneCursor(cursor) {
  const base = cursor ?? createSearchCursor()
  return {
    aic: { page: 1, offset: 0, total: null, exhausted: false, ...(base.aic ?? {}) },
    met: { offset: 0, total: null, exhausted: false, ...(base.met ?? {}) },
  }
}

/* --------------------------------------------------------------------------
   Source "take" helpers — fill up to `needed` usable artworks
   -------------------------------------------------------------------------- */

async function takeAic({ places, from, to, needed, state, signal }) {
  const items = []
  if (needed <= 0 || state.exhausted) return { items, errored: false }
  if (places !== null && places.length === 0) {
    state.exhausted = true
    state.total = 0
    return { items, errored: false }
  }

  const local = { ...state }
  try {
    let rounds = 0
    while (items.length < needed && !local.exhausted && rounds < 4) {
      const batch = await searchAic({
        places,
        from,
        to,
        page: local.page,
        signal,
      })
      local.total = batch.total
      local.page += 1
      local.offset += batch.rows.length
      const totalPages = batch.total > 0 ? Math.ceil(batch.total / AIC_BATCH_LIMIT) : 0
      if (batch.rows.length === 0 || local.page > totalPages) local.exhausted = true

      for (const row of batch.rows) {
        if (items.length >= needed) break
        const artwork = normalizeAicArtwork(row, from, to)
        if (artwork) items.push(artwork)
      }
      rounds += 1
    }
    Object.assign(state, local)
    return { items, errored: false }
  } catch (error) {
    if (isAbortError(error)) throw error
    return { items: [], errored: true, error }
  }
}

async function takeMet({ place, skip, from, to, needed, state, signal }) {
  const items = []
  if (needed <= 0 || state.exhausted) return { items, errored: false }
  if (skip) {
    state.exhausted = true
    state.total = 0
    return { items, errored: false }
  }

  const local = { ...state }
  try {
    let rounds = 0
    while (items.length < needed && !local.exhausted && rounds < 4) {
      const remaining = needed - items.length
      const batch = await searchMet({
        place,
        from,
        to,
        offset: local.offset,
        limit: remaining,
        signal,
      })
      local.total = batch.total
      local.offset += batch.ids.length
      if (batch.ids.length === 0 || local.offset >= batch.total) local.exhausted = true

      const objects = await fetchMetObjects(batch.ids, signal)
      for (const object of objects) {
        if (items.length >= needed) break
        const artwork = normalizeMetArtwork(object, from, to)
        if (artwork) items.push(artwork)
      }
      rounds += 1
    }
    Object.assign(state, local)
    return { items, errored: false }
  } catch (error) {
    if (isAbortError(error)) throw error
    return { items: [], errored: true, error }
  }
}

/* --------------------------------------------------------------------------
   Public search API
   -------------------------------------------------------------------------- */

function interleave(aicItems, metItems) {
  const merged = []
  const length = Math.max(aicItems.length, metItems.length)
  for (let index = 0; index < length; index += 1) {
    if (aicItems[index]) merged.push(aicItems[index])
    if (metItems[index]) merged.push(metItems[index])
  }
  return merged
}

function canContinue(state, errored) {
  if (errored || state.exhausted) return false
  return state.total === null || state.offset < state.total
}

function failureWarning(failures, successfulSources) {
  if (failures.length === 0) return null
  const names = failures.map((failure) => SOURCE_LABELS[failure.source]).join(' and ')
  const reasons = failures
    .map((failure) => describeMuseumError(failure.error))
    .filter(Boolean)
  const reasonText = [...new Set(reasons)].join(' ')
  if (successfulSources.length === 0) return null
  const showing = successfulSources.map((source) => SOURCE_LABELS[source]).join(' and ')
  return `${names} couldn't be reached${reasonText ? ` — ${reasonText}` : ''} Showing ${showing} only.`
}

/**
 * Fetch one page of artworks across both museums.
 *
 * @param {object} options
 * @param {string|null} options.countryName — canonical ChronoCanvas country name, or null for worldwide
 * @param {number} options.from — inclusive start year (negative for BCE)
 * @param {number} options.to — inclusive end year
 * @param {object} [options.cursor] — opaque cursor from a previous call (`createSearchCursor()` to start)
 * @param {number} [options.pageSize] — target number of artworks per page
 * @param {AbortSignal} [options.signal]
 * @returns {Promise<{ artworks: object[], total: number, hasMore: boolean, nextCursor: object, warning: string|null }>}
 */
export async function searchArtworks({
  countryName = null,
  from,
  to,
  cursor,
  pageSize = DEFAULT_PAGE_SIZE,
  signal,
} = {}) {
  const places = resolveMuseumPlaces(countryName)
  const hasPlaceFilter = Boolean(countryName)
  const nextCursor = cloneCursor(cursor)
  const errors = { aic: null, met: null }

  const target = Math.max(1, Math.floor(pageSize))
  let aicItems = []
  let metItems = []

  const runRound = async ({ aicNeeded, metNeeded }) => {
    const [aicResult, metResult] = await Promise.all([
      takeAic({
        places: places.aic,
        from,
        to,
        needed: aicNeeded,
        state: nextCursor.aic,
        signal,
      }),
      takeMet({
        place: places.met,
        skip: hasPlaceFilter && places.met === null,
        from,
        to,
        needed: metNeeded,
        state: nextCursor.met,
        signal,
      }),
    ])

    const aicHadItems = aicItems.length > 0
    const metHadItems = metItems.length > 0
    aicItems = aicItems.concat(aicResult.items)
    metItems = metItems.concat(metResult.items)

    // A source that already contributed works this page is not treated as
    // failed if a later top-up round hits a transient error — keep its works
    // and known total, and let the next page retry from the same cursor.
    if (aicResult.errored) {
      if (!aicHadItems && aicItems.length === 0) errors.aic = aicResult.error
    } else if (aicNeeded > 0) {
      errors.aic = null
    }
    if (metResult.errored) {
      if (!metHadItems && metItems.length === 0) errors.met = metResult.error
    } else if (metNeeded > 0) {
      errors.met = null
    }
  }

  // First round: split the page evenly between the two collections, giving
  // any exhausted (or unavailable) source's share to the other one.
  const aicActive = !nextCursor.aic.exhausted && !(places.aic !== null && places.aic.length === 0)
  const metActive =
    !nextCursor.met.exhausted && !(hasPlaceFilter && places.met === null)
  let aicNeeded
  let metNeeded
  if (aicActive && metActive) {
    aicNeeded = Math.ceil(target / 2)
    metNeeded = target - aicNeeded
  } else if (aicActive) {
    aicNeeded = target
    metNeeded = 0
  } else if (metActive) {
    aicNeeded = 0
    metNeeded = target
  } else {
    aicNeeded = target
    metNeeded = target
  }

  await runRound({ aicNeeded, metNeeded })

  // If one source came up short (or failed), top up from the healthy source.
  for (let pass = 0; pass < 2; pass += 1) {
    const missing = target - (aicItems.length + metItems.length)
    if (missing <= 0) break
    const aicCanMore = canContinue(nextCursor.aic, Boolean(errors.aic))
    const metCanMore = canContinue(nextCursor.met, Boolean(errors.met))
    if (!aicCanMore && !metCanMore) break

    let topAic = aicCanMore ? missing : 0
    let topMet = metCanMore ? missing : 0
    if (aicCanMore && metCanMore) {
      topAic = Math.ceil(missing / 2)
      topMet = missing - topAic
    }
    const before = aicItems.length + metItems.length
    await runRound({ aicNeeded: topAic, metNeeded: topMet })
    if (aicItems.length + metItems.length === before && (errors.aic || errors.met)) break
  }

  const failures = [
    errors.aic ? { source: 'aic', error: errors.aic } : null,
    errors.met ? { source: 'met', error: errors.met } : null,
  ].filter(Boolean)
  const successfulSources = ['aic', 'met'].filter((source) => !errors[source])
  const artworks = interleave(aicItems, metItems)

  if (artworks.length === 0 && failures.length === 2) {
    const reason = [
      ...new Set([describeMuseumError(errors.aic), describeMuseumError(errors.met)]),
    ].join(' ')
    const error = new Error('Both museum APIs failed')
    error.displayMessage = `Both open-access museums couldn't be reached. ${reason}`
    error.causes = errors
    throw error
  }

  const total =
    (errors.aic ? 0 : nextCursor.aic.total ?? 0) +
    (errors.met ? 0 : nextCursor.met.total ?? 0)

  const hasMore =
    artworks.length > 0 &&
    (canContinue(nextCursor.aic, Boolean(errors.aic)) ||
      canContinue(nextCursor.met, Boolean(errors.met)))

  return {
    artworks,
    total,
    hasMore,
    nextCursor,
    warning: failureWarning(failures, successfulSources),
  }
}

/** Test hook: drop memoized API responses (not used by the app). */
export function clearMuseumCaches() {
  searchCache.clear()
  objectCache.clear()
}
