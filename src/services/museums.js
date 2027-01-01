/**
 * Open-access collection service layer for ChronoCanvas.
 *
 * Talks to five keyless, CORS-enabled open APIs and normalizes their
 * responses into one artwork shape the UI can render:
 *
 *   - Design Reviewed — https://designreviewed.com/
 *     WordPress REST API for the `artefacts` post type (graphic design:
 *     posters, magazines, books, advertisements, type specimens…). Filters by
 *     `country` term ID and `decade` term IDs (comma-separated OR).
 *   - Wikimedia Commons — https://commons.wikimedia.org/
 *     MediaWiki search over `Category:Posters by country` subcategories
 *     (`deepcat:"Posters of Italy"`), optionally narrowed with year tokens
 *     and always refined by dates parsed from the file metadata.
 *   - Art Institute of Chicago — https://api.artic.edu/docs/
 *     Elasticsearch-backed search. Filters public-domain works by place,
 *     date overlap and image availability in a single request.
 *   - The Met Collection API — https://metmuseum.github.io/
 *     v1.1 search returns object IDs (paginated with `offset` / `limit`);
 *     each object's details are fetched from the v1 object endpoint.
 *   - Cleveland Museum of Art — https://openaccess-api.clevelandart.org/
 *     Open-access API filtering by `culture`, `created_after` /
 *     `created_before` and CC0 image availability. Two-dimensional works
 *     (paintings, drawings, prints, posters…) are kept.
 *
 * Every source is asked in parallel and their results are interleaved, so a
 * page mixes design archives with museum collections. A failure on one side
 * degrades gracefully: works from the other sources are still returned
 * alongside a warning (the UI shows it as a notice). Only when every attempted
 * source fails does `searchArtworks` throw.
 *
 * Every network response is memoized in a small in-memory LRU cache so
 * shifting filters back and forth (or re-mounting the gallery) stays swift
 * and respects the sources' rate limits. Pass an `AbortSignal` to cancel
 * in-flight requests when filters change.
 */

import { formatYearShort, YEAR_MAX, YEAR_MIN } from '../utils/timeline.js'
import { DESIGN_REVIEWED_PLACE_NAMES, resolveMuseumPlaces } from './placeNames.js'

const AIC_BASE = 'https://api.artic.edu/api/v1'
const AIC_IIIF_BASE = 'https://www.artic.edu/iiif/2'
const AIC_USER_AGENT = 'ChronoCanvas/0.1 (static client-side art explorer)'
const AIC_PAGE_WEBSITE = 'https://www.artic.edu/artworks'

const MET_BASE = 'https://collectionapi.metmuseum.org/public/collection'
const MET_OBJECTS_PAGE = 'https://www.metmuseum.org/art/collection/search'

const DR_BASE = 'https://designreviewed.com/'
const DR_REST_ROUTE = '/wp/v2/artefacts'
const DR_BATCH_LIMIT = 100
const DR_FIELDS =
  'id,link,title,excerpt,featured_media,country,decade,format,designer,_links,_embedded'

const COMMONS_API = 'https://commons.wikimedia.org/w/api.php'
const COMMONS_USER_AGENT = 'ChronoCanvas/0.1 (static client-side art explorer)'
const COMMONS_BATCH_LIMIT = 50
const COMMONS_MIN_YEAR = 1400
const COMMONS_MAX_YEAR_TOKENS = 25
const COMMONS_MAX_OFFSET = 9000

const CMA_BASE = 'https://openaccess-api.clevelandart.org/api/artworks/'
const CMA_BATCH_LIMIT = 100
const CMA_VISUAL_TYPES = new Set([
  'Painting',
  'Drawing',
  'Print',
  'Monotype',
  'Poster',
  'Pastel',
  'Watercolor',
  'Miniature',
  'Illuminated manuscript',
  'Manuscript',
  'Book',
  'Bound Volume',
  'Album',
])

export const DEFAULT_PAGE_SIZE = 24

export const SOURCE_LABELS = {
  aic: 'Art Institute of Chicago',
  met: 'The Met',
  dr: 'Design Reviewed',
  commons: 'Wikimedia Commons',
  cma: 'Cleveland Museum of Art',
}

export const SOURCE_SHORT_LABELS = {
  dr: 'Design Reviewed',
  commons: 'Commons',
  aic: 'Art Institute',
  met: 'The Met',
  cma: 'Cleveland',
}

/*
 * The Art Institute's search endpoint paginates with `page` (not `offset`),
 * so its requests use a fixed page size.
 */
const AIC_BATCH_LIMIT = 12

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
const COMMONS_TIMEOUT_MS = 20000
const AIC_SEARCH_TTL_MS = 5 * 60 * 1000
const MET_SEARCH_TTL_MS = 5 * 60 * 1000
const MET_OBJECT_TTL_MS = 30 * 60 * 1000
const DR_SEARCH_TTL_MS = 5 * 60 * 1000
const COMMONS_SEARCH_TTL_MS = 5 * 60 * 1000
const CMA_SEARCH_TTL_MS = 5 * 60 * 1000
const CACHE_LIMIT = 160

