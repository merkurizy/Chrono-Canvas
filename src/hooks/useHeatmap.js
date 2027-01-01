import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { countriesById } from '../data/worldMap.js'
import { fetchHeatmapCounts } from '../services/heatmap.js'
import { isAbortError } from '../services/museums.js'

const INITIAL_STATE = {
  status: 'idle',
  counts: new Map(),
  maxCount: 0,
  loaded: 0,
  total: 1,
  error: null,
  partialError: null,
}

/**
 * Loads country artwork counts for the Atlas heatmap overlay.
 * Only fetches when `enabled` is true, and caches results per source in
 * `src/services/heatmap.js` so switching sources is fast.
 */
export default function useHeatmap({ enabled, source = 'all' }) {
  const [attempt, setAttempt] = useState(0)
  const queryKey = enabled ? `${source}|${attempt}` : ''
  const [state, setState] = useState(() => ({ ...INITIAL_STATE, queryKey }))
  const requestIdRef = useRef(0)

  if (enabled && state.queryKey !== queryKey) {
    setState({
      ...INITIAL_STATE,
      status: 'loading',
      queryKey,
    })
  }

  useEffect(() => {
    if (!enabled) return undefined

    requestIdRef.current += 1
    const requestId = requestIdRef.current
    const controller = new AbortController()

    fetchHeatmapCounts({
      source,
      signal: controller.signal,
      onUpdate: ({ counts, loaded, total, maxCount }) => {
        if (requestId !== requestIdRef.current) return
        setState((prev) => ({
          ...prev,
          status: 'loading',
          counts,
          loaded,
          total,
          maxCount,
          queryKey,
        }))
      },
    })
      .then(({ counts, maxCount, partialError }) => {
        if (requestId !== requestIdRef.current) return
        setState({
          status: 'ready',
          counts,
          maxCount,
          loaded: 1,
          total: 1,
          error: null,
          partialError,
          queryKey,
        })
      })
      .catch((error) => {
        if (isAbortError(error) || requestId !== requestIdRef.current) return
        setState((prev) => ({
          ...prev,
          status: 'error',
          error: error?.message || 'Could not load country counts.',
          queryKey,
        }))
      })

    return () => {
      controller.abort()
    }
  }, [enabled, source, attempt, queryKey])

  const retry = useCallback(() => setAttempt((v) => v + 1), [])

  const topCountries = useMemo(() => {
    const entries = []
    for (const [id, count] of state.counts.entries()) {
      const country = countriesById.get(id)
      if (country && count > 0) entries.push({ id, name: country.name, count })
    }
    return entries.sort((a, b) => b.count - a.count).slice(0, 6)
  }, [state.counts])

  const progress = state.total > 0 ? Math.min(1, state.loaded / state.total) : 0

  return {
    status: state.status,
    counts: state.counts,
    maxCount: state.maxCount,
    topCountries,
    progress,
    error: state.error,
    partialError: state.partialError,
    retry,
  }
}
