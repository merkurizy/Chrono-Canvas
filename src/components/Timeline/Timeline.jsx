import { useRef, useState } from 'react'
import { Check, RotateCcw } from 'lucide-react'
import {
  formatRange,
  formatYearFull,
  getPresetById,
  POSITION_MAX,
  TIMELINE_PRESETS,
  TIMELINE_TICKS,
  YEAR_MAX,
  YEAR_MIN,
} from '../../utils/timeline.js'
import './Timeline.css'

const clamp = (value, min, max) => Math.min(Math.max(value, min), max)
const toPercent = (position) => `${(position / POSITION_MAX) * 100}%`

/** Convert a pointer x-coordinate to the nearest rail position. */
function positionFromClientX(rail, clientX, grabOffset = 0) {
  const rect = rail.getBoundingClientRect()
  if (!rect.width) return 0
  const ratio = clamp((clientX - grabOffset - rect.left) / rect.width, 0, 1)
  return Math.round(ratio * POSITION_MAX)
}

/**
 * Timeline — dual-handle range slider with era presets.
 *
 * Fully controlled: positions and years come from `useFilters`; the component
 * only reports intent through `onRangeChange(fromPos, toPos)`,
 * `onSelectPreset(presetId)` and `onReset()`.
 *
 * Props:
 *   fromPos, toPos  — integer rail positions (0…POSITION_MAX)
 *   from, to        — calendar years derived from the positions
 *   activePreset    — matching preset id, or `null` for a custom span
 *   onRangeChange   — (fromPos, toPos) => void
 *   onYearsChange   — (fromYear, toYear) => void (typed exact years)
 *   onSelectPreset  — (presetId) => void
 *   onReset         — () => void (back to All time)
 *
 * Interaction: drag either thumb, click anywhere on the rail to move the
 * nearest thumb there, or focus a thumb and use ←/→ (Shift = bigger steps),
 * PageUp/PageDown, Home/End. Thumbs expose role="slider" + aria-valuetext.
 * The year fields accept exact years (negative or "500 BCE" for BCE); they
 * apply on Enter or the Apply button.
 */
