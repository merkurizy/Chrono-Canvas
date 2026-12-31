import { memo, useCallback, useRef, useState } from 'react'
import {
  countries,
  countriesById,
  graticulePath,
  MAP_HEIGHT,
  MAP_WIDTH,
  spherePath,
} from '../../data/worldMap.js'
import './Map.css'

/* Horizontal distance (px) to keep between the tooltip anchor and the canvas edges. */
const TOOLTIP_EDGE_PADDING = 100
/* Minimum distance (px) from the top of the canvas for the tooltip anchor. */
const TOOLTIP_TOP_PADDING = 44

/**
 * A single country path.
 *
 * Memoized so that tooltip movement (which updates Map state on every pointer
 * move) does not re-render all ~170 country paths — only the ones whose
 * selected/hovered state actually changed.
 *
 * All interaction is handled by delegated listeners on the parent <svg>, using
 * each path's `data-country-id` attribute as the identifier.
 *
 * TODO: Customize the country markup here if your styling needs extra
 *       elements/hooks (e.g. per-country gradient defs or labels).
 */
const CountryPath = memo(function CountryPath({ country, isSelected, isHovered }) {
  const className = [
    'country',
    isHovered ? 'country-hover' : '',
    isSelected ? 'country-active' : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <path
      className={className}
      d={country.path}
      data-country-id={country.id}
      role="button"
      tabIndex={0}
      aria-label={country.name}
      aria-pressed={isSelected}
    />
  )
})

/**
 * Interactive vector world map.
 *
 * Props:
 *   selectedCountry  — `{ id, name }` of the active country, or `null`.
 *   onSelectCountry  — called with `{ id, name }` when a country is picked, or
 *                      with `null` when the selection is cleared (re-clicking
 *                      the active country, clicking the ocean, "Clear" button,
 *                      or pressing Escape).
 */
