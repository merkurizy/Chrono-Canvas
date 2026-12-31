import { useState } from 'react'
import { Clock3, Frame, Sparkles } from 'lucide-react'
import Atlas from './components/Atlas/Atlas.jsx'
import './App.css'

/* Decorative era ticks for the (still unbuilt) timeline preview. */
const ERA_TICKS = ['Antiquity', 'Medieval', 'Renaissance', 'Baroque', 'Modern']

/**
 * ChronoCanvas — application shell.
 *
 * Shared filter state lives here as plain component state so the upcoming
 * timeline (Phase 3) and gallery (Phases 4–6) can read/write it too.
 * `selectedCountry` is `{ id, name } | null`.
 *
 * TODO: Customize the page shell layout in App.css as real panels replace the
 *       preview placeholders below.
 */
export default function App() {
  const [selectedCountry, setSelectedCountry] = useState(null)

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
        <Atlas selectedCountry={selectedCountry} onSelectCountry={setSelectedCountry} />

        {/* Preview rail: honest placeholders for the upcoming phases */}
        <div className="app-preview" aria-label="Coming in later phases">
          {/* TODO: Replace with the timeline component in Phase 3 */}
          <section className="preview-card preview-card--timeline" aria-labelledby="preview-timeline-title">
            <div className="preview-card__head">
              <span className="preview-card__icon" aria-hidden="true">
                <Clock3 size={15} strokeWidth={2.2} />
              </span>
              <div>
                <h2 className="preview-card__title" id="preview-timeline-title">
                  Travel through time
                </h2>
                <p className="preview-card__meta">Timeline controls land in Phase 3</p>
              </div>
            </div>

            <div className="preview-timeline" aria-hidden="true">
              <div className="preview-timeline__track">
                <span className="preview-timeline__fill" />
                <span className="preview-timeline__thumb" />
              </div>
              <div className="preview-timeline__eras">
                {ERA_TICKS.map((era) => (
                  <span key={era}>{era}</span>
                ))}
              </div>
            </div>
          </section>

          {/* TODO: Replace with the artwork gallery in Phases 4–6 */}
          <section className="preview-card preview-card--gallery" aria-labelledby="preview-gallery-title">
            <div className="preview-card__head">
              <span className="preview-card__icon" aria-hidden="true">
                <Frame size={15} strokeWidth={2.2} />
              </span>
              <div>
                <h2 className="preview-card__title" id="preview-gallery-title">
                  Masterpieces, on demand
                </h2>
                <p className="preview-card__meta">Open-access museum works arrive in Phase 4</p>
              </div>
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
        <p className="app-footer__note">Works with a mouse, a trackpad, or just your keyboard.</p>
      </footer>
    </div>
  )
}
