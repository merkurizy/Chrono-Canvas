import { useCallback, useEffect, useState } from 'react'
import { Globe2, Map as MapIcon, RotateCcw } from 'lucide-react'
import Globe from '../Globe/Globe.jsx'
import Map from '../Map/Map.jsx'
import './Atlas.css'

const VIEW_STORAGE_KEY = 'chronocanvas:view'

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
      {/* TODO: Customize the left rail (width via --atlas-rail-width, background, padding) */}
      <div className="atlas__rail">
        <div className="atlas__intro">
          <h2 className="atlas__title" id="atlas-title">
            Where in the world?
          </h2>
          <p className="atlas__lede">
            Spin the globe and pick a country to see the art made there.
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
      </div>

      {/* TODO: Customize the viewer backdrop (gradient, glow, orbit ring pseudo-element) */}
      <div className="atlas__viewer">
        {activeView === 'globe' ? (
          <Globe
            selectedCountry={selectedCountry}
            onSelectCountry={onSelectCountry}
            onUnavailable={handleGlobeUnavailable}
          />
        ) : (
          <Map selectedCountry={selectedCountry} onSelectCountry={onSelectCountry} />
        )}

        {/* TODO: Customize the view switch (segmented pill, active state, glass blur) */}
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
    </section>
  )
}