export default function Map({ selectedCountry, onSelectCountry }) {
  const canvasRef = useRef(null)
  const lastPointerTypeRef = useRef('mouse')

  /* Hovered country + tooltip anchor, in canvas-relative pixels: { id, name, x, y } | null */
  const [hover, setHover] = useState(null)

  const selected = selectedCountry ? (countriesById.get(selectedCountry.id) ?? null) : null
  const hoveredId = hover?.id ?? null

  /** Convert pointer coordinates to canvas-relative coordinates, clamped so the tooltip stays inside. */
  const getClampedPosition = useCallback((clientX, clientY) => {
    const rect = canvasRef.current?.getBoundingClientRect()
    if (!rect) return { x: 0, y: 0 }
    const rawX = clientX - rect.left
    const rawY = clientY - rect.top
    const minX = Math.min(TOOLTIP_EDGE_PADDING, rect.width / 2)
    const maxX = Math.max(rect.width - TOOLTIP_EDGE_PADDING, rect.width / 2)
    return {
      x: Math.min(Math.max(rawX, minX), maxX),
      y: Math.max(rawY, TOOLTIP_TOP_PADDING),
    }
  }, [])

  const toggleCountry = useCallback(
    (countryId) => {
      const country = countriesById.get(countryId)
      if (!country) return
      if (selectedCountry?.id === country.id) {
        onSelectCountry(null)
      } else {
        onSelectCountry({ id: country.id, name: country.name })
      }
    },
    [onSelectCountry, selectedCountry],
  )

  /* ---------- Pointer (mouse / pen) handlers — delegated on the <svg> ---------- */

  const handlePointerDown = (event) => {
    lastPointerTypeRef.current = event.pointerType || 'mouse'
  }

  const handlePointerOver = (event) => {
    if (event.pointerType === 'touch') return
    const countryId = event.target?.dataset?.countryId
    if (!countryId) return
    const country = countriesById.get(countryId)
    if (!country) return
    const { x, y } = getClampedPosition(event.clientX, event.clientY)
    setHover({ id: country.id, name: country.name, x, y })
  }

  const handlePointerMove = (event) => {
    if (event.pointerType === 'touch') return
    if (!hover) return
    const { x, y } = getClampedPosition(event.clientX, event.clientY)
    setHover((prev) => (prev ? { ...prev, x, y } : prev))
  }

  const handlePointerOut = (event) => {
    if (event.pointerType === 'touch') return
    /* Moving straight from one country onto another: keep hovering (the next
       pointerover replaces the hover state with the new country). */
    if (event.relatedTarget?.dataset?.countryId) return
    setHover(null)
  }

  /* ---------- Click / keyboard handlers ---------- */

  const handleClick = (event) => {
    const countryId = event.target?.dataset?.countryId
    if (countryId) {
      toggleCountry(countryId)
      return
    }
    /* Clicking the ocean / backdrop clears the selection. */
    if (selectedCountry) onSelectCountry(null)
  }

  const handleKeyDown = (event) => {
    if (event.key === 'Escape') {
      if (selectedCountry) onSelectCountry(null)
      return
    }
    if (event.key !== 'Enter' && event.key !== ' ') return
    const countryId = event.target?.dataset?.countryId
    if (!countryId) return
    event.preventDefault() // stop Space from scrolling the page
    toggleCountry(countryId)
  }

  /* ---------- Focus handlers (React's onFocus/onBlur bubble, so they can be delegated too) ---------- */

  const handleFocus = (event) => {
    /* Touch taps can focus a path; don't pop up a hover tooltip for them. */
    if (lastPointerTypeRef.current === 'touch') return
    const countryId = event.target?.dataset?.countryId
    if (!countryId) return
    const country = countriesById.get(countryId)
    const canvasRect = canvasRef.current?.getBoundingClientRect()
    const targetRect = event.target.getBoundingClientRect?.()
    if (!country || !canvasRect || !targetRect) return
    const { x, y } = getClampedPosition(
      targetRect.left + targetRect.width / 2,
      targetRect.top + targetRect.height / 2,
    )
    setHover({ id: country.id, name: country.name, x, y })
  }

  const handleBlur = (event) => {
    if (event.target?.dataset?.countryId) setHover(null)
  }

  return (
    <div className="map" onKeyDown={handleKeyDown}>
      {/* TODO: Customize map header copy / layout */}
      <header className="map__header">
        <h2 className="map__title">Region</h2>
        <p className="map__subtitle">
          Click a country to select it. Click it again, click the ocean, or press Escape to clear.
        </p>
      </header>

      {/* TODO: Customize map canvas container (background, border, radius, height) */}
      <div className="map__canvas" ref={canvasRef}>
        <svg
          className="map__svg"
          viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`}
          role="group"
          aria-label="World map — select a country to explore its art"
          onPointerDown={handlePointerDown}
          onPointerOver={handlePointerOver}
          onPointerMove={handlePointerMove}
          onPointerOut={handlePointerOut}
          onPointerLeave={() => setHover(null)}
          onClick={handleClick}
          onFocus={handleFocus}
          onBlur={handleBlur}
        >
          {/* Ocean backdrop: doubles as the "clear selection" click target. */}
          <path className="map__sphere" d={spherePath} aria-hidden="true" />

          {/* Decorative graticule (non-interactive). */}
          <path className="map__graticule" d={graticulePath} aria-hidden="true" />

          <g className="map__countries">
            {countries.map((country) => (
              <CountryPath
                key={country.id}
                country={country}
                isSelected={selected?.id === country.id}
                isHovered={hoveredId === country.id}
              />
            ))}
          </g>

          {/* Outline drawn on top of every country so the active border is never
              covered by a neighbouring path. Purely decorative. */}
          {selected && (
            <path className="map__active-outline" d={selected.path} aria-hidden="true" />
          )}
        </svg>

        {/* TODO: Customize tooltip container (colors, padding, radius, offset, transition) */}
        {hover && (
          <div
            className="map__tooltip"
            role="tooltip"
            style={{ left: `${hover.x}px`, top: `${hover.y}px` }}
          >
            <span className="map__tooltip-name">{hover.name}</span>
            <span className="map__tooltip-hint">
              {selectedCountry?.id === hover.id ? 'Click to deselect' : 'Click to select'}
            </span>
          </div>
        )}
      </div>

      {/* TODO: Customize status bar / selection summary */}
      <div className="map__status" aria-live="polite">
        {selectedCountry ? (
          <>
            <p className="map__status-text">
              <span className="map__status-label">Selected region:</span>{' '}
              <strong className="map__status-value">{selectedCountry.name}</strong>
            </p>
            <button
              type="button"
              className="map__clear"
              onClick={() => onSelectCountry(null)}
            >
              Clear selection
            </button>
          </>
        ) : (
          <p className="map__status-text map__status-text--hint">
            No region selected — showing the whole world.
          </p>
        )}
      </div>
    </div>
  )
}
