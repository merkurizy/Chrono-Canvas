import { useState } from 'react'
import { ArrowRight, ExternalLink, ImageOff, Palette } from 'lucide-react'

/**
 * One artwork card in the collection grid: a cream paper tile with a hard
 * offset print shadow, a source-coloured mat, a tilted index tag and a
 * contained image (never cropped). Images fade in once decoded; the Art
 * Institute's tiny LQIP is blurred behind them as a colour wash. If an image
 * fails to load we show a quiet paper placeholder instead of a broken glyph.
 *
 * The title is a stretched button that opens the detail modal (image, facts,
 * canvas color palette); a separate corner link goes straight to the museum
 * page. That keeps both actions reachable by keyboard and screen reader.
 */
export default function ArtworkCard({ artwork, index = 0, viewMode = 'grid', onOpen }) {
  const candidates = [
    artwork.imageUrl,
    ...(Array.isArray(artwork.imageFallbackUrls) ? artwork.imageFallbackUrls : []),
  ].filter(Boolean)

  const [sourceIndex, setSourceIndex] = useState(0)
  const [imageState, setImageState] = useState('loading')

  const activeSrc = candidates[sourceIndex] ?? null
  const allRemoteFailed = candidates.length === 0 || imageState === 'error'
  const showLqipPreview = allRemoteFailed && Boolean(artwork.imageFallback)
  const showPlaceholder = allRemoteFailed && !artwork.imageFallback
  const isLoaded = imageState === 'loaded'
  const isGalleryMode = viewMode === 'gallery'
  const placeDate = [artwork.dateDisplay, artwork.place].filter(Boolean).join(' · ')

  const handleImageError = () => {
    if (sourceIndex + 1 < candidates.length) {
      setSourceIndex((prev) => prev + 1)
      setImageState('loading')
    } else {
      setImageState('error')
    }
  }

  /* Lightweight ReactBits-style spotlight + subtle 3D tilt via CSS vars. */
  const handlePointerMove = (event) => {
    if (event.pointerType === 'touch') return
    const card = event.currentTarget
    const rect = card.getBoundingClientRect()
    const x = event.clientX - rect.left
    const y = event.clientY - rect.top
    const nx = rect.width ? (x / rect.width - 0.5) * 2 : 0
    const ny = rect.height ? (y / rect.height - 0.5) * 2 : 0
    card.style.setProperty('--spot-x', `${x}px`)
    card.style.setProperty('--spot-y', `${y}px`)
    card.style.setProperty('--tilt-x', `${(-ny * 3.2).toFixed(2)}deg`)
    card.style.setProperty('--tilt-y', `${(nx * 3.6).toFixed(2)}deg`)
  }

  const handlePointerLeave = (event) => {
    const card = event.currentTarget
    card.style.setProperty('--tilt-x', '0deg')
    card.style.setProperty('--tilt-y', '0deg')
  }

  return (
    <article
      className={`artwork-card artwork-card--${artwork.source}${isGalleryMode ? ' artwork-card--gallery' : ''}`}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
    >
      <div className="artwork-card__media">
        {artwork.imageFallback && (
          <span
            className="artwork-card__lqip"
            style={{ backgroundImage: `url("${artwork.imageFallback}")` }}
            aria-hidden="true"
          />
        )}

        {showPlaceholder ? (
          <span className="artwork-card__placeholder">
            <ImageOff size={22} strokeWidth={1.8} aria-hidden="true" />
            <span>Image unavailable</span>
          </span>
        ) : showLqipPreview ? (
          <>
            <img
              className="artwork-card__image artwork-card__image--loaded artwork-card__image--preview"
              src={artwork.imageFallback}
              alt={artwork.imageAlt || artwork.title}
              decoding="async"
            />
            <span className="artwork-card__preview-badge">Preview · view full image</span>
          </>
        ) : (
          <>
            {!isLoaded && <span className="artwork-card__shimmer" aria-hidden="true" />}
            <img
              key={activeSrc}
              className={`artwork-card__image${isLoaded ? ' artwork-card__image--loaded' : ''}`}
              src={activeSrc}
              alt={artwork.imageAlt || artwork.title}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              onLoad={() => setImageState('loaded')}
              onError={handleImageError}
            />
          </>
        )}

        <span className="artwork-card__index" aria-hidden="true">
          {String(index + 1).padStart(2, '0')}
        </span>
        <span className="artwork-card__inspect" aria-hidden="true">
          <Palette size={12} strokeWidth={2.1} />
          Details &amp; palette
        </span>
      </div>

      {/* Sits above the stretched title button so the museum link stays clickable. */}
      <a
        className="artwork-card__external"
        href={artwork.museumUrl}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`Open “${artwork.title}” at ${artwork.sourceLabel} (opens in a new tab)`}
        title={`Open at ${artwork.sourceLabel}`}
      >
        <ExternalLink size={14} strokeWidth={2.1} aria-hidden="true" />
      </a>

      <div className="artwork-card__body">
        <h3 className="artwork-card__title" title={artwork.title}>
          <button
            type="button"
            className="artwork-card__title-btn"
            onClick={() => onOpen?.(artwork)}
            aria-haspopup="dialog"
          >
            {artwork.title}
          </button>
        </h3>
        <p className="artwork-card__artist">{artwork.artist}</p>
        {placeDate && <p className="artwork-card__date">{placeDate}</p>}
        {isGalleryMode && artwork.medium && (
          <p className="artwork-card__medium">{artwork.medium}</p>
        )}
        {isGalleryMode && artwork.shortDescription && (
          <p className="artwork-card__desc">{artwork.shortDescription}</p>
        )}

        <div className="artwork-card__footer">
          <span className="artwork-card__source">
            <span
              className={`artwork-card__source-dot artwork-card__source-dot--${artwork.source}`}
              aria-hidden="true"
            />
            {artwork.sourceLabel}
          </span>
          {isGalleryMode && (
            <span className="artwork-card__cta">
              Open dossier
              <ArrowRight size={12} strokeWidth={2.2} aria-hidden="true" />
            </span>
          )}
        </div>
      </div>
    </article>
  )
}
