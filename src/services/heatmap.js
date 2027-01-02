/**
 * Country artwork-count service for the ChronoCanvas Heatmap.
 *
 * Fetches real, open-access artwork counts per country across the five sources:
 *   - `dr`      — single WordPress taxonomy request returns exact counts for
 *                 every country in Design Reviewed at once.
 *   - `aic`     — Art Institute of Chicago (`pagination.total`, limit=1).
 *   - `met`     — The Met Collection API (`total`, limit=1).
 *   - `cma`     — Cleveland Museum of Art (`info.total`, limit=1).
 *   - `commons` — Wikimedia Commons poster categories (`totalhits`, srlimit=1).
 *
 * Results are cached per source in memory and streamed progressively via
 * `onProgress`, so the map lights up smoothly as counts arrive.
 */

import { countries } from '../data/worldMap.js'
import { isAbortError, SOURCE_ORDER } from './museums.js'
import {
  COMMONS_POSTER_CATEGORIES,
  DESIGN_REVIEWED_COUNTRIES,
  HEATMAP_COUNTRY_NAMES,
  resolveMuseumPlaces,
} from './placeNames.js'

const CACHE_TTL_MS = 30 * 60 * 1000
const REQUEST_TIMEOUT_MS = 12000

const AIC_BASE = 'https://api.artic.edu/api/v1'
const AIC_USER_AGENT = 'ChronoCanvas/0.1 (static client-side art explorer)'
const MET_BASE = 'https://collectionapi.metmuseum.org/public/collection'
const DR_BASE = 'https://designreviewed.com/'
const COMMONS_API = 'https://commons.wikimedia.org/w/api.php'
const COMMONS_USER_AGENT = 'ChronoCanvas/0.1 (static client-side art explorer)'
const CMA_BASE = 'https://openaccess-api.clevelandart.org/api/artworks/'

/* Map canonical country name → world-atlas country ID */
const NAME_TO_ID = new Map(countries.map((c) => [c.name, c.id]))

/* Reverse lookup: Design Reviewed term ID → world-atlas country ID */
const DR_TERM_TO_ID = new Map()
for (const [countryName, termId] of Object.entries(DESIGN_REVIEWED_COUNTRIES)) {
  const id = NAME_TO_ID.get(countryName)
  if (id) DR_TERM_TO_ID.set(termId, id)
}

/** In-memory cache: sourceId → { counts: Map<countryId, number>, expiresAt } */
const sourceCache = new Map()

function withTimeout(signal, ms = REQUEST_TIMEOUT_MS) {
  const timeout = AbortSignal.timeout?.(ms)
  if (!timeout) return signal
  if (!signal) return timeout
  if (typeof AbortSignal.any === 'function') return AbortSignal.any([signal, timeout])
  return signal
}

async function fetchJson(url, { signal, headers } = {}) {
  const response = await fetch(url, {
    signal: withTimeout(signal),
    headers,
    referrerPolicy: 'no-referrer',
  })
  if (!response.ok) {
    const error = new Error(`HTTP ${response.status}`)
    error.status = response.status
    throw error
  }
  return response.json()
}

/* --------------------------------------------------------------------------
   Per-source count fetchers
   -------------------------------------------------------------------------- */

async function fetchDrCounts({ signal, onProgress }) {
  const url = `${DR_BASE}?rest_route=/wp/v2/country&per_page=100&_fields=id,name,count`
  const rows = await fetchJson(url, {
    signal,
    headers: { Accept: 'application/json' },
  })
  const counts = new Map()
  if (Array.isArray(rows)) {
    for (const row of rows) {
      const countryId = DR_TERM_TO_ID.get(row?.id)
      const count = Number(row?.count)
      if (countryId && Number.isFinite(count) && count > 0) {
        counts.set(countryId, (counts.get(countryId) ?? 0) + count)
      }
    }
  }
  onProgress?.({ counts: new Map(counts), loaded: 1, total: 1 })
  return counts
}

async function fetchAicCount(countryName, signal) {
  const places = resolveMuseumPlaces(countryName)
  const aicPlaces = places.aic
  if (!aicPlaces || aicPlaces.length === 0) return 0

  const parts = ['query[bool][must][0][term][is_public_domain]=true']
  if (aicPlaces.length === 1) {
    parts.push(
      `query[bool][must][1][term][place_of_origin.keyword]=${encodeURIComponent(aicPlaces[0])}`,
    )
  } else {
    aicPlaces.forEach((place, index) => {
      parts.push(
        `query[bool][must][1][bool][should][${index}][term][place_of_origin.keyword]=${encodeURIComponent(place)}`,
      )
    })
  }
  parts.push('page=1', 'limit=1', 'fields=id')

  const data = await fetchJson(`${AIC_BASE}/artworks/search?${parts.join('&')}`, {
    signal,
    headers: { 'AIC-User-Agent': AIC_USER_AGENT },
  })
  const total = Number(data?.pagination?.total)
  return Number.isFinite(total) && total > 0 ? total : 0
}

