import { useState } from 'react'
import Map from './components/Map/Map.jsx'
import './App.css'

/**
 * ChronoCanvas — application shell.
 *
 * Shared filter state currently lives here as plain component state so the
 * upcoming timeline (Phase 3) and gallery (Phases 4–6) can read/write it too.
 * `selectedCountry` is `{ id, name } | null`.
 *
 * TODO: Customize the overall page shell layout in App.css as panels are added.
 */
export default function App() {
  const [selectedCountry, setSelectedCountry] = useState(null)

  return (
    <div className="app">
      <header className="app-header">
        <div className="app-header__inner">
          <h1 className="app-title">ChronoCanvas</h1>
          <p className="app-tagline">Interactive historical art explorer</p>
        </div>
      </header>

      <main className="app-main">
        <section className="app-panel app-panel--map" aria-label="Select a region">
          <Map selectedCountry={selectedCountry} onSelectCountry={setSelectedCountry} />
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
