import { useEffect, useRef, useState } from 'react'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import Atlas from './components/Atlas/Atlas.jsx'
import Gallery from './components/Gallery/Gallery.jsx'
import ScrollProgress from './components/Motion/ScrollProgress.jsx'
import Timeline from './components/Timeline/Timeline.jsx'
import useFilters from './hooks/useFilters.js'
import useSmoothScroll from './hooks/useSmoothScroll.js'
import './App.css'

gsap.registerPlugin(ScrollTrigger)

/**
 * ChronoCanvas — Gallery Monochrome shell.
 *
 * Shared filter state (country, era span, keyword search, sources, sort)
 * lives in `useFilters` and syncs to the URL. Atlas sets the country,
 * Timeline sets the years, and Gallery fetches open-access works across
 * five museum and archive APIs.
 */
export default function App() {
  useSmoothScroll()

  const appRef = useRef(null)
  const [activeSection, setActiveSection] = useState('atlas')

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

  useEffect(() => {
    const root = appRef.current
    if (!root) return undefined

    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (reduced) return undefined

    const ctx = gsap.context(() => {
      /* Opening entrance choreography */
      const tl = gsap.timeline({ defaults: { ease: 'power3.out', clearProps: 'transform,opacity' } })
      tl.from('.app-header', { y: -16, opacity: 0, duration: 0.55 })
        .from('.atlas__title', { y: 28, opacity: 0, duration: 0.72 }, '-=0.3')
        .from('.atlas__lede', { y: 18, opacity: 0, duration: 0.6 }, '-=0.45')
        .from('.atlas__stage', { y: 26, opacity: 0, scale: 0.985, duration: 0.75 }, '-=0.4')
        .from('.atlas__rail', { y: 26, opacity: 0, duration: 0.65 }, '-=0.58')

      /* Subtle scroll-linked parallax inside the Atlas viewer */
      const viewer = root.querySelector('.atlas__viewer')
      if (viewer) {
        gsap.to(viewer, {
          yPercent: 6,
          ease: 'none',
          scrollTrigger: {
            trigger: '.atlas__stage',
            start: 'top top',
            end: 'bottom top',
            scrub: 0.4,
          },
        })
      }

      /* Scroll-triggered reveals for Timeline & Gallery spreads */
      gsap.utils.toArray('.timeline, .gallery').forEach((section) => {
        gsap.from(section, {
          y: 34,
          opacity: 0,
          duration: 0.75,
          ease: 'power3.out',
          clearProps: 'transform,opacity',
          scrollTrigger: {
            trigger: section,
            start: 'top 86%',
            once: true,
          },
        })
      })

      /* Active navigation indicator synced with scroll position */
      const sections = [
        { id: 'atlas', el: root.querySelector('#top') },
        { id: 'timeline', el: root.querySelector('#timeline-title') },
        { id: 'collection', el: root.querySelector('#gallery-title') },
      ]
      sections.forEach(({ id, el }) => {
        if (!el) return
        ScrollTrigger.create({
          trigger: el,
          start: 'top 42%',
          end: 'bottom 42%',
          onEnter: () => setActiveSection(id),
          onEnterBack: () => setActiveSection(id),
        })
      })
    }, root)

    return () => ctx.revert()
  }, [])

  return (
    <div className="app" ref={appRef}>
      <ScrollProgress />

      <a className="skip-link" href="#gallery-title">
        Skip to collection
      </a>

      <header className="app-header">
        <div className="app-header__inner">
          <a className="app-brand" href="#top" aria-label="ChronoCanvas — back to top">
            <span className="app-brand__dot" aria-hidden="true" />
            <span className="app-brand__name" translate="no">
              ChronoCanvas
            </span>
          </a>

          <nav className="app-nav" aria-label="Page sections">
            <a
              className={`app-nav__link${activeSection === 'atlas' ? ' app-nav__link--active' : ''}`}
              href="#top"
            >
              Atlas
            </a>
            <a
              className={`app-nav__link${activeSection === 'timeline' ? ' app-nav__link--active' : ''}`}
              href="#timeline-title"
            >
              Timeline
            </a>
            <a
              className={`app-nav__link${activeSection === 'collection' ? ' app-nav__link--active' : ''}`}
              href="#gallery-title"
            >
              Collection
            </a>
          </nav>
        </div>
      </header>

      <main className="app-main" id="top">
        <Atlas selectedCountry={selectedCountry} onSelectCountry={selectCountry} />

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
        <div className="app-footer__inner">
          <p className="app-footer__brand" translate="no">
            ChronoCanvas
          </p>
          <p className="app-footer__meta">
            Open-access works from the Art Institute of Chicago, The Met, Cleveland Museum
            of Art, Design Reviewed, and Wikimedia Commons.
          </p>
        </div>
      </footer>
    </div>
  )
}
