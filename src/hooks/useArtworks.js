import { useCallback, useEffect, useRef, useState } from 'react'
import {
  createSearchCursor,
  describeMuseumError,
  isAbortError,
  searchArtworks,
} from '../services/museums.js'

const DEBOUNCE_MS = 280

const INITIAL_DATA = {
  status: 'loading',
  artworks: [],
  total: 0,
  hasMore: false,
  warning: null,
  error: null,
  isLoadingMore: false,
  loadMoreError: null,
}

function errorMessage(error) {
  return error?.displayMessage || describeMuseumError(error)
}

/**
 * Fetch open-access artworks for the current country + era filter.
 *
 * - Re-runs whenever the country or year span changes (debounced, so dragging
 *   the timeline does not fire a request per pixel; stale requests are aborted).
 * - Pages through results via `loadMore`, appending new artworks and skipping
 *   duplicates.
 * - Exposes `retry` for the error state.
 *
 * `status`: 'loading' | 'success' | 'empty' | 'error'.
 */
export default function useArtworks({
  country,
  from,
  to,
  query = '',
  sources = null,
  pageSize,
  debounceMs = DEBOUNCE_MS,
}) {
  const countryName = country?.name ?? null
  const normalizedQuery = String(query ?? '').trim()
  const sourcesKey = Array.isArray(sources) ? sources.join(',') : ''
  const [attempt, setAttempt] = useState(0)
  const queryKey = `${countryName ?? ''}|${from}|${to}|${normalizedQuery}|${sourcesKey}|${pageSize ?? ''}|${attempt}`
  const [state, setState] = useState(() => ({ ...INITIAL_DATA, queryKey }))

  /* A new filter/retry starts from a clean loading slate before the effect runs. */
  if (state.queryKey !== queryKey) {
    setState({ ...INITIAL_DATA, queryKey })
  }

  const requestIdRef = useRef(0)
  const hasRequestedRef = useRef(false)
  const cursorRef = useRef(null)
  const loadingMoreRef = useRef(false)
  const loadMoreAbortRef = useRef(null)

  useEffect(() => {
    requestIdRef.current += 1
    const requestId = requestIdRef.current

    loadMoreAbortRef.current?.abort()
    loadMoreAbortRef.current = null
    loadingMoreRef.current = false
    cursorRef.current = null

    const controller = new AbortController()
    const delay = hasRequestedRef.current ? debounceMs : 0
    hasRequestedRef.current = true

    const timer = window.setTimeout(async () => {
      try {
        const result = await searchArtworks({
          countryName,
          from,
          to,
          query: normalizedQuery,
          sources,
          cursor: createSearchCursor(),
          pageSize,
          signal: controller.signal,
        })
        if (requestId !== requestIdRef.current) return
        cursorRef.current = result.nextCursor
        setState({
          status: result.artworks.length > 0 ? 'success' : 'empty',
          artworks: result.artworks,
          total: result.total,
          hasMore: result.hasMore,
          warning: result.warning,
          error: null,
          isLoadingMore: false,
          loadMoreError: null,
          queryKey,
        })
      } catch (error) {
        if (isAbortError(error) || requestId !== requestIdRef.current) return
        setState({
          status: 'error',
          artworks: [],
          total: 0,
          hasMore: false,
          warning: null,
          error: errorMessage(error),
          isLoadingMore: false,
          loadMoreError: null,
          queryKey,
        })
      }
    }, delay)

    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [countryName, from, to, normalizedQuery, sources, sourcesKey, pageSize, debounceMs, attempt, queryKey])

  const loadMore = useCallback(async () => {
    if (loadingMoreRef.current) return
    const cursor = cursorRef.current
    if (!cursor) return

    const requestId = requestIdRef.current
    const controller = new AbortController()
    loadMoreAbortRef.current = controller
    loadingMoreRef.current = true
    setState((prev) => ({ ...prev, isLoadingMore: true, loadMoreError: null }))

    try {
      const result = await searchArtworks({
        countryName,
        from,
        to,
        query: normalizedQuery,
        sources,
        cursor,
        pageSize,
        signal: controller.signal,
      })
      if (requestId !== requestIdRef.current) return
      cursorRef.current = result.nextCursor
      setState((prev) => {
        const seen = new Set(prev.artworks.map((artwork) => artwork.key))
        const fresh = result.artworks.filter((artwork) => !seen.has(artwork.key))
        return {
          ...prev,
          artworks: [...prev.artworks, ...fresh],
          status: 'success',
          total: result.total || prev.total,
          hasMore: result.hasMore,
          warning: result.warning,
          isLoadingMore: false,
          loadMoreError: null,
        }
      })
    } catch (error) {
      if (isAbortError(error) || requestId !== requestIdRef.current) return
      setState((prev) => ({
        ...prev,
        isLoadingMore: false,
        loadMoreError: errorMessage(error),
      }))
    } finally {
      if (loadMoreAbortRef.current === controller) {
        loadMoreAbortRef.current = null
        loadingMoreRef.current = false
      }
    }
  }, [countryName, from, to, normalizedQuery, sources, pageSize])

  const retry = useCallback(() => setAttempt((value) => value + 1), [])

  return { ...state, loadMore, retry }
}
