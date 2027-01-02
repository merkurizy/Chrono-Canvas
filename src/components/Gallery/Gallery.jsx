import { useCallback, useMemo, useState } from 'react'
import {
  ArrowUpDown,
  CalendarRange,
  GalleryVerticalEnd,
  Globe2,
  LayoutGrid,
  LoaderCircle,
  Plus,
  RotateCcw,
  Search,
  SearchX,
  TriangleAlert,
  X,
} from 'lucide-react'
import useArtworks from '../../hooks/useArtworks.js'
import { SOURCE_ORDER, SOURCE_SHORT_LABELS } from '../../services/museums.js'
import { formatRange, YEAR_MAX, YEAR_MIN } from '../../utils/timeline.js'
import ArtworkCard from './ArtworkCard.jsx'
import DetailModal from '../DetailModal/DetailModal.jsx'
import './Gallery.css'

const SKELETON_COUNT = 12
const SKELETONS = Array.from({ length: SKELETON_COUNT }, (_, index) => index)
const numberFormat = new Intl.NumberFormat('en-US')
const VIEW_MODE_KEY = 'chronocanvas:gallery-view'

function readStoredViewMode() {
  try {
    const value = window.localStorage.getItem(VIEW_MODE_KEY)
    return value === 'gallery' || value === 'grid' ? value : 'grid'
  } catch {
    return 'grid'
  }
}

function getComparableYear(artwork, direction) {
  const start = Number.isFinite(artwork.dateStart) ? artwork.dateStart : null
  const end = Number.isFinite(artwork.dateEnd) ? artwork.dateEnd : null
  if (direction === 'oldest') {
    return start ?? end ?? null
  }
  return end ?? start ?? null
}

function sortArtworks(artworks, sort) {
  if (sort === 'mixed' || artworks.length <= 1) return artworks
  const direction = sort === 'oldest' ? 'oldest' : 'newest'
  return [...artworks].sort((a, b) => {
    const ya = getComparableYear(a, direction)
    const yb = getComparableYear(b, direction)
    if (ya === null && yb === null) return 0
    if (ya === null) return 1
    if (yb === null) return -1
    return direction === 'oldest' ? ya - yb : yb - ya
  })
}

function formatCount(value) {
  return numberFormat.format(value)
}

function summarize({ status, shown, total }) {
  if (status === 'loading') return 'Scanning open-access collections…'
  if (status === 'error') return 'Live feed unavailable'
  if (status === 'empty') return 'No works found'
  const count = Math.max(total, shown)
  return `Showing ${formatCount(shown)} of ${formatCount(count)} ${count === 1 ? 'work' : 'works'}`
}

function emptyCopy({ country, isAllTime, rangeLabel, query }) {
  if (query) {
    return {
      title: `No matches for “${query}”`,
      body: 'Try a broader keyword, clear the search, widen the timeline, or enable more sources.',
    }
  }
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
    title: 'The archive is quiet',
    body: 'No open-access works turned up right now. Try again in a moment.',
  }
}

const CARD_ICON = { size: 15, strokeWidth: 2.1, 'aria-hidden': true }

/**
 * Gallery — open-access artworks, posters and graphic design from five
 * museums and archives (Art Institute of Chicago, The Met, Cleveland Museum
 * of Art, Design Reviewed, Wikimedia Commons) for the current region + era
 * filter. Each work opens in a detail modal with a canvas color palette.
 *
 * Props:
 *   country        — `{ id, name } | null` (selected region)
 *   from, to       — inclusive calendar years from the shared filter state
 *   onClearCountry — () => void, used by the empty state
 *   onResetTimeline — () => void, used by the empty state
 */
