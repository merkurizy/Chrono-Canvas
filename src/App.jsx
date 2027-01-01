import { Sparkles } from 'lucide-react'
import Atlas from './components/Atlas/Atlas.jsx'
import Gallery from './components/Gallery/Gallery.jsx'
import Timeline from './components/Timeline/Timeline.jsx'
import useFilters from './hooks/useFilters.js'
import './App.css'

/**
 * ChronoCanvas — application shell.
 *
 * Shared filter state (selected country + timeline span) comes from
 * `useFilters`, which also mirrors it to the URL. Atlas writes the country,
 * Timeline writes the years, and the Gallery reads both to fetch open-access
 * artworks, posters and graphic design from five museums and archives.
 *
 * TODO: Customize the page shell layout in App.css (header, main column,
 *       footer) and spacing between the Atlas, Timeline and Gallery panels.
 */
export default function App() {
  const {
    selectedCountry,
    selectCountry,
    fromPos,
    toPos,
    from,
    to,
    query,
    setQuery,
    sources,
    toggleSource,
    resetSources,
    sort,
    setSort,
    activePreset,
    setRange,
    setYears,
    selectPreset,
    resetTimeline,
  } = useFilters()

  return (
    <div className="app">
      <a className="skip-link" href="#gallery-title">
        Skip to collection
      </a>

      <header className="app-header">
        <div className="app-header__inner">
          <a className="app-brand" href="#top" aria-label="ChronoCanvas — back to top">
            <span className="app-brand__mark" aria-hidden="true">
              <Sparkles size={15} strokeWidth={2.1} />
            </span>
            <span className="app-brand__text">
              <span className="app-brand__name" translate="no">ChronoCanvas</span>
              <span className="app-brand__tagline">Historical world art atlas</span>
            </span>
          </a>

          <nav className="app-nav" aria-label="Page sections">
            <a className="app-nav__link" href="#top">Atlas</a>
            <a className="app-nav__link" href="#timeline-title">Timeline</a>
            <a className="app-nav__link" href="#gallery-title">Collection</a>
          </nav>
        </div>
      </header>

      <main className="app-main" id="top">
        {/* Hero instrument: globe / map + region readout */}
        <Atlas selectedCountry={selectedCountry} onSelectCountry={selectCountry} />

        {/* Era presets + dual-handle timeline slider */}
        <Timeline
          fromPos={fromPos}
          toPos={toPos}
          from={from}
          to={to}
          activePreset={activePreset}
          onRangeChange={setRange}
          onYearsChange={setYears}
          onSelectPreset={selectPreset}
          onReset={resetTimeline}
        />

        {/* Open-access artworks for the live region + era filter */}
        <Gallery
          country={selectedCountry}
          from={from}
          to={to}
          query={query}
          sources={sources}
          sort={sort}
          onQueryChange={setQuery}
          onToggleSource={toggleSource}
          onResetSources={resetSources}
          onSortChange={setSort}
          onClearCountry={() => selectCountry(null)}
          onResetTimeline={resetTimeline}
        />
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