async function fetchMetCount(countryName, signal) {
  const places = resolveMuseumPlaces(countryName)
  if (!places.met) return 0
  const params = new URLSearchParams({
    hasImages: 'true',
    geoLocation: places.met,
    q: '*',
    limit: '1',
  })
  const data = await fetchJson(`${MET_BASE}/v1.1/search?${params.toString()}`, {
    signal,
  })
  const total = Number(data?.total)
  return Number.isFinite(total) && total > 0 ? total : 0
}

async function fetchCmaCount(countryName, signal) {
  const places = resolveMuseumPlaces(countryName)
  if (!places.cma) return 0
  const params = new URLSearchParams({
    has_image: '1',
    cc0: '1',
    culture: places.cma,
    limit: '1',
    chronocanvas: '1',
  })
  const data = await fetchJson(`${CMA_BASE}?${params.toString()}`, {
    signal,
    headers: { Origin: 'https://chronocanvas.app' },
  })
  const total = Number(data?.info?.total)
  return Number.isFinite(total) && total > 0 ? total : 0
}

async function fetchCommonsCount(countryName, signal) {
  const category = COMMONS_POSTER_CATEGORIES[countryName]
  if (!category) return 0
  const params = new URLSearchParams({
    action: 'query',
    format: 'json',
    origin: '*',
    list: 'search',
    srsearch: `deepcat:"${category}" filetype:bitmap`,
    srnamespace: '6',
    srlimit: '1',
    srinfo: 'totalhits',
    srprop: '',
  })
  const data = await fetchJson(`${COMMONS_API}?${params.toString()}`, {
    signal,
    headers: { 'User-Agent': COMMONS_USER_AGENT },
  })
  if (data?.error) throw new Error(data.error.info || data.error.code || 'Commons error')
  const total = Number(data?.query?.searchinfo?.totalhits)
  return Number.isFinite(total) && total > 0 ? total : 0
}

const SINGLE_COUNT_FETCHERS = {
  aic: { fn: fetchAicCount, concurrency: 4, names: HEATMAP_COUNTRY_NAMES },
  met: { fn: fetchMetCount, concurrency: 4, names: HEATMAP_COUNTRY_NAMES },
  cma: { fn: fetchCmaCount, concurrency: 4, names: HEATMAP_COUNTRY_NAMES },
  commons: {
    fn: fetchCommonsCount,
    concurrency: 2,
    names: HEATMAP_COUNTRY_NAMES.filter((name) => Boolean(COMMONS_POSTER_CATEGORIES[name])),
  },
}

/**
 * Fetch country counts for a single source, streaming progress as requests finish.
 */
async function fetchSourceCounts(source, { signal, onProgress }) {
  const cached = sourceCache.get(source)
  if (cached && cached.expiresAt > Date.now()) {
    onProgress?.({ counts: new Map(cached.counts), loaded: 1, total: 1 })
    return cached.counts
  }

  if (source === 'dr') {
    const counts = await fetchDrCounts({ signal, onProgress })
    sourceCache.set(source, { counts, expiresAt: Date.now() + CACHE_TTL_MS })
    return counts
  }

  const config = SINGLE_COUNT_FETCHERS[source]
  if (!config) return new Map()

  const entries = config.names
    .map((name) => ({ name, id: NAME_TO_ID.get(name) }))
    .filter((entry) => Boolean(entry.id))

  const counts = new Map()
  let nextIndex = 0
  let loaded = 0
  let succeeded = 0
  let firstError = null

  const workers = Array.from(
    { length: Math.min(config.concurrency, entries.length) },
    async () => {
      while (nextIndex < entries.length) {
        if (signal?.aborted) return
        const { name, id } = entries[nextIndex]
        nextIndex += 1
        try {
          const count = await config.fn(name, signal)
          succeeded += 1
          if (count > 0) counts.set(id, count)
        } catch (error) {
          if (isAbortError(error)) throw error
          if (!firstError) firstError = error
        } finally {
          loaded += 1
          if (loaded % 3 === 0 || loaded === entries.length) {
            onProgress?.({ counts: new Map(counts), loaded, total: entries.length })
          }
        }
      }
    },
  )

  const results = await Promise.allSettled(workers)
  const aborted = results.find((r) => r.status === 'rejected' && isAbortError(r.reason))
  if (aborted) throw aborted.reason

  if (succeeded === 0 && firstError) throw firstError

  sourceCache.set(source, { counts, expiresAt: Date.now() + CACHE_TTL_MS })
  return counts
}

