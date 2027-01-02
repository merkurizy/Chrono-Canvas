import { useCallback, useEffect, useMemo, useState } from 'react'
import { Flame, Globe2, LoaderCircle, Map as MapIcon, RotateCcw } from 'lucide-react'
import useHeatmap from '../../hooks/useHeatmap.js'
import { HEATMAP_GRADIENT_CSS } from '../../services/heatmap.js'
import { SOURCE_ORDER, SOURCE_SHORT_LABELS } from '../../services/museums.js'
import Globe from '../Globe/Globe.jsx'
import Map from '../Map/Map.jsx'
import CountUp from '../Motion/CountUp.jsx'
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
 * Atlas — Gallery Monochrome world viewer paired with a clean region panel
 * and ranked collection counts.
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
      <span className="reg-mark reg-mark--tl" aria-hidden="true" />
      <span className="reg-mark reg-mark--tr" aria-hidden="true" />
      <span className="reg-mark reg-mark--bl" aria-hidden="true" />
      <span className="reg-mark reg-mark--br" aria-hidden="true" />
      <header className="atlas__head">
        <div className="atlas__headline">
          <h1 className="atlas__title" id="atlas-title">
            World art, indexed by place and century.
          </h1>
        </div>

        <div className="atlas__intro">
          <p className="atlas__lede">
            Select a country and a span of years to browse open-access paintings, posters,
            and graphic design from five museum collections.
          </p>
        </div>
      </header>

      <div className="atlas__deck">
        <div className="atlas__stage">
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

            <span className="atlas__hud atlas__hud--tl" aria-hidden="true">
              <span className="atlas__hud-dot" />
              {activeView === 'globe' ? 'Plate 01 · Orbital view' : 'Plate 01 · Planar view'}
            </span>
            <span className="atlas__hud atlas__hud--bl" aria-hidden="true">
              Graticule 15° · open data feed
            </span>

            <div className="atlas__toolbar">
              <button
                type="button"
                className={`atlas__heatmap-toggle${heatmapEnabled ? ' atlas__heatmap-toggle--active' : ''}`}
                aria-pressed={heatmapEnabled}
                onClick={() => setHeatmapEnabled((v) => !v)}
                title={heatmapEnabled ? 'Hide country heatmap' : 'Show country heatmap'}
              >
                <Flame size={14} strokeWidth={2.2} aria-hidden="true" />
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
                  <Globe2 size={14} strokeWidth={2.2} aria-hidden="true" />
                  Globe
                </button>
                <button
                  type="button"
                  className="atlas__switch-btn"
                  aria-pressed={activeView === 'map'}
                  onClick={() => chooseView('map')}
                >
                  <MapIcon size={14} strokeWidth={2.2} aria-hidden="true" />
                  Map
                </button>
              </div>
            </div>
          </div>

          {/* Plate caption + heatmap controls, kept below the canvas so they
              never cover the globe controls or the map. */}
          <div className="atlas__plate">
            <p className="atlas__caption">
              <span className="atlas__caption-strong">
                {activeView === 'globe' ? 'Interactive globe' : 'Flat world map'}
              </span>
              <span className="atlas__caption-hint">
                {activeView === 'globe'
                  ? 'Drag to spin · scroll to zoom · click a country'
                  : 'Click a country to select · click the ocean to clear'}
              </span>
            </p>

            {heatmapEnabled && (
              <div className="atlas__heatmap-panel" role="region" aria-label="Heatmap controls">
                <div
                  className="atlas__heatmap-sources"
                  role="group"
                  aria-label="Heatmap source filter"
                >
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
                      <LoaderCircle
                        className="atlas__spinner"
                        size={13}
                        strokeWidth={2.2}
                        aria-hidden="true"
                      />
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
        </div>

        <aside className="atlas__rail" aria-label="Region readout and ranking">
          <div className="atlas__region" aria-live="polite">
            <p className="atlas__region-label">
              <span
                className={`atlas__region-pin${hasSelection ? ' atlas__region-pin--live' : ''}`}
                aria-hidden="true"
              />
              Now showing
            </p>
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
                  <RotateCcw size={13} strokeWidth={2.2} aria-hidden="true" />
                  Clear selection
                </button>
                <p className="atlas__hint">
                  Click the country or the ocean to clear, or press Esc.
                </p>
              </div>
            ) : (
              <p className="atlas__hint">
                {activeView === 'globe'
                  ? 'Drag to spin, scroll to zoom, then click a country to select it.'
                  : 'Click a country to select it. Click the ocean or press Esc to clear.'}
              </p>
            )}
          </div>

          {heatmapEnabled && heatmap.topCountries.length > 0 && (
            <div className="atlas__leaderboard">
              <p className="atlas__leaderboard-label">
                <span className="atlas__leaderboard-title">
                  <Flame size={13} strokeWidth={2.2} aria-hidden="true" />
                  Most works
                </span>
                <span className="atlas__leaderboard-filter">
                  {heatmapSource !== 'all' ? SOURCE_SHORT_LABELS[heatmapSource] : 'All feeds'}
                </span>
              </p>
              <ol className="atlas__leaderboard-list">
                {heatmap.topCountries.map((entry, index) => {
                  const isSelected = selectedCountry?.id === entry.id
                  const ratio =
                    heatmap.maxCount > 0
                      ? Math.max(4, Math.round((entry.count / heatmap.maxCount) * 100))
                      : 0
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
                        <span className="atlas__leaderboard-rank" aria-hidden="true">
                          {String(index + 1).padStart(2, '0')}
                        </span>
                        <span className="atlas__leaderboard-name">{entry.name}</span>
                        <span className="atlas__leaderboard-count">
                          <CountUp value={entry.count} format={countFormat} />
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ol>
            </div>
          )}
        </aside>
      </div>
    </section>
  )
}