/** Design Reviewed `decade` term IDs, keyed by the decade's first year. */
const DESIGN_REVIEWED_DECADES = [
  [1850, 2862],
  [1860, 2685],
  [1880, 2228],
  [1890, 2229],
  [1900, 2231],
  [1910, 1969],
  [1920, 989],
  [1930, 714],
  [1940, 703],
  [1950, 699],
  [1960, 697],
  [1970, 722],
  [1980, 735],
  [1990, 934],
  [2000, 811],
  [2010, 825],
  [2020, 1682],
]

/** Display order for interleaving, error notices and source dots. */
export const SOURCE_ORDER = ['dr', 'commons', 'aic', 'met', 'cma']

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
  if (error.status === 429) return 'The source is rate-limiting requests (HTTP 429).'
  if (error.status === 403) return 'The source declined the request (HTTP 403).'
  if (error.status >= 500) return `The source is having trouble (HTTP ${error.status}).`
  if (error.status) return `The source returned HTTP ${error.status}.`
  if (error instanceof TypeError) return 'The network request failed.'
  return 'The source could not be reached.'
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

async function fetchJson(url, { signal, headers, cache, ttlMs, parse, timeoutMs } = {}) {
  const cacheKey = url
  if (cache) {
    const cached = cache.get(cacheKey)
    if (cached !== undefined) return cached
  }

  const response = await fetch(url, {
    signal: withTimeout(signal, timeoutMs),
    headers,
    // The Art Institute's CDN rejects cross-origin requests that carry a
    // localhost Referer, so never send one to the source APIs.
    referrerPolicy: 'no-referrer',
  })

  if (!response.ok) {
    const error = new Error(`Request failed with HTTP ${response.status}`)
    error.status = response.status
    const retryAfter = Number(response.headers.get('retry-after'))
    if (Number.isFinite(retryAfter) && retryAfter >= 0) {
      error.retryAfterMs = retryAfter * 1000
    }
    throw error
  }

  const data = await response.json()
  const value = parse ? parse(data, response) : data
  if (cache) cache.set(cacheKey, value, ttlMs)
  return value
}

/** Abortable delay (used before retrying a rate-limited Wikimedia request). */
function wait(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new DOMException('Aborted', 'AbortError'))
      return
    }
    const onAbort = () => {
      clearTimeout(timer)
      reject(signal.reason ?? new DOMException('Aborted', 'AbortError'))
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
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

const NAMED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  hellip: '…',
  ndash: '–',
  mdash: '—',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  laquo: '«',
  raquo: '»',
  middot: '·',
  copy: '©',
  reg: '®',
  deg: '°',
  times: '×',
  eacute: 'é',
  egrave: 'è',
  agrave: 'à',
  ccedil: 'ç',
  uuml: 'ü',
  ouml: 'ö',
  auml: 'ä',
  szlig: 'ß',
}

function safeCodePoint(code) {
  try {
    return String.fromCodePoint(code)
  } catch {
    return ''
  }
}

/** Strip HTML tags and decode the entities WordPress / MediaWiki emit. */
function decodeHtml(input) {
  const withoutTags = String(input ?? '').replace(/<[^>]*>/g, ' ')
  return withoutTags
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => safeCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => safeCodePoint(Number(dec)))
    .replace(/&([a-z][a-z0-9]+);/gi, (match, name) => NAMED_ENTITIES[name.toLowerCase()] ?? match)
    .replace(/\s+/g, ' ')
    .trim()
}

const YEAR_TOKEN_RE = /\b(1[4-9]\d{2}|20\d{2})\b/g
const DECADE_TOKEN_RE = /\b((?:1[4-9]\d|20[0-2])\d)0s\b/g

/** Years (1400–YEAR_MAX) mentioned in free text. */
function yearsInText(text) {
  const years = []
  for (const match of String(text ?? '').matchAll(YEAR_TOKEN_RE)) {
    const year = Number(match[1])
    if (year >= COMMONS_MIN_YEAR && year <= YEAR_MAX) years.push(year)
  }
  return years
}

/** Decade expressions ("1930s") mentioned in free text, as [start, end]. */
function decadesInText(text) {
  const decades = []
  for (const match of String(text ?? '').matchAll(DECADE_TOKEN_RE)) {
    const start = Number(match[1]) * 10
    if (start >= COMMONS_MIN_YEAR && start <= YEAR_MAX) {
      decades.push([start, Math.min(start + 9, YEAR_MAX)])
    }
  }
  return decades
}

/**
 * Best-effort date range from a title/description: collects every plausible
 * year and decade expression and returns the span they cover. Parenthesised
 * spans such as an artist's lifespan — "De Karolis, Adolfo (1874-1928)" — are
 * ignored when the text also has a year outside them (the actual work date).
 */
function rangeFromText(input) {
  const raw = String(input ?? '')
  const withoutParenRanges = raw.replace(
    /\([^)]*\b(?:1[4-9]\d{2}|20\d{2})\s*[-–—]\s*(?:1[4-9]\d{2}|20\d{2})\b[^)]*\)/g,
    ' ',
  )
  const text =
    withoutParenRanges !== raw && /\b(?:1[4-9]\d{2}|20\d{2})\b/.test(withoutParenRanges)
      ? withoutParenRanges
      : raw
  const years = yearsInText(text)
  const decades = decadesInText(text)
  if (years.length === 0 && decades.length === 0) return null
  const starts = [...years]
  const ends = [...years]
  for (const [start, end] of decades) {
    starts.push(start)
    ends.push(end)
  }
  return { start: Math.min(...starts), end: Math.max(...ends) }
}

