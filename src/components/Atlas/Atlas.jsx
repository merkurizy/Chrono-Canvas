import { useCallback, useEffect, useMemo, useState } from 'react'
import { Flame, Globe2, LoaderCircle, Map as MapIcon, RotateCcw } from 'lucide-react'
import useHeatmap from '../../hooks/useHeatmap.js'
import { HEATMAP_GRADIENT_CSS } from '../../services/heatmap.js'
import { SOURCE_ORDER, SOURCE_SHORT_LABELS } from '../../services/museums.js'
import Globe from '../Globe/Globe.jsx'
import Map from '../Map/Map.jsx'
import './Atlas.css'

const VIEW_STORAGE_KEY = 'chronocanvas:view'
const countFormat = new Intl.NumberFormat('en-US')

/** Feature-detect WebGL once so we can fall back to the flat SVG map if needed. */
function detectWebGL() {
  try {
    const canvas = document.createElement('canvas')
    return Boolean(
      window.WebGLRenderingContext && (canvas.getContext('webgl2') || canvas.getContext('webgl')),
    )
  } catch {
    return false
  }
}

function readStoredView() {
  try {
    const value = window.localStorage.getItem(VIEW_STORAGE_KEY)
    return value === 'globe' || value === 'map' ? value : null
  } catch {
    return null
  }
}

/**
 * Atlas — the hero "instrument": a rail with the editorial intro and the
 * selected-region readout, plus the interactive viewer (3D globe or flat SVG
 * map). Both viewers share the same selection state and map the ocean / repeat
 * click to `null`.
 *
 * Props:
 *   selectedCountry  — `{ id, name } | null`
 *   onSelectCountry  — setter for the shared selection state
 */
