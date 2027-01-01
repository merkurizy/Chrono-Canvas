import { useCallback, useEffect, useMemo, useState } from 'react'
import { countriesById } from '../data/worldMap.js'
import { SOURCE_ORDER } from '../services/museums.js'
import {
  getActivePresetId,
  getPresetById,
  POSITION_MAX,
  positionToYear,
  YEAR_MAX,
  YEAR_MIN,
  yearToPosition,
} from '../utils/timeline.js'

/* Query-string keys owned by ChronoCanvas (other params are left untouched). */
const PARAM_COUNTRY = 'country'
const PARAM_FROM = 'from'
const PARAM_TO = 'to'
const PARAM_QUERY = 'q'
const PARAM_SOURCES = 'sources'
const PARAM_SORT = 'sort'
const URL_SYNC_DELAY_MS = 140

const VALID_SORTS = new Set(['mixed', 'oldest', 'newest'])

const clamp = (value, min, max) => Math.min(Math.max(value, min), max)
const clampPosition = (value) => clamp(Math.round(value), 0, POSITION_MAX)

/** Keep only serialisable, known country data; look up the canonical name. */
function normalizeCountry(country) {
  if (!country?.id) return null
  const known = countriesById.get(String(country.id))
  if (!known) return null
  return { id: known.id, name: known.name }
}

/** Clamp typed years into the timeline's calendar span, ordering them low → high. */
function normalizeYearRange(fromYear, toYear) {
  const parsedFrom = Number(fromYear)
  const parsedTo = Number(toYear)
  let from = Number.isFinite(parsedFrom) ? Math.round(parsedFrom) : YEAR_MIN
  let to = Number.isFinite(parsedTo) ? Math.round(parsedTo) : YEAR_MAX
  if (from > to) [from, to] = [to, from]
  return {
    from: clamp(from, YEAR_MIN, YEAR_MAX),
    to: clamp(to, YEAR_MIN, YEAR_MAX),
  }
}

/**
 * Read the initial filter state from the URL so views are shareable:
 *   ?country=380&from=1400&to=1600
 * Missing or malformed values fall back to "whole world, all time".
 */
function readFiltersFromUrl() {
  const fallback = {
    country: null,
    from: YEAR_MIN,
    to: YEAR_MAX,
    query: '',
    sources: [...SOURCE_ORDER],
    sort: 'mixed',
  }
  try {
    const params = new URLSearchParams(window.location.search)

    const countryParam = params.get(PARAM_COUNTRY)
    const country = countryParam ? normalizeCountry({ id: countryParam }) : null

    const fromParam = params.get(PARAM_FROM)
    const toParam = params.get(PARAM_TO)
    const parsedFrom = fromParam !== null && fromParam.trim() !== '' ? Number(fromParam) : NaN
    const parsedTo = toParam !== null && toParam.trim() !== '' ? Number(toParam) : NaN
    let from = Number.isFinite(parsedFrom) ? parsedFrom : YEAR_MIN
    let to = Number.isFinite(parsedTo) ? parsedTo : YEAR_MAX
    if (from > to) [from, to] = [to, from]

    const query = (params.get(PARAM_QUERY) ?? '').trim()

    const sourcesParam = params.get(PARAM_SOURCES)
    const parsedSources = sourcesParam
      ? sourcesParam
          .split(',')
          .map((s) => s.trim())
          .filter((s) => SOURCE_ORDER.includes(s))
      : []
    const sources = parsedSources.length > 0 ? [...new Set(parsedSources)] : [...SOURCE_ORDER]

    const sortParam = params.get(PARAM_SORT)
    const sort = VALID_SORTS.has(sortParam) ? sortParam : 'mixed'

    return {
      country,
      ...normalizeYearRange(from, to),
      query,
      sources,
      sort,
    }
  } catch {
    return fallback
  }
}

/**
 * Shared ChronoCanvas filter state.
 *
 * Owns the two filters the whole app consumes:
 *   - `selectedCountry` — `{ id, name } | null`
 *   - the era span — exact calendar years (typed or read from the URL) plus
 *     slider positions derived from them
 *
 * State is mirrored to the URL (debounced, via `replaceState`) so a filtered
 * view can be bookmarked or shared. Typed years are stored exactly; the
 * timeline's handles simply snap to the nearest rail position.
 */