/* --------------------------------------------------------------------------
   Art Institute of Chicago
   -------------------------------------------------------------------------- */

function buildAicUrl({ places, from, to, query, page }) {
  const parts = [
    'query[bool][must][0][term][is_public_domain]=true',
    `query[bool][must][1][range][date_end][gte]=${from}`,
    `query[bool][must][2][range][date_start][lte]=${to}`,
  ]

  if (query) {
    parts.unshift(`q=${encodeURIComponent(query)}`)
  }

  const aicPlaces = places.aic
  if (aicPlaces?.length === 1) {
    parts.push(
      `query[bool][must][3][term][place_of_origin.keyword]=${encodeURIComponent(aicPlaces[0])}`,
    )
  } else if (aicPlaces?.length > 1) {
    aicPlaces.forEach((place, index) => {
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

async function searchAic({ places, from, to, query, page, signal }) {
  const url = buildAicUrl({ places, from, to, query, page })
  const data = await fetchJson(url, {
    signal,
    headers: { 'AIC-User-Agent': AIC_USER_AGENT },
    cache: searchCache,
    ttlMs: AIC_SEARCH_TTL_MS,
  })
  return {
    rows: Array.isArray(data?.data) ? data.data : [],
    iiifBase: String(data?.config?.iiif_url || AIC_IIIF_BASE).replace(/\/+$/, ''),
    total: Number.isFinite(data?.pagination?.total) ? data.pagination.total : 0,
  }
}

function normalizeAicArtwork(raw, from, to, iiifBase = AIC_IIIF_BASE) {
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
  const base = `${iiifBase}/${raw.image_id}`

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
    // 843px is AIC's standard cached IIIF derivative; fall back to smaller
    // cached sizes before falling back to the embedded LQIP preview.
    imageUrl: `${base}/full/843,/0/default.jpg`,
    imageFallbackUrls: [
      `${base}/full/400,/0/default.jpg`,
      `${base}/full/200,/0/default.jpg`,
    ],
    imageFallback: raw.thumbnail?.lqip ?? null,
    imageAlt,
    museumUrl: `${AIC_PAGE_WEBSITE}/${raw.id}`,
  }
}

/* --------------------------------------------------------------------------
   The Met
   -------------------------------------------------------------------------- */

async function searchMet({ places, from, to, query, offset, limit, signal }) {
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
  if (places.met) params.set('geoLocation', places.met)
  if (query) params.set('q', query)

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
   Design Reviewed
   -------------------------------------------------------------------------- */

/**
 * Term IDs of the decades overlapping [from, to]. Returns `null` when every
 * decade overlaps (so the query can omit the filter) and `[]` when none does.
 */
function designReviewedDecades(from, to) {
  const ids = []
  for (const [start, id] of DESIGN_REVIEWED_DECADES) {
    if (start <= to && start + 9 >= from) ids.push(id)
  }
  if (ids.length === DESIGN_REVIEWED_DECADES.length) return null
  return ids
}

function buildDesignReviewedUrl({ places, from, to, query, page }) {
  const params = new URLSearchParams({
    rest_route: DR_REST_ROUTE,
    per_page: String(DR_BATCH_LIMIT),
    page: String(page),
    _embed: '1',
    _fields: DR_FIELDS,
  })
  if (places.dr !== null) params.set('country', String(places.dr))
  if (query) params.set('search', query)
  const decades = designReviewedDecades(from, to)
  if (Array.isArray(decades) && decades.length > 0) {
    params.set('decade', decades.join(','))
  }
  return `${DR_BASE}?${params.toString()}`
}

function normalizeDrArtwork(raw, from, to) {
  if (!raw?.id) return null

  const media = raw._embedded?.['wp:featuredmedia']?.[0]
  const sizes = media?.media_details?.sizes ?? {}
  const imageUrl =
    sizes.medium_large?.source_url ||
    sizes.large?.source_url ||
    sizes.medium?.source_url ||
    media?.source_url
  if (!imageUrl) return null

  const title = decodeHtml(raw.title?.rendered) || 'Untitled'
  const excerpt = decodeHtml(raw.excerpt?.rendered)

  const terms = (raw._embedded?.['wp:term'] ?? []).flat().filter(Boolean)
  const termNames = (taxonomy) =>
    terms
      .filter((term) => term?.taxonomy === taxonomy)
      .map((term) => decodeHtml(term.name))
      .filter(Boolean)

  const designers = termNames('designer')
  const formats = termNames('format')
  const decades = termNames('decade')
  const places = termNames('country').map(
    (name) => DESIGN_REVIEWED_PLACE_NAMES[name] ?? name,
  )

  const textRange = rangeFromText(excerpt) ?? rangeFromText(title)
  const decadeRange = rangeFromText(decades.join(' '))

  // The decade served the query is a coarse filter; when the excerpt/title
  // gives the actual year, use it to honour exact typed date gaps.
  if (textRange && !intersectsRange(textRange.start, textRange.end, from, to)) {
    return null
  }

  const dateStart = textRange?.start ?? decadeRange?.start ?? null
  const dateEnd = textRange?.end ?? decadeRange?.end ?? null
  const dateDisplay = textRange
    ? formatDateFallback(dateStart, dateEnd)
    : decades.find((label) => /^\d{4}s$/.test(label)) ||
      formatDateFallback(dateStart, dateEnd)

  const formatsLabel = formats.join(' · ')

  return {
    key: `dr:${raw.id}`,
    source: 'dr',
    sourceLabel: SOURCE_LABELS.dr,
    id: raw.id,
    title,
    artist: designers.join(', ') || 'Unknown designer',
    dateDisplay,
    dateStart,
    dateEnd,
    place: places.join(' · '),
    medium: formatsLabel,
    creditLine: 'Design Reviewed',
    department: 'Design Reviewed',
    classification: formatsLabel || 'Graphic design',
    reference: `DR-${raw.id}`,
    shortDescription: excerpt.slice(0, 420),
    imageUrl,
    imageFallback: null,
    imageAlt: decodeHtml(media?.alt_text) || title,
    museumUrl: raw.link || `https://designreviewed.com/?p=${raw.id}`,
  }
}

async function takeDesignReviewed({ places, from, to, query, needed, state, signal }) {
  const items = []
  if (needed <= 0) return items

  const local = {
    ...state,
    buffer: Array.isArray(state.buffer) ? [...state.buffer] : [],
    scanned: state.scanned ?? 0,
    kept: state.kept ?? 0,
  }

  while (local.buffer.length > 0 && items.length < needed) {
    items.push(local.buffer.shift())
  }

  const decades = designReviewedDecades(from, to)
  if (decades !== null && decades.length === 0) {
    local.exhausted = true
    local.total = 0
    local.buffer = []
    Object.assign(state, local)
    return items
  }

  let rounds = 0
  while (items.length < needed && !local.exhausted && rounds < 4) {
    const url = buildDesignReviewedUrl({ places, from, to, query, page: local.page })
    const batch = await fetchJson(url, {
      signal,
      headers: { Accept: 'application/json' },
      cache: searchCache,
      ttlMs: DR_SEARCH_TTL_MS,
      parse: (data, response) => {
        const rawTotal = response.headers.get('x-wp-total')
        const total = rawTotal !== null && rawTotal.trim() !== '' ? Number(rawTotal) : NaN
        return {
          rows: Array.isArray(data) ? data : [],
          total: Number.isFinite(total) ? total : null,
        }
      },
    })

    const rows = batch.rows
    if (batch.total !== null) local.total = batch.total
    local.page += 1
    local.offset += rows.length
    local.scanned += rows.length

    for (const row of rows) {
      const artwork = normalizeDrArtwork(row, from, to)
      if (artwork) {
        local.kept += 1
        local.buffer.push(artwork)
      }
    }

    if (
      rows.length === 0 ||
      rows.length < DR_BATCH_LIMIT ||
      (local.total !== null && local.offset >= local.total)
    ) {
      local.exhausted = true
    }

    while (local.buffer.length > 0 && items.length < needed) {
      items.push(local.buffer.shift())
    }
    rounds += 1
  }

  Object.assign(state, local)
  return items
}

/* --------------------------------------------------------------------------
   Wikimedia Commons — posters by country
   -------------------------------------------------------------------------- */

function commonsDatePlan(from, to) {
  if (from <= YEAR_MIN && to >= YEAR_MAX) {
    return { impossible: false, yearTokens: null, filterDates: false }
  }
  const clampedFrom = Math.max(Math.ceil(from), COMMONS_MIN_YEAR)
  const clampedTo = Math.min(Math.floor(to), YEAR_MAX)
  if (clampedFrom > clampedTo) {
    return { impossible: true, yearTokens: null, filterDates: true }
  }
  const width = clampedTo - clampedFrom + 1
  const yearTokens =
    width <= COMMONS_MAX_YEAR_TOKENS
      ? Array.from({ length: width }, (_, index) => String(clampedFrom + index))
      : null
  return { impossible: false, yearTokens, filterDates: true }
}

function buildCommonsQuery(category, yearTokens, searchTerm) {
  const parts = []
  if (category) {
    parts.push(`deepcat:"${category}"`)
  } else {
    parts.push('deepcat:"Posters by country"')
  }
  parts.push('filetype:bitmap')
  if (searchTerm) parts.push(searchTerm)
  if (yearTokens) parts.push(`(${yearTokens.join(' OR ')})`)
  return parts.join(' ')
}

function stripUploadedNote(text) {
  const value = String(text ?? '')
  const index = value.toLowerCase().indexOf('uploaded')
  return index >= 0 ? value.slice(0, index) : value
}

/**
 * Parse a file's creation date from its metadata. `DateTimeOriginal` is the
 * best structured hint when it is not an upload timestamp; otherwise titles
 * (which on Commons usually include the year) and descriptions are mined.
 */
function parseCommonsDate(extmetadata, title) {
  const meta = extmetadata ?? {}
  const clean = (key) => decodeHtml(meta[key]?.value ?? '')

  const original = stripUploadedNote(clean('DateTimeOriginal'))
  // Upload timestamps look like "2015-10-13 08:11:50" (ISO date + time).
  if (original && !/^\s*\d{4}-\d{2}-\d{2}[ T]/.test(original)) {
    const range = rangeFromText(original)
    if (range) return range
  }

  const titleText = decodeHtml(title)
  for (const source of [
    titleText,
    clean('ObjectName'),
    clean('ImageDescription'),
    clean('Categories'),
  ]) {
    const range = rangeFromText(stripUploadedNote(source))
    if (range) return range
  }
  return null
}

function cleanCommonsTitle(rawTitle) {
  return decodeHtml(
    String(rawTitle ?? '')
      .replace(/^File:/i, '')
      .replace(/\.[a-z0-9]+$/i, '')
      .replace(/_/g, ' '),
  )
}

function normalizeCommonsArtwork(page, { countryName, from, to, plan }) {
  const info = page?.imageinfo?.[0]
  if (!info) return null
  const imageUrl = info.thumburl || info.url
  if (!imageUrl) return null

  const meta = info.extmetadata ?? {}
  const dateRange = parseCommonsDate(meta, page.title)

  if (plan.filterDates) {
    if (dateRange) {
      if (!intersectsRange(dateRange.start, dateRange.end, from, to)) return null
    } else if (!plan.yearTokens) {
      // A wide date gap without year tokens: undated files cannot be trusted.
      return null
    }
    // With year tokens the search itself matched a requested year somewhere
    // in the file text, so an unparsed date is kept.
  }

  const title = cleanCommonsTitle(page.title) || 'Untitled'
  const artist = decodeHtml(meta.Artist?.value) || 'Unknown artist'
  const description = decodeHtml(meta.ImageDescription?.value)
  const license = decodeHtml(meta.LicenseShortName?.value)

  const dateStart = dateRange?.start ?? null
  const dateEnd = dateRange?.end ?? null

  return {
    key: `commons:${page.pageid ?? page.title}`,
    source: 'commons',
    sourceLabel: SOURCE_LABELS.commons,
    id: page.pageid ?? page.title,
    title,
    artist,
    dateDisplay: formatDateFallback(dateStart, dateEnd),
    dateStart,
    dateEnd,
    place: countryName ?? '',
    medium: 'Poster',
    creditLine: license ? `Wikimedia Commons (${license})` : 'Wikimedia Commons',
    department: 'Wikimedia Commons',
    classification: 'Poster',
    reference: String(page.pageid ?? ''),
    shortDescription: description.slice(0, 420),
    imageUrl,
    imageFallback: null,
    imageAlt: title,
    museumUrl:
      info.descriptionurl ||
      `https://commons.wikimedia.org/wiki/${encodeURIComponent(
        String(page.title ?? '').replace(/ /g, '_'),
      )}`,
  }
}

async function takeCommons({
  places,
  countryName,
  from,
  to,
  query: searchTerm,
  needed,
  state,
  signal,
}) {
  const items = []
  if (needed <= 0) return items

  const local = {
    ...state,
    buffer: Array.isArray(state.buffer) ? [...state.buffer] : [],
    scanned: state.scanned ?? 0,
    kept: state.kept ?? 0,
  }

  while (local.buffer.length > 0 && items.length < needed) {
    items.push(local.buffer.shift())
  }

  const plan = commonsDatePlan(from, to)
  if (plan.impossible) {
    local.exhausted = true
    local.total = 0
    local.buffer = []
    Object.assign(state, local)
    return items
  }

  // Wikimedia rate-limits bursts from shared addresses, so fetch at most one
  // 50-file page per take; the paging engine's top-up rounds can ask for more.
  let rounds = 0
  while (items.length < needed && !local.exhausted && rounds < 1) {
    const query = buildCommonsQuery(places.commons, plan.yearTokens, searchTerm)
    const params = new URLSearchParams({
      action: 'query',
      format: 'json',
      origin: '*',
      generator: 'search',
      gsrsearch: query,
      gsrnamespace: '6',
      gsrlimit: String(COMMONS_BATCH_LIMIT),
      prop: 'imageinfo',
      iiprop: 'url|extmetadata|size',
      iiurlwidth: '640',
      iiextmetadatafilter:
        'DateTimeOriginal|ObjectName|ImageDescription|Artist|LicenseShortName|Categories',
      list: 'search',
      srsearch: query,
      srnamespace: '6',
      srlimit: '1',
      srinfo: 'totalhits',
      srprop: '',
    })
    if (local.offset > 0) params.set('gsroffset', String(local.offset))

    const url = `${COMMONS_API}?${params.toString()}`
    const request = {
      signal,
      headers: { 'User-Agent': COMMONS_USER_AGENT },
      cache: searchCache,
      ttlMs: COMMONS_SEARCH_TTL_MS,
      timeoutMs: COMMONS_TIMEOUT_MS,
    }
    let data
    try {
      data = await fetchJson(url, request)
    } catch (error) {
      // Wikimedia rate-limits bursts from shared addresses; wait briefly and
      // try this page once more before letting the source degrade to a notice.
      if (error?.status !== 429) throw error
      const retryMs = Math.min(Math.max(error.retryAfterMs ?? 700, 300), 1800)
      await wait(retryMs, signal)
      data = await fetchJson(url, request)
    }

    if (data?.error) {
      const error = new Error(data.error.info || data.error.code || 'Commons error')
      if (data.error.code === 'ratelimited') error.status = 429
      throw error
    }

    const rawPages = Object.values(data?.query?.pages ?? {})
    const pages = rawPages
      .filter((page) => page?.imageinfo?.[0])
      .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
    const rawCount = rawPages.length
    const rawTotal = Number(data?.query?.searchinfo?.totalhits)
    if (Number.isFinite(rawTotal)) local.total = rawTotal

    local.scanned += rawCount
    const continueOffset = Number(data?.continue?.gsroffset)
    local.offset = Number.isFinite(continueOffset)
      ? continueOffset
      : local.offset + rawCount

    for (const page of pages) {
      const artwork = normalizeCommonsArtwork(page, {
        countryName,
        from,
        to,
        plan,
      })
      if (artwork) {
        local.kept += 1
        local.buffer.push(artwork)
      }
    }

    const hasMoreGenerator = data?.continue?.gsroffset !== undefined
    if (
      rawCount === 0 ||
      !hasMoreGenerator ||
      local.offset >= COMMONS_MAX_OFFSET ||
      (local.total !== null && local.offset >= local.total)
    ) {
      local.exhausted = true
    }

    while (local.buffer.length > 0 && items.length < needed) {
      items.push(local.buffer.shift())
    }
    rounds += 1
  }

  Object.assign(state, local)
  return items
}

/* --------------------------------------------------------------------------
   Cleveland Museum of Art
   -------------------------------------------------------------------------- */

function toFiniteNumber(value) {
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

/**
 * Cleveland's `culture` query also matches artist biographies ("American,
 * born Italy"), which can surface, say, an American drawing under Italy. Keep
 * only records whose own work-culture names the requested place.
 */
function cmaCultureMatches(cultures, expectedCulture) {
  if (!expectedCulture) return true
  const values = (Array.isArray(cultures) ? cultures : [cultures])
    .map((value) => String(value ?? '').trim())
    .filter(Boolean)
  if (values.length === 0) return false

  if (expectedCulture === 'American') {
    return values.some(
      (value) =>
        /\b(American|America|United States)\b/i.test(value) &&
        !/^Native\b|\bLatin American\b/i.test(value),
    )
  }
  if (expectedCulture === 'England') {
    return values.some((value) =>
      /\b(England|English|United Kingdom|British|Great Britain)\b/i.test(value),
    )
  }
  const escaped = expectedCulture.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const pattern = new RegExp(`\\b${escaped}\\b`, 'i')
  return values.some(
    (value) =>
      pattern.test(value) &&
      !(expectedCulture === 'Mexico' && /\bNew Mexico\b/i.test(value)),
  )
}

function normalizeCmaArtwork(raw, from, to, expectedCulture) {
  if (!raw?.id) return null
  const imageUrl = raw.images?.web?.url || raw.images?.print?.url
  if (!imageUrl) return null
  if (!CMA_VISUAL_TYPES.has(String(raw.type ?? '').trim())) return null
  if (!cmaCultureMatches(raw.culture, expectedCulture)) return null

  const dateStart = toFiniteNumber(raw.creation_date_earliest)
  const dateEnd = toFiniteNumber(raw.creation_date_latest)
  if (!intersectsRange(dateStart, dateEnd, from, to)) return null

  const title = String(raw.title ?? '').trim() || 'Untitled'
  const creators = Array.isArray(raw.creators) ? raw.creators : []
  const artist =
    creators
      .map((creator) => String(creator?.name ?? creator?.description ?? '').trim())
      .filter(Boolean)
      .join(', ') || 'Unknown artist'
  const culture = Array.isArray(raw.culture) ? raw.culture : [raw.culture]
  const place = culture
    .map((value) => String(value ?? '').trim())
    .filter(Boolean)
    .join(' · ')

  return {
    key: `cma:${raw.id}`,
    source: 'cma',
    sourceLabel: SOURCE_LABELS.cma,
    id: raw.id,
    title,
    artist,
    dateDisplay:
      String(raw.creation_date ?? '').trim() || formatDateFallback(dateStart, dateEnd),
    dateStart,
    dateEnd,
    place,
    medium: String(raw.technique ?? '').trim(),
    creditLine: String(raw.creditline ?? '').trim(),
    department: String(raw.department ?? '').trim(),
    classification: String(raw.type ?? '').trim(),
    reference: String(raw.accession_number ?? '').trim(),
    shortDescription: decodeHtml(raw.description ?? '').slice(0, 420),
    imageUrl,
    imageFallback: null,
    imageAlt: title,
    museumUrl:
      raw.url ||
      `https://clevelandart.org/art/${raw.accession_number ?? raw.id}`,
  }
}

async function takeCma({ places, from, to, query, needed, state, signal }) {
  const items = []
  if (needed <= 0) return items

  const local = {
    ...state,
    buffer: Array.isArray(state.buffer) ? [...state.buffer] : [],
    scanned: state.scanned ?? 0,
    kept: state.kept ?? 0,
  }

  while (local.buffer.length > 0 && items.length < needed) {
    items.push(local.buffer.shift())
  }

  let rounds = 0
  while (items.length < needed && !local.exhausted && rounds < 4) {
    const params = new URLSearchParams({
      has_image: '1',
      cc0: '1',
      limit: String(CMA_BATCH_LIMIT),
      skip: String(local.offset),
      created_after: String(Math.round(from)),
      created_before: String(Math.round(to)),
      // Cleveland's edge cache keys on the URL and stores whichever CORS
      // headers the first caller saw. A stable app-specific marker keeps our
      // cache entries separate from callers that omit `Origin` (which would
      // otherwise poison the response for browser requests).
      chronocanvas: '1',
    })
    if (places.cma) params.set('culture', places.cma)
    if (query) params.set('q', query)

    const data = await fetchJson(`${CMA_BASE}?${params.toString()}`, {
      signal,
      headers: { Origin: 'https://chronocanvas.app' },
      cache: searchCache,
      ttlMs: CMA_SEARCH_TTL_MS,
    })

    const rows = Array.isArray(data?.data) ? data.data : []
    const total = Number(data?.info?.total)
    if (Number.isFinite(total)) local.total = total

    local.offset += rows.length
    local.scanned += rows.length

    for (const row of rows) {
      const artwork = normalizeCmaArtwork(row, from, to, places.cma)
      if (artwork) {
        local.kept += 1
        local.buffer.push(artwork)
      }
    }

    if (
      rows.length === 0 ||
      (local.total !== null && local.offset >= local.total)
    ) {
      local.exhausted = true
    }

    while (local.buffer.length > 0 && items.length < needed) {
      items.push(local.buffer.shift())
    }
    rounds += 1
  }

  Object.assign(state, local)
  return items
}

/* --------------------------------------------------------------------------
   Source "take" helpers — fill up to `needed` usable artworks
   -------------------------------------------------------------------------- */

async function takeAic({ places, from, to, query, needed, state, signal }) {
  const items = []
  if (needed <= 0 || state.exhausted) return items
  if (places.aic !== null && places.aic.length === 0) {
    state.exhausted = true
    state.total = 0
    return items
  }

  const local = { ...state }
  let rounds = 0
  while (items.length < needed && !local.exhausted && rounds < 4) {
    const batch = await searchAic({
      places,
      from,
      to,
      query,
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
      const artwork = normalizeAicArtwork(row, from, to, batch.iiifBase)
      if (artwork) items.push(artwork)
    }
    rounds += 1
  }
  Object.assign(state, local)
  return items
}

async function takeMet({ places, from, to, query, needed, state, signal }) {
  const items = []
  if (needed <= 0 || state.exhausted) return items
  if (places.met === null && places.worldwide === false) {
    state.exhausted = true
    state.total = 0
    return items
  }

  const local = { ...state }
  let rounds = 0
  while (items.length < needed && !local.exhausted && rounds < 4) {
    const remaining = needed - items.length
    const batch = await searchMet({
      places,
      from,
      to,
      query,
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
  return items
}

const SOURCE_TAKERS = {
  aic: takeAic,
  met: takeMet,
  dr: takeDesignReviewed,
  commons: takeCommons,
  cma: takeCma,
}

/* --------------------------------------------------------------------------
   Pagination cursor
   -------------------------------------------------------------------------- */

function createSourceState(id) {
  switch (id) {
    case 'aic':
      return { page: 1, offset: 0, total: null, exhausted: false }
    case 'met':
      return { offset: 0, total: null, exhausted: false }
    default:
      return {
        page: 1,
        offset: 0,
        total: null,
        exhausted: false,
        scanned: 0,
        kept: 0,
        buffer: [],
      }
  }
}

export function createSearchCursor() {
  return Object.fromEntries(
    SOURCE_ORDER.map((id) => [id, createSourceState(id)]),
  )
}

function cloneCursor(cursor) {
  const base = cursor ?? {}
  const next = {}
  for (const id of SOURCE_ORDER) {
    const defaults = createSourceState(id)
    const state = { ...defaults, ...(base[id] ?? {}) }
    if (Array.isArray(defaults.buffer)) {
      state.buffer = Array.isArray(state.buffer) ? [...state.buffer] : []
    }
    next[id] = state
  }
  return next
}

function stateHasBuffered(state) {
  return Array.isArray(state.buffer) && state.buffer.length > 0
}

function stateCanContinue(state) {
  if (stateHasBuffered(state)) return true
  if (state.exhausted) return false
  return state.total === null || state.offset < state.total
}

/**
 * Estimated number of works from a source for the current filters. Sources
 * that refine results client-side (Design Reviewed, Commons, Cleveland)
 * scale their upstream total by the share of records kept so far.
 */
function stateTotal(id, state) {
  if (state.total === null || state.total === undefined) {
    return state.kept ?? state.offset ?? 0
  }
  if ((id === 'dr' || id === 'commons' || id === 'cma') && state.scanned > 0) {
    return Math.round((state.total * (state.kept ?? 0)) / state.scanned)
  }
  return state.total
}

function sourceAvailability(places, hasPlaceFilter, countryName, enabledSources, query) {
  const allowed = (id) => !enabledSources || enabledSources.includes(id)
  return {
    aic: allowed('aic') && (!hasPlaceFilter || (Array.isArray(places.aic) && places.aic.length > 0)),
    met: allowed('met') && (!hasPlaceFilter || places.met !== null),
    dr: allowed('dr') && (!hasPlaceFilter || places.dr !== null),
    commons: allowed('commons') && ((Boolean(countryName) && places.commons !== null) || (!hasPlaceFilter && Boolean(query))),
    cma: allowed('cma') && (!hasPlaceFilter || places.cma !== null),
  }
}

function interleave(collected) {
  const merged = []
  const length = Math.max(
    0,
    ...SOURCE_ORDER.map((id) => collected[id]?.length ?? 0),
  )
  for (let index = 0; index < length; index += 1) {
    for (const id of SOURCE_ORDER) {
      const item = collected[id]?.[index]
      if (item) merged.push(item)
    }
  }
  return merged
}

function splitEvenly(total, ids) {
  const needs = {}
  if (ids.length === 0) return needs
  const base = Math.floor(total / ids.length)
  let remainder = total % ids.length
  for (const id of ids) {
    const extra = remainder > 0 ? 1 : 0
    needs[id] = base + extra
    remainder -= extra
  }
  return needs
}

function joinNames(names) {
  if (names.length <= 1) return names.join('')
  if (names.length === 2) return `${names[0]} and ${names[1]}`
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

function failureWarning(failures, successfulSources) {
  if (failures.length === 0) return null
  const names = joinNames(failures.map((failure) => SOURCE_LABELS[failure.source]))
  const reasons = [
    ...new Set(
      failures.map((failure) => describeMuseumError(failure.error)).filter(Boolean),
    ),
  ].join(' ')
  if (successfulSources.length === 0) return null
  const showing = joinNames(successfulSources.map((source) => SOURCE_LABELS[source]))
  return `${names} couldn't be reached${reasons ? ` — ${reasons}` : ''} Showing ${showing} only.`
}

/* --------------------------------------------------------------------------
   Public search API
   -------------------------------------------------------------------------- */

/**
 * Fetch one page of artworks across all open-access sources.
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
  query = '',
  sources = null,
  cursor,
  pageSize = DEFAULT_PAGE_SIZE,
  signal,
} = {}) {
  const trimmedQuery = String(query ?? '').trim()
  const enabledSources =
    Array.isArray(sources) && sources.length > 0
      ? sources.filter((id) => SOURCE_ORDER.includes(id))
      : null
  const places = resolveMuseumPlaces(countryName)
  const hasPlaceFilter = Boolean(countryName)
  const nextCursor = cloneCursor(cursor)
  const ctx = { places, countryName, hasPlaceFilter, from, to, query: trimmedQuery }
  const available = sourceAvailability(places, hasPlaceFilter, countryName, enabledSources, trimmedQuery)
  const errors = Object.fromEntries(SOURCE_ORDER.map((id) => [id, null]))
  const collected = Object.fromEntries(SOURCE_ORDER.map((id) => [id, []]))
  const attempted = new Set()

  const target = Math.max(1, Math.floor(pageSize))

  const canSourceContinue = (id) => {
    if (!available[id] || errors[id]) return false
    return stateCanContinue(nextCursor[id])
  }

  const collectedCount = () =>
    SOURCE_ORDER.reduce((sum, id) => sum + collected[id].length, 0)

  const runRound = async (needs) => {
    const entries = SOURCE_ORDER.filter((id) => (needs[id] ?? 0) > 0)
    if (entries.length === 0) return

    const results = await Promise.all(
      entries.map(async (id) => {
        attempted.add(id)
        try {
          const items = await SOURCE_TAKERS[id]({
            ...ctx,
            needed: needs[id],
            state: nextCursor[id],
            signal,
          })
          return { id, items, error: null }
        } catch (error) {
          if (isAbortError(error)) throw error
          return { id, items: [], error }
        }
      }),
    )

    for (const { id, items, error } of results) {
      const hadItems = collected[id].length > 0
      if (error) {
        // A source that already contributed works this page is not treated as
        // failed if a later top-up round hits a transient error.
        if (!hadItems) errors[id] = error
      } else {
        errors[id] = null
        collected[id].push(...items)
      }
    }
  }

  // First round: share the page evenly across every source that can respond,
  // giving any exhausted/unavailable source's share to the others.
  const initiallyActive = SOURCE_ORDER.filter(canSourceContinue)
  await runRound(splitEvenly(target, initiallyActive))

  // If some sources came up short (or failed), top up from the healthy ones.
  for (let pass = 0; pass < 2; pass += 1) {
    const missing = target - collectedCount()
    if (missing <= 0) break
    const candidates = SOURCE_ORDER.filter(canSourceContinue)
    if (candidates.length === 0) break
    const before = collectedCount()
    await runRound(splitEvenly(missing, candidates))
    if (collectedCount() === before && SOURCE_ORDER.some((id) => errors[id])) break
  }

  const failures = SOURCE_ORDER.filter((id) => errors[id]).map((id) => ({
    source: id,
    error: errors[id],
  }))
  const successfulSources = SOURCE_ORDER.filter(
    (id) => attempted.has(id) && !errors[id],
  )
  const artworks = interleave(collected)

  if (
    artworks.length === 0 &&
    attempted.size > 0 &&
    failures.length === attempted.size
  ) {
    const reason = [
      ...new Set(
        failures.map((failure) => describeMuseumError(failure.error)),
      ),
    ].join(' ')
    const error = new Error('All open-access sources failed')
    error.displayMessage = `All open-access sources couldn't be reached.${reason ? ` ${reason}` : ''}`
    error.causes = errors
    throw error
  }

  let total = 0
  for (const id of SOURCE_ORDER) {
    if (!available[id] || errors[id]) continue
    total += stateTotal(id, nextCursor[id])
  }

  const hasMore =
    artworks.length > 0 &&
    SOURCE_ORDER.some(
      (id) => available[id] && !errors[id] && stateCanContinue(nextCursor[id]),
    )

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
