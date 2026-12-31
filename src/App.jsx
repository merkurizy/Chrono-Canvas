import './App.css'

/**
 * ChronoCanvas — application shell.
 *
 * Phase 1: only the layout skeleton exists. The map (Phase 2), timeline
 * (Phase 3) and gallery + modal (Phases 4–6) are mounted into the
 * corresponding <section> placeholders below as each phase lands.
 */
export default function App() {
  return (
    <div className="app">
      <header className="app-header">
        <div className="app-header__inner">
          <h1 className="app-title">ChronoCanvas</h1>
          <p className="app-tagline">Interactive historical art explorer</p>
        </div>
      </header>

      <main className="app-main">
        <section className="app-panel app-panel--map" aria-label="World map">
          <p className="app-placeholder">World map will be mounted here (Phase 2).</p>
        </section>

        <section className="app-panel app-panel--timeline" aria-label="Timeline">
          <p className="app-placeholder">Timeline controls will be mounted here (Phase 3).</p>
        </section>

        <section className="app-panel app-panel--gallery" aria-label="Artworks">
          <p className="app-placeholder">Artwork gallery will be mounted here (Phases 4–6).</p>
        </section>
      </main>
    </div>
  )
}
