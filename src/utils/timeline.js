/**
 * Timeline scale, presets and formatting helpers.
 *
 * The slider does not run linearly from 3000 BCE to today: doing so would
 * squeeze the Renaissance and Baroque into a sliver. Instead the rail is a
 * piecewise-linear scale whose knots are significant art-historical years.
 * Each knot gets the same rail width (100 positions), which gives Antiquity
 * ~33% of the rail, the Medieval ~22%, Renaissance and Baroque ~11% each, and
 * Modern ~22% — while still mapping continuously to real calendar years.
 *
 * Positions are integers from 0 to POSITION_MAX; years are integers (negative
 * for BCE). Both conversions are pure and round-trip safe at integer positions.
 */

export const YEAR_MIN = -3000
export const YEAR_MAX = 2026

/** Knot years of the timeline scale, oldest → newest. */
export const TIMELINE_STOPS = [-3000, -1000, 0, 500, 1000, 1400, 1600, 1750, 1900, 2026]

/** Rail positions between two consecutive knots. */
export const POSITION_STEP = 100
export const POSITION_MAX = (TIMELINE_STOPS.length - 1) * POSITION_STEP

const clamp = (value, min, max) => Math.min(Math.max(value, min), max)

/** Convert a slider position (0…POSITION_MAX) to a calendar year. */
export function positionToYear(position) {
  const clamped = clamp(Number(position), 0, POSITION_MAX)
  const scaled = clamped / POSITION_STEP
  const index = Math.min(Math.floor(scaled), TIMELINE_STOPS.length - 2)
  const progress = scaled - index
  const start = TIMELINE_STOPS[index]
  const end = TIMELINE_STOPS[index + 1]
  return Math.round(start + (end - start) * progress)
}

/** Convert a calendar year back to the nearest slider position. */
export function yearToPosition(year) {
  const clamped = clamp(Number(year), YEAR_MIN, YEAR_MAX)
  for (let index = 0; index < TIMELINE_STOPS.length - 1; index += 1) {
    const start = TIMELINE_STOPS[index]
    const end = TIMELINE_STOPS[index + 1]
    if (clamped <= end || index === TIMELINE_STOPS.length - 2) {
      const progress = end === start ? 0 : (clamped - start) / (end - start)
      return Math.round((index + progress) * POSITION_STEP)
    }
  }
  return POSITION_MAX
}

/**
 * Era presets. They partition the whole timeline edge to edge (All time adds
 * the full span), so every preset maps to an exact position range.
 */
export const TIMELINE_PRESETS = [
  { id: 'all', label: 'All time', from: 0, to: POSITION_MAX, span: '3000 BCE – today' },
  { id: 'antiquity', label: 'Antiquity', from: 0, to: 300, span: '3000 BCE – 500 CE' },
  { id: 'medieval', label: 'Medieval', from: 300, to: 500, span: '500 – 1400' },
  { id: 'renaissance', label: 'Renaissance', from: 500, to: 600, span: '1400 – 1600' },
  { id: 'baroque', label: 'Baroque', from: 600, to: 700, span: '1600 – 1750' },
  { id: 'modern', label: 'Modern', from: 700, to: POSITION_MAX, span: '1750 – today' },
]

export function getPresetById(id) {
  return TIMELINE_PRESETS.find((preset) => preset.id === id) ?? null
}

/** Id of the preset matching this exact range, or `null` for a custom span. */
export function getActivePresetId(fromPos, toPos) {
  const match = TIMELINE_PRESETS.find(
    (preset) => preset.from === fromPos && preset.to === toPos,
  )
  return match ? match.id : null
}

/* --------------------------------------------------------------------------
   Formatting
   -------------------------------------------------------------------------- */

/** Compact label for axis ticks: "3000 BCE", "0", "1400", "2026". */
export function formatYearShort(year) {
  return year < 0 ? `${-year} BCE` : String(year)
}

/** Explicit label for sliders and readouts: "3000 BCE", "0", "1400 CE". */
export function formatYearFull(year) {
  if (year < 0) return `${-year} BCE`
  if (year === 0) return '0'
  return `${year} CE`
}

/**
 * Range readout. Positive-only ranges stay light ("1400 – 1600"); ranges that
 * touch BCE or year 0 spell out BCE/CE on both ends ("3000 BCE – 500 CE").
 */
export function formatRange(from, to) {
  if (from === to) return formatYearFull(from)
  const needsEra = from <= 0 || to <= 0
  const format = needsEra ? formatYearFull : formatYearShort
  return `${format(from)} – ${format(to)}`
}

/* --------------------------------------------------------------------------
   Rail ticks
   -------------------------------------------------------------------------- */

/* Every stop gets a notch, but only the well-spaced ones get a text label —
   this keeps them from colliding at narrow widths. */
const LABELLED_TICK_INDEXES = new Set([0, 2, 5, 6, 7, 9])

export const TIMELINE_TICKS = TIMELINE_STOPS.map((year, index) => {
  const labelled = LABELLED_TICK_INDEXES.has(index)
  return {
    year,
    position: index * POSITION_STEP,
    major: labelled,
    label: labelled ? formatYearShort(year) : null,
  }
})