/**
 * Fetch heatmap counts for `source` (`'all'` or one of `SOURCE_ORDER`).
 * Calls `onUpdate({ counts, loaded, total, maxCount, topCountries })` as data
 * arrives. Returns the final merged summary.
 */
export async function fetchHeatmapCounts({ source = 'all', signal, onUpdate } = {}) {
  const sourcesToFetch = source === 'all' ? SOURCE_ORDER : [source]
  const perSourceMaps = new Map()
  const perSourceProgress = new Map()
  const errors = []

  const mergeAndEmit = () => {
    const merged = new Map()
    for (const map of perSourceMaps.values()) {
      for (const [id, count] of map.entries()) {
        merged.set(id, (merged.get(id) ?? 0) + count)
      }
    }
    let loaded = 0
    let total = 0
    for (const s of sourcesToFetch) {
      const p = perSourceProgress.get(s)
      if (p) {
        loaded += p.loaded
        total += p.total
      } else {
        total += 1
      }
    }
    const maxCount = merged.size > 0 ? Math.max(...merged.values()) : 0
    onUpdate?.({
      counts: merged,
      loaded,
      total: Math.max(total, 1),
      maxCount,
    })
    return { counts: merged, maxCount }
  }

  // Start Design Reviewed first for instant feedback when showing "all"
  const ordered = sourcesToFetch.includes('dr')
    ? ['dr', ...sourcesToFetch.filter((s) => s !== 'dr')]
    : sourcesToFetch

  await Promise.all(
    ordered.map(async (s) => {
      try {
        const result = await fetchSourceCounts(s, {
          signal,
          onProgress: ({ counts, loaded, total }) => {
            perSourceMaps.set(s, counts)
            perSourceProgress.set(s, { loaded, total })
            mergeAndEmit()
          },
        })
        perSourceMaps.set(s, result)
      } catch (error) {
        if (isAbortError(error)) throw error
        errors.push({ source: s, error })
        perSourceProgress.set(s, { loaded: 1, total: 1 })
        mergeAndEmit()
      }
    }),
  )

  const final = mergeAndEmit()
  if (final.counts.size === 0 && errors.length === sourcesToFetch.length) {
    throw errors[0]?.error ?? new Error('Could not load heatmap counts.')
  }
  return {
    ...final,
    partialError:
      errors.length > 0 && errors.length < sourcesToFetch.length
        ? `${errors.length} ${errors.length === 1 ? 'source' : 'sources'} unavailable`
        : null,
  }
}

/* --------------------------------------------------------------------------
   Logarithmic color ramp tuned for the "PRESS PROOF" theme.
   Straw paper → sunflower → vermilion → warm-black ink. Literal RGB stops
   (canvas / SVG paint needs literals); keep in sync with the spot inks in
   src/styles/theme.css.
   -------------------------------------------------------------------------- */

const RAMP_STOPS = [
  [0.0, [238, 238, 234]],  // pale plaster (1 work)
  [0.28, [201, 198, 191]], // warm stone
  [0.56, [120, 117, 112]], // slate graphite
  [0.82, [40, 38, 36]],    // deep charcoal
  [1.0, [214, 31, 38]],    // leica / criterion crimson
]

export const HEATMAP_EMPTY_COLOR = '#f4f4f2'

function lerp(a, b, t) {
  return Math.round(a + (b - a) * t)
}

/**
 * Convert a country's artwork count into a Press Proof heatmap fill color.
 * Uses log scaling so massive collections don't wash out mid-size countries.
 */
export function getHeatmapColor(count, maxCount) {
  if (!count || count <= 0 || !maxCount || maxCount <= 0) return HEATMAP_EMPTY_COLOR
  const norm = Math.min(1, Math.max(0, Math.log1p(count) / Math.log1p(maxCount)))
  for (let i = 1; i < RAMP_STOPS.length; i += 1) {
    const [p1, c1] = RAMP_STOPS[i - 1]
    const [p2, c2] = RAMP_STOPS[i]
    if (norm <= p2) {
      const localT = p2 === p1 ? 0 : (norm - p1) / (p2 - p1)
      return `rgb(${lerp(c1[0], c2[0], localT)}, ${lerp(c1[1], c2[1], localT)}, ${lerp(c1[2], c2[2], localT)})`
    }
  }
  const last = RAMP_STOPS[RAMP_STOPS.length - 1][1]
  return `rgb(${last[0]}, ${last[1]}, ${last[2]})`
}

/** Build a CSS linear-gradient string matching the exact heatmap ramp. */
export const HEATMAP_GRADIENT_CSS = `linear-gradient(90deg, ${RAMP_STOPS.map(
  ([pos, [r, g, b]]) => `rgb(${r}, ${g}, ${b}) ${Math.round(pos * 100)}%`,
).join(', ')})`
