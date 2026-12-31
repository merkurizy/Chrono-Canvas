import { useCallback, useEffect, useMemo, useState } from 'react'
import { countriesById } from '../data/worldMap.js'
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
const URL_SYNC_DELAY_MS = 140

const clamp = (value, min, max) => Math.min(Math.max(value, min), max)
const clampPosition = (value) => clamp(Math.round(value), 0, POSITION_MAX)

/** Keep only serialisable, known country data; look up the canonical name. */
function normalizeCountry(country) {
  if (!country?.id) return null
  const known = countriesById.get(String(country.id))
  if (!known) return null
  return { id: known.id, name: known.name }
}

/**
 * Read the initial filter state from the URL so views are shareable:
 *   ?country=380&from=1400&to=1600
 * Missing or malformed values fall back to "whole world, all time".
 */
function readFiltersFromUrl() {
  const fallback = { country: null, fromPos: 0, toPos: POSITION_MAX }
  try {
    const params = new URLSearchParams(window.location.search)

    const countryParam = params.get(PARAM_COUNTRY)
    const country = countryParam ? normalizeCountry({ id: countryParam }) : null

    const fromParam = params.get(PARAM_FROM)
    const toParam = params.get(PARAM_TO)
    const parsedFrom = fromParam !== null && fromParam.trim() !== '' ? Number(fromParam) : NaN
    const parsedTo = toParam !== null && toParam.trim() !== '' ? Number(toParam) : NaN
    let fromYear = Number.isFinite(parsedFrom) ? parsedFrom : YEAR_MIN
    let toYear = Number.isFinite(parsedTo) ? parsedTo : YEAR_MAX
    if (fromYear > toYear) [fromYear, toYear] = [toYear, fromYear]
    fromYear = clamp(fromYear, YEAR_MIN, YEAR_MAX)
    toYear = clamp(toYear, YEAR_MIN, YEAR_MAX)

    return {
      country,
      fromPos: yearToPosition(fromYear),
      toPos: yearToPosition(toYear),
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
 *   - the timeline span — integer rail positions plus derived calendar years
 *
 * State is mirrored to the URL (debounced, via `replaceState`) so a filtered
 * view can be bookmarked or shared. Phases 4+ (gallery/data fetching) only
 * need to read the returned values.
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

        if (filters.country) params.set(PARAM_COUNTRY, filters.country.id)

        const fromYear = positionToYear(filters.fromPos)
        const toYear = positionToYear(filters.toPos)
        if (fromYear > YEAR_MIN || toYear < YEAR_MAX) {
          params.set(PARAM_FROM, String(fromYear))
          params.set(PARAM_TO, String(toYear))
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

  const setRange = useCallback((fromPos, toPos) => {
    const nextFrom = clampPosition(Math.min(fromPos, toPos))
    const nextTo = clampPosition(Math.max(fromPos, toPos))
    setFilters((prev) => {
      if (prev.fromPos === nextFrom && prev.toPos === nextTo) return prev
      return { ...prev, fromPos: nextFrom, toPos: nextTo }
    })
  }, [])

  const selectPreset = useCallback(
    (presetId) => {
      const preset = getPresetById(presetId)
      if (preset) setRange(preset.from, preset.to)
    },
    [setRange],
  )

  const resetTimeline = useCallback(() => setRange(0, POSITION_MAX), [setRange])

  const resetFilters = useCallback(() => {
    setFilters({ country: null, fromPos: 0, toPos: POSITION_MAX })
  }, [])

  const from = useMemo(() => positionToYear(filters.fromPos), [filters.fromPos])
  const to = useMemo(() => positionToYear(filters.toPos), [filters.toPos])
  const activePreset = useMemo(
    () => getActivePresetId(filters.fromPos, filters.toPos),
    [filters.fromPos, filters.toPos],
  )

  return {
    selectedCountry: filters.country,
    selectCountry,
    fromPos: filters.fromPos,
    toPos: filters.toPos,
    from,
    to,
    activePreset,
    setRange,
    selectPreset,
    resetTimeline,
    resetFilters,
  }
}
