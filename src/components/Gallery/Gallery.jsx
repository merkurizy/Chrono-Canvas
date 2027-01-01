import {
  CalendarRange,
  Frame,
  Globe2,
  LoaderCircle,
  Plus,
  RotateCcw,
  SearchX,
  TriangleAlert,
} from 'lucide-react'
import useArtworks from '../../hooks/useArtworks.js'
import { formatRange, YEAR_MAX, YEAR_MIN } from '../../utils/timeline.js'
import ArtworkCard from './ArtworkCard.jsx'
import './Gallery.css'

const SKELETON_COUNT = 10
const SKELETONS = Array.from({ length: SKELETON_COUNT }, (_, index) => index)
const numberFormat = new Intl.NumberFormat('en-US')

function formatCount(value) {
  return numberFormat.format(value)
}

function summarize({ status, shown, total }) {
  if (status === 'loading') return 'Searching open-access collections…'
  if (status === 'error') return 'Live search unavailable'
  if (status === 'empty') return 'No works found'
  const count = Math.max(total, shown)
  return `Showing ${formatCount(shown)} of ${formatCount(count)} ${count === 1 ? 'work' : 'works'}`
}

function emptyCopy({ country, isAllTime, rangeLabel }) {
  if (country && !isAllTime) {
    return {
      title: `Nothing from ${country.name} in this era`,
      body: `No open-access works from ${country.name} dated ${rangeLabel} turned up. Try a wider span — or wander somewhere else on the map.`,
    }
  }
  if (country) {
    return {
      title: `Nothing from ${country.name} yet`,
      body: `No open-access works tagged to ${country.name} turned up right now. Try clearing the region to browse the whole world.`,
    }
  }
  if (!isAllTime) {
    return {
      title: `Nothing from ${rangeLabel}`,
      body: 'No open-access works dated to this span turned up. Try widening the timeline or picking another era.',
    }
  }
  return {
    title: 'The galleries are quiet',
    body: 'No open-access works turned up right now. Try again in a moment.',
  }
}

const CARD_ICON = { size: 15, strokeWidth: 2.2, 'aria-hidden': true }

/**
 * Gallery — open-access artworks, posters and graphic design from five
 * museums and archives (Art Institute of Chicago, The Met, Cleveland Museum
 * of Art, Design Reviewed, Wikimedia Commons) for the current region + era
 * filter.
 *
 * Props:
 *   country        — `{ id, name } | null` (selected region)
 *   from, to       — inclusive calendar years from the shared filter state
 *   onClearCountry — () => void, used by the empty state
 *   onResetTimeline — () => void, used by the empty state
 */