export default function Timeline({
  fromPos,
  toPos,
  from,
  to,
  activePreset,
  onRangeChange,
  onYearsChange,
  onSelectPreset,
  onReset,
}) {
  const railRef = useRef(null)
  /* Active drag: { thumb: 'from' | 'to', grabOffset: px between pointer & thumb centre } */
  const dragRef = useRef(null)
  const [dragging, setDragging] = useState(null)
  const [draft, setDraft] = useState(() => ({
    from: String(from),
    to: String(to),
    fromSource: from,
    toSource: to,
  }))

  /* Mirror slider / preset / URL changes into the typed fields. */
  let fields = draft
  if (fields.fromSource !== from || fields.toSource !== to) {
    fields = {
      from: String(from),
      to: String(to),
      fromSource: from,
      toSource: to,
    }
    setDraft(fields)
  }
  const fromDraft = fields.from
  const toDraft = fields.to

  const activePresetObj = activePreset ? getPresetById(activePreset) : null
  const rangeLabel = formatRange(from, to)
  const eraLabel = activePresetObj ? activePresetObj.label : 'Custom span'
  const isAllTime = activePreset === 'all'

  /* ---------- Typed year gap ---------- */

  const parseDraft = (draft) => {
    const trimmed = String(draft ?? '').trim()
    if (trimmed === '') return null
    // Accept "500 BCE" / "500 BC" as a friendly alternative to -500.
    const bce = /^(\d+)\s*(?:BCE|BC)$/i.exec(trimmed)
    const value = bce ? -Number(bce[1]) : Number(trimmed)
    return Number.isFinite(value) ? value : null
  }

  const commitTypedYears = (event) => {
    event?.preventDefault()
    let nextFrom = parseDraft(fromDraft)
    let nextTo = parseDraft(toDraft)
    if (nextFrom === null) nextFrom = from
    if (nextTo === null) nextTo = to
    nextFrom = clamp(Math.round(nextFrom), YEAR_MIN, YEAR_MAX)
    nextTo = clamp(Math.round(nextTo), YEAR_MIN, YEAR_MAX)
    if (nextFrom > nextTo) [nextFrom, nextTo] = [nextTo, nextFrom]
    setDraft({
      from: String(nextFrom),
      to: String(nextTo),
      fromSource: nextFrom,
      toSource: nextTo,
    })
    onYearsChange?.(nextFrom, nextTo)
  }

  const commitThumb = (thumb, position) => {
    if (thumb === 'from') onRangeChange(Math.min(position, toPos), toPos)
    else onRangeChange(fromPos, Math.max(position, fromPos))
  }

  const focusThumb = (rail, thumb) => {
    rail.querySelector(`[data-thumb="${thumb}"]`)?.focus({ preventScroll: true })
  }

  /* ---------- Pointer (mouse / pen / touch) ---------- */

  const handleRailPointerDown = (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    const rail = railRef.current
    if (!rail) return

    const thumbElement = event.target.closest?.('[data-thumb]')
    let thumb
    let grabOffset = 0

    if (thumbElement) {
      /* Grabbing a thumb directly: keep the grab point under the pointer. */
      thumb = thumbElement.dataset.thumb
      const rect = rail.getBoundingClientRect()
      const thumbPos = thumb === 'from' ? fromPos : toPos
      const thumbCenter = rect.left + (thumbPos / POSITION_MAX) * rect.width
      grabOffset = event.clientX - thumbCenter
      dragRef.current = { thumb, grabOffset }
    } else {
      /* Clicking the track: move the nearest thumb to that point. Thumbs
         already at the click side (or overlapping) resolve deterministically. */
      const position = positionFromClientX(rail, event.clientX)
      if (position <= fromPos) thumb = 'from'
      else if (position >= toPos) thumb = 'to'
      else thumb = position - fromPos <= toPos - position ? 'from' : 'to'
      dragRef.current = { thumb, grabOffset: 0 }
      commitThumb(thumb, position)
      focusThumb(rail, thumb)
    }

    setDragging(thumb)
    event.preventDefault()
    try {
      rail.setPointerCapture(event.pointerId)
    } catch {
      /* pointer capture is best-effort */
    }
  }

  const handleRailPointerMove = (event) => {
    const drag = dragRef.current
    const rail = railRef.current
    if (!drag || !rail) return
    const position = positionFromClientX(rail, event.clientX, drag.grabOffset)
    commitThumb(drag.thumb, position)
  }

  const endDrag = (event) => {
    if (!dragRef.current) return
    dragRef.current = null
    setDragging(null)
    const rail = railRef.current
    if (rail?.hasPointerCapture?.(event.pointerId)) {
      try {
        rail.releasePointerCapture(event.pointerId)
      } catch {
        /* ignore */
      }
    }
  }

  /* ---------- Keyboard on a focused thumb ---------- */

  const handleThumbKeyDown = (event, thumb) => {
    const current = thumb === 'from' ? fromPos : toPos
    const nudge = event.shiftKey ? 25 : 1
    let next

    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowDown':
        next = current - nudge
        break
      case 'ArrowRight':
      case 'ArrowUp':
        next = current + nudge
        break
      case 'PageDown':
        next = current - 50
        break
      case 'PageUp':
        next = current + 50
        break
      case 'Home':
        next = 0
        break
      case 'End':
        next = POSITION_MAX
        break
      default:
        return
    }

    event.preventDefault()
    if (thumb === 'from') onRangeChange(clamp(next, 0, toPos), toPos)
    else onRangeChange(fromPos, clamp(next, fromPos, POSITION_MAX))
  }

  const fillWidth = `${((toPos - fromPos) / POSITION_MAX) * 100}%`

  return (
    <section className="timeline" aria-labelledby="timeline-title">
      <header className="timeline__head">
        <div className="timeline__heading">
          <span className="eyebrow timeline__eyebrow">02 / Chronology</span>
          <h2 className="timeline__title" id="timeline-title">
            Travel through <em>time.</em>
          </h2>
          <p className="timeline__sub">
            Pick an era, drag the handles, or type exact years. The collection follows your
            span.
          </p>
        </div>

        <div className="timeline__readout">
          <span className="timeline__readout-label">Active span</span>
          <span className="timeline__ticket">
            <span className="timeline__range">{rangeLabel}</span>
            <span className="timeline__era">{eraLabel}</span>
          </span>
        </div>
      </header>

      <div className="timeline__presets" role="group" aria-label="Era presets">
        {TIMELINE_PRESETS.map((preset, index) => (
          <button
            key={preset.id}
            type="button"
            className="timeline__preset"
            aria-pressed={activePreset === preset.id}
            title={preset.span}
            onClick={() => onSelectPreset(preset.id)}
          >
            <span className="timeline__preset-idx" aria-hidden="true">
              {String(index + 1).padStart(2, '0')}
            </span>
            {preset.label}
          </button>
        ))}
      </div>

      <div className="timeline__slider">
        <div
          className={`timeline__rail${dragging ? ' timeline__rail--dragging' : ''}`}
          ref={railRef}
          onPointerDown={handleRailPointerDown}
          onPointerMove={handleRailPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onLostPointerCapture={endDrag}
        >
          <div className="timeline__track" aria-hidden="true" />

          {TIMELINE_TICKS.map((tick) => (
            <span
              key={tick.position}
              className={`timeline__tick${tick.major ? ' timeline__tick--major' : ''}`}
              style={{ left: toPercent(tick.position) }}
              aria-hidden="true"
            />
          ))}

          <div
            className="timeline__fill"
            style={{ left: toPercent(fromPos), width: fillWidth }}
            aria-hidden="true"
          />

          <button
            type="button"
            role="slider"
            className="timeline__thumb"
            data-thumb="from"
            style={{ left: toPercent(fromPos) }}
            aria-label="Start year"
            aria-orientation="horizontal"
            aria-valuemin={0}
            aria-valuemax={POSITION_MAX}
            aria-valuenow={fromPos}
            aria-valuetext={formatYearFull(from)}
            aria-describedby="timeline-hint"
            onKeyDown={(event) => handleThumbKeyDown(event, 'from')}
          />
          <button
            type="button"
            role="slider"
            className="timeline__thumb"
            data-thumb="to"
            style={{ left: toPercent(toPos) }}
            aria-label="End year"
            aria-orientation="horizontal"
            aria-valuemin={0}
            aria-valuemax={POSITION_MAX}
            aria-valuenow={toPos}
            aria-valuetext={formatYearFull(to)}
            aria-describedby="timeline-hint"
            onKeyDown={(event) => handleThumbKeyDown(event, 'to')}
          />
        </div>

        <div className="timeline__scale" aria-hidden="true">
          {TIMELINE_TICKS.filter((tick) => tick.label).map((tick) => (
            <span
              key={tick.position}
              className="timeline__scale-label"
              style={{ left: toPercent(tick.position) }}
            >
              {tick.label}
            </span>
          ))}
        </div>
      </div>

      <div className="timeline__tools">
        {/* Exact years: type a date gap (negative years = BCE) */}
        <form className="timeline__years" onSubmit={commitTypedYears} aria-label="Exact years">
          <span className="timeline__years-label">Exact years</span>
          <div className="timeline__year-field">
            <label htmlFor="timeline-from-year">From year</label>
            <input
              id="timeline-from-year"
              className="timeline__year-input"
              type="text"
              inputMode="text"
              autoComplete="off"
              spellCheck={false}
              placeholder="e.g. 1914"
              value={fromDraft}
              aria-describedby="timeline-years-hint"
              onChange={(event) =>
                setDraft((prev) => ({ ...prev, from: event.target.value }))
              }
            />
          </div>
          <span className="timeline__years-sep" aria-hidden="true">
            to
          </span>
          <div className="timeline__year-field">
            <label htmlFor="timeline-to-year">To year</label>
            <input
              id="timeline-to-year"
              className="timeline__year-input"
              type="text"
              inputMode="text"
              autoComplete="off"
              spellCheck={false}
              placeholder="e.g. 1918"
              value={toDraft}
              aria-describedby="timeline-years-hint"
              onChange={(event) =>
                setDraft((prev) => ({ ...prev, to: event.target.value }))
              }
            />
          </div>
          <button type="submit" className="timeline__years-apply">
            <Check size={13} strokeWidth={2.4} aria-hidden="true" />
            Apply
          </button>
          <p className="timeline__years-hint" id="timeline-years-hint">
            Any year from {formatYearFull(YEAR_MIN)} to {YEAR_MAX}, applied on Enter or
            Apply. For BCE, use a minus sign or &ldquo;BCE&rdquo; (e.g. -500 or 500 BCE).
          </p>
        </form>

        <div className="timeline__foot">
          <p className="timeline__hint" id="timeline-hint">
            Drag the handles, click the track, or use &larr; &rarr; on a focused handle
            (Shift for bigger steps).
          </p>
          {!isAllTime && (
            <button type="button" className="timeline__reset" onClick={onReset}>
              <RotateCcw size={13} strokeWidth={2.2} aria-hidden="true" />
              Reset timeline
            </button>
          )}
        </div>
      </div>
    </section>
  )
}
