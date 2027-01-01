import { useState } from 'react'
import { ExternalLink, ImageOff } from 'lucide-react'

/**
 * One artwork card in the gallery grid.
 *
 * Images are contained inside a uniform frame (never cropped) and fade in
 * once decoded; the Art Institute's tiny LQIP is blurred behind them as a
 * colour wash. If an image fails to load we show a quiet placeholder instead
 * of a broken-image glyph. The whole card is an external link to the object's
 * museum page.
 */
export default function ArtworkCard({ artwork }) {
  const [imageState, setImageState] = useState('loading')

  const showPlaceholder = imageState === 'error'
  const isLoaded = imageState === 'loaded'
  const placeDate = [artwork.dateDisplay, artwork.place].filter(Boolean).join(' · ')
  const linkLabel = [
    artwork.title,
    artwork.artist ? `by ${artwork.artist}` : null,
    artwork.dateDisplay ? `(${artwork.dateDisplay})` : null,
    `— view at ${artwork.sourceLabel} (opens in a new tab)`,
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <article className="artwork-card">
      <a
        className="artwork-card__link"
        href={artwork.museumUrl}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={linkLabel}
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
          ) : (
            <>
              {!isLoaded && <span className="artwork-card__shimmer" aria-hidden="true" />}
              <img
                className={`artwork-card__image${isLoaded ? ' artwork-card__image--loaded' : ''}`}
                src={artwork.imageUrl}
                alt={artwork.imageAlt || artwork.title}
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                onLoad={() => setImageState('loaded')}
                onError={() => setImageState('error')}
              />
            </>
          )}

          <span className="artwork-card__open" aria-hidden="true">
            <ExternalLink size={13} strokeWidth={2.1} />
          </span>
        </div>

        <div className="artwork-card__body">
          <h3 className="artwork-card__title" title={artwork.title}>
            {artwork.title}
          </h3>
          <p className="artwork-card__artist">{artwork.artist}</p>
          {placeDate && <p className="artwork-card__date">{placeDate}</p>}

          <div className="artwork-card__footer">
            <span className="artwork-card__source">
              <span
                className={`artwork-card__source-dot artwork-card__source-dot--${artwork.source}`}
                aria-hidden="true"
              />
              {artwork.sourceLabel}
            </span>
          </div>
        </div>
      </a>
    </article>
  )
}
