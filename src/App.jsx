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
    activePreset,
    setRange,
    setYears,
    selectPreset,
    resetTimeline,
  } = useFilters()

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