export default function Gallery({
  country,
  from,
  to,
  query = '',
  sources = SOURCE_ORDER,
  sort = 'mixed',
  onQueryChange,
  onToggleSource,
  onResetSources,
  onSortChange,
  onClearCountry,
  onResetTimeline,
}) {
  const [viewMode, setViewMode] = useState(readStoredViewMode)
  const [selectedKey, setSelectedKey] = useState(null)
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
  } = useArtworks({ country, from, to, query, sources })

  const sortedArtworks = useMemo(() => sortArtworks(artworks, sort), [artworks, sort])
  const trimmedQuery = query.trim()
  const allSourcesActive = sources.length === SOURCE_ORDER.length

  const selectedIndex = selectedKey
    ? sortedArtworks.findIndex((artwork) => artwork.key === selectedKey)
    : -1
  const selectedArtwork = selectedIndex >= 0 ? sortedArtworks[selectedIndex] : null

  /* Close the modal if the open work disappears from the current results.
     Adjusting during render (instead of in an effect) keeps a stale key from
     showing an empty modal for a frame when filters or pages change. */
  const [selectionGuard, setSelectionGuard] = useState({
    selectedKey: null,
    artworks: null,
  })
  if (
    selectedKey &&
    (selectionGuard.selectedKey !== selectedKey || selectionGuard.artworks !== artworks)
  ) {
    setSelectionGuard({ selectedKey, artworks })
    if (!artworks.some((artwork) => artwork.key === selectedKey)) {
      setSelectedKey(null)
    }
  }

  const chooseViewMode = (mode) => {
    setViewMode(mode)
    try {
      window.localStorage.setItem(VIEW_MODE_KEY, mode)
    } catch {
      /* ignore storage errors */
    }
  }

  const handleOpen = useCallback((artwork) => setSelectedKey(artwork.key), [])
  const handleClose = useCallback(() => setSelectedKey(null), [])

  const rangeLabel = formatRange(from, to)
  const isAllTime = from <= YEAR_MIN && to >= YEAR_MAX
  const hasCountry = Boolean(country)
  const summary = summarize({ status, shown: artworks.length, total })
  const empty = emptyCopy({ country, isAllTime, rangeLabel, query: trimmedQuery })

  return (
    <section className="gallery" aria-labelledby="gallery-title" aria-busy={status === 'loading'}>
      <header className="gallery__head">
        <div className="gallery__heading">
          <span className="eyebrow">03 / The Collection</span>
          <h2 className="gallery__title" id="gallery-title">
            The collection, <em>in focus.</em>
          </h2>
          <p className="gallery__sub">
            Paintings, posters and graphic design from five open-access collections,
            sorted by the place and era you choose.
          </p>
        </div>

        <p className="gallery__summary" aria-live="polite">
          {summary}
        </p>
      </header>

      <div className="gallery__toolbar">
        <div className="gallery__search">
          <Search className="gallery__search-icon" size={15} strokeWidth={2.1} aria-hidden="true" />
          <input
            type="search"
            name="search"
            autoComplete="off"
            className="gallery__search-input"
            value={query}
            onChange={(event) => onQueryChange?.(event.target.value)}
            placeholder="Search titles, artists, styles, words…"
            aria-label="Search artworks by keyword"
          />
          {query && (
            <button
              type="button"
              className="gallery__search-clear"
              onClick={() => onQueryChange?.('')}
              aria-label="Clear search"
            >
              <X size={14} strokeWidth={2.2} aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="gallery__controls">
          <label className="gallery__sort">
            <ArrowUpDown size={14} strokeWidth={2.1} aria-hidden="true" />
            <span className="visually-hidden">Sort artworks</span>
            <select
              className="gallery__sort-select"
              value={sort}
              onChange={(event) => onSortChange?.(event.target.value)}
              aria-label="Sort artworks"
            >
              <option value="mixed">Default order</option>
              <option value="oldest">Oldest → Newest</option>
              <option value="newest">Newest → Oldest</option>
            </select>
          </label>

          <div className="gallery__view-switch" role="group" aria-label="Layout mode">
            <button
              type="button"
              className="gallery__view-btn"
              aria-pressed={viewMode === 'grid'}
              onClick={() => chooseViewMode('grid')}
              title="Grid view"
            >
              <LayoutGrid size={14} strokeWidth={2.1} aria-hidden="true" />
              <span>Grid</span>
            </button>
            <button
              type="button"
              className="gallery__view-btn"
              aria-pressed={viewMode === 'gallery'}
              onClick={() => chooseViewMode('gallery')}
              title="Gallery view"
            >
              <GalleryVerticalEnd size={14} strokeWidth={2.1} aria-hidden="true" />
              <span>Gallery</span>
            </button>
          </div>
        </div>
      </div>

      <div className="gallery__filters" aria-label="Active filters">
        <span className="gallery__chip">
          <Globe2 {...CARD_ICON} />
          <span className="gallery__chip-key">Place</span>
          {country ? country.name : 'Worldwide'}
        </span>
        <span className="gallery__chip">
          <CalendarRange {...CARD_ICON} />
          <span className="gallery__chip-key">Years</span>
          {rangeLabel}
        </span>

        <span className="gallery__filters-divider" aria-hidden="true" />

        <div className="gallery__source-filters" role="group" aria-label="Filter by source">
          <button
            type="button"
            className="gallery__source-pill"
            aria-pressed={allSourcesActive}
            onClick={() => onResetSources?.()}
          >
            All sources
          </button>
          {SOURCE_ORDER.map((sourceId) => {
            const active = !allSourcesActive && sources.includes(sourceId)
            return (
              <button
                key={sourceId}
                type="button"
                className="gallery__source-pill"
                aria-pressed={active}
                onClick={() => onToggleSource?.(sourceId)}
              >
                <span
                  className={`artwork-card__source-dot artwork-card__source-dot--${sourceId}`}
                  aria-hidden="true"
                />
                {SOURCE_SHORT_LABELS[sourceId]}
              </button>
            )
          })}
        </div>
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
            Scanning open-access collections…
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
          <h3 className="gallery__state-title">A page failed to print</h3>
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
          {(hasCountry || !isAllTime || trimmedQuery || !allSourcesActive) && (
            <div className="gallery__state-actions">
              {trimmedQuery && (
                <button
                  type="button"
                  className="gallery__action gallery__action--primary"
                  onClick={() => onQueryChange?.('')}
                >
                  <X size={14} strokeWidth={2.2} aria-hidden="true" />
                  Clear search
                </button>
              )}
              {!allSourcesActive && (
                <button
                  type="button"
                  className="gallery__action"
                  onClick={() => onResetSources?.()}
                >
                  <RotateCcw size={14} strokeWidth={2.2} aria-hidden="true" />
                  All sources
                </button>
              )}
              {!isAllTime && (
                <button
                  type="button"
                  className={`gallery__action${!trimmedQuery ? ' gallery__action--primary' : ''}`}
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
        <ul className={`gallery__grid${viewMode === 'gallery' ? ' gallery__grid--gallery' : ''}`}>
          {sortedArtworks.map((artwork, index) => (
            <li key={artwork.key} className="gallery__item">
              <ArtworkCard
                artwork={artwork}
                index={index}
                viewMode={viewMode}
                onOpen={handleOpen}
              />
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

      {selectedArtwork && (
        <DetailModal
          artwork={selectedArtwork}
          index={selectedIndex}
          total={sortedArtworks.length}
          onClose={handleClose}
          onPrevious={
            selectedIndex > 0
              ? () => setSelectedKey(sortedArtworks[selectedIndex - 1].key)
              : undefined
          }
          onNext={
            selectedIndex < sortedArtworks.length - 1
              ? () => setSelectedKey(sortedArtworks[selectedIndex + 1].key)
              : undefined
          }
        />
      )}
    </section>
  )
}