export default function Atlas({ selectedCountry, onSelectCountry }) {
  const [webglAvailable] = useState(detectWebGL)
  const [globeFailed, setGlobeFailed] = useState(false)
  const [view, setView] = useState(() => {
    if (!detectWebGL()) return 'map'
    return readStoredView() ?? 'globe'
  })
  const [heatmapEnabled, setHeatmapEnabled] = useState(true)
  const [heatmapSource, setHeatmapSource] = useState('all')

  const heatmap = useHeatmap({ enabled: heatmapEnabled, source: heatmapSource })
  const heatmapProp = useMemo(
    () => ({
      enabled: heatmapEnabled,
      counts: heatmap.counts,
      maxCount: heatmap.maxCount,
    }),
    [heatmapEnabled, heatmap.counts, heatmap.maxCount],
  )

  const globeUsable = webglAvailable && !globeFailed
  const activeView = globeUsable ? view : 'map'

  const chooseView = useCallback(
    (nextView) => {
      if (nextView === 'globe' && !globeUsable) return
      setView(nextView)
      try {
        window.localStorage.setItem(VIEW_STORAGE_KEY, nextView)
      } catch {
        /* storage can be unavailable (private mode); the choice just won't persist */
      }
    },
    [globeUsable],
  )

  const handleGlobeUnavailable = useCallback(() => {
    setGlobeFailed(true)
    setView('map')
  }, [])

  /* Escape clears the selection from anywhere on the page. */
  useEffect(() => {
    if (!selectedCountry) return undefined
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onSelectCountry(null)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [selectedCountry, onSelectCountry])

  const hasSelection = Boolean(selectedCountry)

  return (
    <section className="atlas" aria-labelledby="atlas-title">
      <div className="atlas__rail">
        <div className="atlas__intro">
          <h1 className="atlas__title" id="atlas-title">
            Where in the world?
          </h1>
          <p className="atlas__lede">
            Spin the globe and select a country to explore open-access artworks made there.
          </p>
        </div>

        {/* TODO: Customize the selected-region readout card */}
        <div className="atlas__region" aria-live="polite">
          <p className="atlas__region-label">Region</p>
          <p
            className={`atlas__region-name${hasSelection ? '' : ' atlas__region-name--empty'}`}
          >
            {hasSelection ? selectedCountry.name : 'The whole world'}
          </p>

          {hasSelection ? (
            <div className="atlas__region-actions">
              <button
                type="button"
                className="atlas__clear"
                onClick={() => onSelectCountry(null)}
              >
                <RotateCcw size={14} strokeWidth={2.2} aria-hidden="true" />
                Clear selection
              </button>
              <p className="atlas__hint">
                Click the selected country or the ocean to clear it, or press Esc.
              </p>
            </div>
          ) : (
            <p className="atlas__hint">
              {activeView === 'globe'
                ? 'Drag to spin the globe, scroll to zoom, and click a country to select it.'
                : 'Click a country to select it. Click the ocean or press Esc to clear.'}
            </p>
          )}
        </div>

        {heatmapEnabled && heatmap.topCountries.length > 0 && (
          <div className="atlas__leaderboard">
            <p className="atlas__leaderboard-label">
              <Flame size={13} strokeWidth={2.2} aria-hidden="true" />
              Most works
              {heatmapSource !== 'all' ? ` · ${SOURCE_SHORT_LABELS[heatmapSource]}` : ''}
            </p>
            <ol className="atlas__leaderboard-list">
              {heatmap.topCountries.map((entry) => {
                const isSelected = selectedCountry?.id === entry.id
                const ratio = heatmap.maxCount > 0 ? Math.max(4, Math.round((entry.count / heatmap.maxCount) * 100)) : 0
                return (
                  <li key={entry.id}>
                    <button
                      type="button"
                      className={`atlas__leaderboard-item${isSelected ? ' atlas__leaderboard-item--active' : ''}`}
                      onClick={() =>
                        onSelectCountry(isSelected ? null : { id: entry.id, name: entry.name })
                      }
                    >
                      <span
                        className="atlas__leaderboard-fill"
                        style={{ width: `${ratio}%` }}
                        aria-hidden="true"
                      />
                      <span className="atlas__leaderboard-name">{entry.name}</span>
                      <span className="atlas__leaderboard-count">
                        {countFormat.format(entry.count)}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ol>
          </div>
        )}
      </div>

      {/* TODO: Customize the viewer backdrop (gradient, glow, orbit ring pseudo-element) */}
      <div className="atlas__viewer">
        {activeView === 'globe' ? (
          <Globe
            selectedCountry={selectedCountry}
            onSelectCountry={onSelectCountry}
            onUnavailable={handleGlobeUnavailable}
            heatmap={heatmapProp}
          />
        ) : (
          <Map
            selectedCountry={selectedCountry}
            onSelectCountry={onSelectCountry}
            heatmap={heatmapProp}
          />
        )}

        {/* TODO: Customize the view switch (segmented pill, active state, glass blur) */}
        <div className="atlas__toolbar">
          <button
            type="button"
            className={`atlas__heatmap-toggle${heatmapEnabled ? ' atlas__heatmap-toggle--active' : ''}`}
            aria-pressed={heatmapEnabled}
            onClick={() => setHeatmapEnabled((v) => !v)}
            title="Show country heatmap"
          >
            <Flame size={15} strokeWidth={2.2} aria-hidden="true" />
            <span>Heatmap</span>
          </button>

          <div className="atlas__switch" role="group" aria-label="Map view">
            <button
              type="button"
              className="atlas__switch-btn"
              aria-pressed={activeView === 'globe'}
              disabled={!globeUsable}
              title={globeUsable ? '3D globe' : '3D globe is not available on this device'}
              onClick={() => chooseView('globe')}
            >
              <Globe2 size={15} strokeWidth={2.2} aria-hidden="true" />
              Globe
            </button>
            <button
              type="button"
              className="atlas__switch-btn"
              aria-pressed={activeView === 'map'}
              onClick={() => chooseView('map')}
            >
              <MapIcon size={15} strokeWidth={2.2} aria-hidden="true" />
              Map
            </button>
          </div>
        </div>

        {heatmapEnabled && (
          <div className="atlas__heatmap-panel" role="region" aria-label="Heatmap controls">
            <div className="atlas__heatmap-sources" role="group" aria-label="Heatmap source filter">
              <button
                type="button"
                className="atlas__heatmap-pill"
                aria-pressed={heatmapSource === 'all'}
                onClick={() => setHeatmapSource('all')}
              >
                All sources
              </button>
              {SOURCE_ORDER.map((sourceId) => (
                <button
                  key={sourceId}
                  type="button"
                  className="atlas__heatmap-pill"
                  aria-pressed={heatmapSource === sourceId}
                  onClick={() => setHeatmapSource(sourceId)}
                >
                  <span
                    className={`atlas__heatmap-dot atlas__heatmap-dot--${sourceId}`}
                    aria-hidden="true"
                  />
                  {SOURCE_SHORT_LABELS[sourceId]}
                </button>
              ))}
            </div>

            <div className="atlas__heatmap-legend">
              <span className="atlas__heatmap-legend-label">0</span>
              <span
                className="atlas__heatmap-bar"
                style={{ background: HEATMAP_GRADIENT_CSS }}
                aria-hidden="true"
              />
              <span className="atlas__heatmap-legend-label">
                {heatmap.maxCount > 0 ? countFormat.format(heatmap.maxCount) : '—'}
              </span>

              {heatmap.status === 'loading' && (
                <span className="atlas__heatmap-status" aria-live="polite">
                  <LoaderCircle className="atlas__spinner" size={13} strokeWidth={2.2} aria-hidden="true" />
                  {Math.round(heatmap.progress * 100)}%
                </span>
              )}

              {heatmap.status === 'error' && (
                <button type="button" className="atlas__heatmap-retry" onClick={heatmap.retry}>
                  <RotateCcw size={12} strokeWidth={2.2} aria-hidden="true" />
                  Retry
                </button>
              )}

              {heatmap.status === 'ready' && heatmap.partialError && (
                <span className="atlas__heatmap-status atlas__heatmap-status--warn">
                  {heatmap.partialError}
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
