import { CalendarRange, Frame, Globe2, Sparkles } from 'lucide-react'
import Atlas from './components/Atlas/Atlas.jsx'
import Timeline from './components/Timeline/Timeline.jsx'
import useFilters from './hooks/useFilters.js'
import { formatRange } from './utils/timeline.js'
import './App.css'

/**
 * ChronoCanvas — application shell.
 *
 * Shared filter state (selected country + timeline span) comes from
 * `useFilters`, which also mirrors it to the URL. Atlas writes the country,
 * Timeline writes the years; the upcoming gallery (Phases 4–6) will read both.
 *
 * TODO: Customize the page shell layout in App.css as real panels replace the
 *       gallery preview placeholder below.
 */
export default function App() {
  const {
    selectedCountry,
    selectCountry,
    fromPos,
    toPos,
    from,
    to,
    activePreset,
    setRange,
    selectPreset,
    resetTimeline,
  } = useFilters()

  const rangeLabel = formatRange(from, to)

  return (
    <div className="app">
      {/* TODO: Customize the top bar (brand mark, wordmark, edition chip) */}
      <header className="app-header">
        <div className="app-header__inner">
          <a className="app-brand" href="#top" aria-label="ChronoCanvas — back to top">
            <span className="app-brand__mark" aria-hidden="true">
              <Sparkles size={16} strokeWidth={2} />
            </span>
            <span className="app-brand__text">
              <span className="app-brand__name">ChronoCanvas</span>
              <span className="app-brand__tagline">A night atlas of world art</span>
            </span>
          </a>

          <p className="app-edition">
            <span className="app-edition__dot" aria-hidden="true" />
            Vol. 01 · The living map
          </p>
        </div>
      </header>

      <main className="app-main" id="top">
        {/* Hero instrument: globe / map + region readout */}
        <Atlas selectedCountry={selectedCountry} onSelectCountry={selectCountry} />

        <div className="app-controls">
          {/* Phase 3: timeline slider + era presets */}
          <Timeline
            fromPos={fromPos}
            toPos={toPos}
            from={from}
            to={to}
            activePreset={activePreset}
            onRangeChange={setRange}
            onSelectPreset={selectPreset}
            onReset={resetTimeline}
          />

          {/* TODO: Replace with the artwork gallery in Phases 4–6. The chips
              below already mirror the live filter state it will consume. */}
          <section
            className="preview-card preview-card--gallery"
            aria-labelledby="preview-gallery-title"
          >
            <div className="preview-card__head">
              <span className="preview-card__icon" aria-hidden="true">
                <Frame size={15} strokeWidth={2.2} />
              </span>
              <div>
                <h2 className="preview-card__title" id="preview-gallery-title">
                  Masterpieces, on demand
                </h2>
                <p className="preview-card__meta">
                  Open-access museum works arrive in Phase 4
                </p>
              </div>
            </div>

            <div className="preview-card__filters" aria-label="Active filters">
              <span className="preview-chip">
                <Globe2 size={13} strokeWidth={2.2} aria-hidden="true" />
                {selectedCountry ? selectedCountry.name : 'Worldwide'}
              </span>
              <span className="preview-chip">
                <CalendarRange size={13} strokeWidth={2.2} aria-hidden="true" />
                {rangeLabel}
              </span>
            </div>

            <div className="preview-gallery" aria-hidden="true">
              <span className="preview-gallery__frame preview-gallery__frame--tall" />
              <span className="preview-gallery__frame" />
              <span className="preview-gallery__frame preview-gallery__frame--wide" />
            </div>
          </section>
        </div>
      </main>

      <footer className="app-footer">
        <p>ChronoCanvas · an interactive historical art explorer</p>
        <p className="app-footer__note">
          Works with a mouse, a trackpad, or just your keyboard.
        </p>
      </footer>
    </div>
  )
}