export default function useFilters() {
  const [filters, setFilters] = useState(readFiltersFromUrl)

  /* Keep the address bar in sync with the filters without polluting history. */
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const params = new URLSearchParams(window.location.search)
        params.delete(PARAM_COUNTRY)
        params.delete(PARAM_FROM)
        params.delete(PARAM_TO)
        params.delete(PARAM_QUERY)
        params.delete(PARAM_SOURCES)
        params.delete(PARAM_SORT)

        if (filters.country) params.set(PARAM_COUNTRY, filters.country.id)

        if (filters.from > YEAR_MIN || filters.to < YEAR_MAX) {
          params.set(PARAM_FROM, String(filters.from))
          params.set(PARAM_TO, String(filters.to))
        }

        const trimmedQuery = filters.query.trim()
        if (trimmedQuery) params.set(PARAM_QUERY, trimmedQuery)

        if (filters.sources.length > 0 && filters.sources.length < SOURCE_ORDER.length) {
          params.set(PARAM_SOURCES, filters.sources.join(','))
        }

        if (filters.sort !== 'mixed') {
          params.set(PARAM_SORT, filters.sort)
        }

        const query = params.toString()
        const nextUrl = `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`
        if (nextUrl !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
          window.history.replaceState(window.history.state, '', nextUrl)
        }
      } catch {
        /* history / URL APIs can be restricted — filtering still works in memory */
      }
    }, URL_SYNC_DELAY_MS)

    return () => window.clearTimeout(timer)
  }, [filters])

  const selectCountry = useCallback((country) => {
    setFilters((prev) => {
      const next = normalizeCountry(country)
      if ((prev.country?.id ?? null) === (next?.id ?? null)) return prev
      return { ...prev, country: next }
    })
  }, [])

  /** Set an exact year span (used by typed inputs and era presets). */
  const setYears = useCallback((fromYear, toYear) => {
    const next = normalizeYearRange(fromYear, toYear)
    setFilters((prev) => {
      if (prev.from === next.from && prev.to === next.to) return prev
      return { ...prev, from: next.from, to: next.to }
    })
  }, [])

  /** Set the span from slider positions, snapping to the nearest years. */
  const setRange = useCallback((fromPos, toPos) => {
    const nextFrom = clampPosition(Math.min(fromPos, toPos))
    const nextTo = clampPosition(Math.max(fromPos, toPos))
    setYears(positionToYear(nextFrom), positionToYear(nextTo))
  }, [setYears])

  const selectPreset = useCallback(
    (presetId) => {
      const preset = getPresetById(presetId)
      if (preset) setYears(positionToYear(preset.from), positionToYear(preset.to))
    },
    [setYears],
  )

  const setQuery = useCallback((nextQuery) => {
    setFilters((prev) => {
      if (prev.query === nextQuery) return prev
      return { ...prev, query: nextQuery }
    })
  }, [])

  const toggleSource = useCallback((sourceId) => {
    if (!SOURCE_ORDER.includes(sourceId)) return
    setFilters((prev) => {
      const has = prev.sources.includes(sourceId)
      if (has && prev.sources.length === 1) {
        // Don't leave zero sources active — toggling the last active source resets to all.
        return { ...prev, sources: [...SOURCE_ORDER] }
      }
      const next = has
        ? prev.sources.filter((id) => id !== sourceId)
        : SOURCE_ORDER.filter((id) => id === sourceId || prev.sources.includes(id))
      return { ...prev, sources: next }
    })
  }, [])

  const resetSources = useCallback(() => {
    setFilters((prev) => {
      if (prev.sources.length === SOURCE_ORDER.length) return prev
      return { ...prev, sources: [...SOURCE_ORDER] }
    })
  }, [])

  const setSort = useCallback((nextSort) => {
    if (!VALID_SORTS.has(nextSort)) return
    setFilters((prev) => (prev.sort === nextSort ? prev : { ...prev, sort: nextSort }))
  }, [])

  const resetTimeline = useCallback(() => setYears(YEAR_MIN, YEAR_MAX), [setYears])

  const resetFilters = useCallback(() => {
    setFilters({
      country: null,
      from: YEAR_MIN,
      to: YEAR_MAX,
      query: '',
      sources: [...SOURCE_ORDER],
      sort: 'mixed',
    })
  }, [])

  const fromPos = useMemo(() => yearToPosition(filters.from), [filters.from])
  const toPos = useMemo(() => yearToPosition(filters.to), [filters.to])
  const activePreset = useMemo(
    () => getActivePresetId(fromPos, toPos),
    [fromPos, toPos],
  )

  return {
    selectedCountry: filters.country,
    selectCountry,
    fromPos,
    toPos,
    from: filters.from,
    to: filters.to,
    query: filters.query,
    setQuery,
    sources: filters.sources,
    toggleSource,
    resetSources,
    sort: filters.sort,
    setSort,
    activePreset,
    setRange,
    setYears,
    selectPreset,
    resetTimeline,
    resetFilters,
  }
}