export default function Gallery({ country, from, to, onClearCountry, onResetTimeline }) {
  const {
    status,
    artworks,
    total,
    hasMore,
    warning,
    error,
    isLoadingMore,
    loadMoreError,
    loadMore,
    retry,
  } = useArtworks({ country, from, to })

  const rangeLabel = formatRange(from, to)
  const isAllTime = from <= YEAR_MIN && to >= YEAR_MAX
  const hasCountry = Boolean(country)
  const summary = summarize({ status, shown: artworks.length, total })
  const empty = emptyCopy({ country, isAllTime, rangeLabel })

  return (
    <section className="gallery" aria-labelledby="gallery-title" aria-busy={status === 'loading'}>
      <header className="gallery__head">
        <div className="gallery__heading">
          <span className="gallery__icon" aria-hidden="true">
            <Frame size={15} strokeWidth={2.2} />
          </span>
          <div>
            <h2 className="gallery__title" id="gallery-title">
              The collection, in focus
            </h2>
            <p className="gallery__sub">
              Paintings, posters and graphic design from the Art Institute of Chicago,
              The Met, Cleveland Museum of Art, Design Reviewed and Wikimedia Commons.
            </p>
          </div>
        </div>

        <p className="gallery__summary" aria-live="polite">
          {summary}
        </p>
      </header>

      <div className="gallery__filters" aria-label="Active filters">
        <span className="gallery__chip">
          <Globe2 {...CARD_ICON} />
          {country ? country.name : 'Worldwide'}
        </span>
        <span className="gallery__chip">
          <CalendarRange {...CARD_ICON} />
          {rangeLabel}
        </span>
      </div>

      {warning && (
        <p className="gallery__notice" role="status">
          <TriangleAlert size={15} strokeWidth={2.1} aria-hidden="true" />
          <span>{warning}</span>
        </p>
      )}

      {status === 'loading' && (
        <>
          <p className="visually-hidden" role="status">
            Searching open-access collections…
          </p>
          <ul className="gallery__grid" aria-hidden="true">
            {SKELETONS.map((index) => (
              <li key={index} className="gallery__item">
                <div className="artwork-card artwork-card--skeleton">
                  <span className="artwork-card__media artwork-card__skeleton-media" />
                  <span className="artwork-card__skeleton-lines">
                    <span className="artwork-card__skeleton-line artwork-card__skeleton-line--title" />
                    <span className="artwork-card__skeleton-line artwork-card__skeleton-line--medium" />
                    <span className="artwork-card__skeleton-line artwork-card__skeleton-line--short" />
                    <span className="artwork-card__skeleton-line artwork-card__skeleton-line--tiny" />
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      {status === 'error' && (
        <div className="gallery__state" role="alert">
          <span className="gallery__state-icon gallery__state-icon--error" aria-hidden="true">
            <TriangleAlert size={24} strokeWidth={1.8} />
          </span>
          <h3 className="gallery__state-title">The museum shelves are out of reach</h3>
          <p className="gallery__state-text">
            {error} Check your connection and try again.
          </p>
          <div className="gallery__state-actions">
            <button type="button" className="gallery__action gallery__action--primary" onClick={retry}>
              <RotateCcw size={14} strokeWidth={2.2} aria-hidden="true" />
              Try again
            </button>
          </div>
        </div>
      )}

      {status === 'empty' && (
        <div className="gallery__state" role="status">
          <span className="gallery__state-icon" aria-hidden="true">
            <SearchX size={24} strokeWidth={1.8} />
          </span>
          <h3 className="gallery__state-title">{empty.title}</h3>
          <p className="gallery__state-text">{empty.body}</p>
          {(hasCountry || !isAllTime) && (
            <div className="gallery__state-actions">
              {!isAllTime && (
                <button
                  type="button"
                  className="gallery__action gallery__action--primary"
                  onClick={onResetTimeline}
                >
                  <RotateCcw size={14} strokeWidth={2.2} aria-hidden="true" />
                  Show all eras
                </button>
              )}
              {hasCountry && (
                <button type="button" className="gallery__action" onClick={onClearCountry}>
                  <Globe2 size={14} strokeWidth={2.2} aria-hidden="true" />
                  Explore the whole world
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {status === 'success' && (
        <ul className="gallery__grid">
          {artworks.map((artwork) => (
            <li key={artwork.key} className="gallery__item">
              <ArtworkCard artwork={artwork} />
            </li>
          ))}
        </ul>
      )}

      {status === 'success' && hasMore && (
        <div className="gallery__more">
          {loadMoreError && (
            <p className="gallery__more-error" role="alert">
              {loadMoreError}
            </p>
          )}
          <button
            type="button"
            className="gallery__action gallery__action--primary gallery__more-btn"
            onClick={loadMore}
            disabled={isLoadingMore}
          >
            {isLoadingMore ? (
              <LoaderCircle
                className="gallery__spinner"
                size={15}
                strokeWidth={2.2}
                aria-hidden="true"
              />
            ) : (
              <Plus size={15} strokeWidth={2.2} aria-hidden="true" />
            )}
            {isLoadingMore ? 'Loading more works…' : 'Load more works'}
          </button>
        </div>
      )}
    </section>
  )
}
