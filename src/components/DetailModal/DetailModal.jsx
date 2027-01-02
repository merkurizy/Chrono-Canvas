import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowUpRight,
  Check,
  ChevronLeft,
  ChevronRight,
  ImageOff,
  LoaderCircle,
  X,
} from 'lucide-react'
import { extractPaletteFromUrls } from '../../utils/colorPalette.js'
import './DetailModal.css'

const PALETTE_SIZE = 6
const SWATCH_SKELETONS = Array.from({ length: PALETTE_SIZE }, (_, index) => index)

function getImageCandidates(artwork) {
  const fallbacks = Array.isArray(artwork.imageFallbackUrls) ? artwork.imageFallbackUrls : []
  return [artwork.imageUrl, ...fallbacks].filter(Boolean)
}

/**
 * URLs to try when reading pixels for the palette. Browsers refuse a CORS
 * image whose host answers with a cross-origin redirect that lacks CORS
 * headers — The Met's `images.metmuseum.org` redirects like this — so also
 * ask the final CDN host directly. Ordinary hosts are left untouched.
 */
function getPaletteCandidates(artwork) {
  const base = getImageCandidates(artwork)
  const directCdn = base
    .filter((url) => /^https?:\/\/images\.metmuseum\.org\//i.test(url))
    .map((url) => url.replace(/^https?:\/\/images\.metmuseum\.org\//i, 'https://images2.metmuseum.org/'))
  return [...base, ...directCdn]
}

function buildFacts(artwork) {
  const facts = []
  const seen = new Set()
  const skip = new Set([artwork.sourceLabel, 'Design Reviewed', 'Wikimedia Commons'])

  const add = (label, value) => {
    const text = String(value ?? '').trim()
    if (!text || seen.has(text) || skip.has(text)) return
    seen.add(text)
    facts.push({ label, value: text })
  }

  add('Date', artwork.dateDisplay)
  add('Place', artwork.place)
  add('Medium', artwork.medium)
  add('Type', artwork.classification)
  add('Credit', artwork.creditLine)
  add('Reference', artwork.reference)
  return facts
}

/**
 * Large artwork image inside the modal. Tries the primary URL, then the
 * fallback sizes, then the museum's small placeholder — mirrors the card so
 * the same works degrade in the same order.
 */
function ModalImage({ artwork }) {
  const candidates = useMemo(() => getImageCandidates(artwork), [artwork])
  const [sourceIndex, setSourceIndex] = useState(0)
  const [status, setStatus] = useState('loading')

  const activeSrc = candidates[sourceIndex] ?? null
  const allFailed = status === 'error'
  const showPreview = allFailed && Boolean(artwork.imageFallback)
  const showPlaceholder = !activeSrc || (allFailed && !artwork.imageFallback)

  if (showPreview) {
    return (
      <>
        <img
          className="detail__image detail__image--loaded detail__image--preview"
          src={artwork.imageFallback}
          alt={artwork.imageAlt || artwork.title}
          decoding="async"
        />
        <span className="detail__preview-note">Preview image · full view at the museum</span>
      </>
    )
  }

  if (showPlaceholder) {
    return (
      <span className="detail__image-missing" role="img" aria-label={`${artwork.title} — image unavailable`}>
        <ImageOff size={26} strokeWidth={1.6} aria-hidden="true" />
        <span>Image unavailable</span>
      </span>
    )
  }

  const handleError = () => {
    if (sourceIndex + 1 < candidates.length) {
      setSourceIndex((index) => index + 1)
      setStatus('loading')
    } else {
      setStatus('error')
    }
  }

  return (
    <>
      {artwork.imageFallback && status !== 'loaded' && (
        <img
          className="detail__image-wash"
          src={artwork.imageFallback}
          alt=""
          aria-hidden="true"
        />
      )}
      <img
        key={activeSrc}
        className={`detail__image${status === 'loaded' ? ' detail__image--loaded' : ''}`}
        src={activeSrc}
        alt={artwork.imageAlt || artwork.title}
        decoding="async"
        referrerPolicy="no-referrer"
        onLoad={() => setStatus('loaded')}
        onError={handleError}
      />
      {status === 'loading' && (
        <span className="detail__image-loading" aria-hidden="true">
          <LoaderCircle className="detail__spinner" size={20} strokeWidth={2} />
        </span>
      )}
    </>
  )
}

/**
 * Canvas colour palette extractor. Loads a CORS-enabled copy of the artwork,
 * samples it on a tiny canvas and renders six copyable swatches. When the
 * host blocks pixel access the panel says so plainly instead of guessing.
 */
function PalettePanel({ artwork }) {
  const [state, setState] = useState({ status: 'loading', colors: [], error: null })
  const [copied, setCopied] = useState(null)
  const [copyError, setCopyError] = useState(false)
  const timerRef = useRef(null)

  /* This panel is keyed by artwork, so it mounts fresh for every work and
     starts in the loading state; the effect only reports async results. */
  useEffect(() => {
    let cancelled = false

    extractPaletteFromUrls(getPaletteCandidates(artwork), { count: PALETTE_SIZE })
      .then((result) => {
        if (cancelled) return
        setState({ status: 'ready', colors: result.palette, error: null })
      })
      .catch((error) => {
        if (cancelled) return
        setState({
          status: 'unavailable',
          colors: [],
          error: error?.message || 'The palette could not be read from this image.',
        })
      })

    return () => {
      cancelled = true
    }
  }, [artwork])

  useEffect(
    () => () => {
      window.clearTimeout(timerRef.current)
    },
    [],
  )

  const copyColor = async (hex) => {
    setCopyError(false)
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard is not available.')
      await navigator.clipboard.writeText(hex)
      setCopied(hex)
      window.clearTimeout(timerRef.current)
      timerRef.current = window.setTimeout(() => setCopied(null), 1800)
    } catch {
      setCopied(null)
      setCopyError(true)
    }
  }

  return (
    <section
      className="detail__palette"
      aria-labelledby="detail-palette-title"
      aria-busy={state.status === 'loading'}
    >
      <header className="detail__palette-head">
        <h3 className="detail__palette-title" id="detail-palette-title">
          Canvas color palette
        </h3>
        <p className="detail__palette-meta">
          {state.status === 'ready'
            ? `${state.colors.length} dominant colors, read from the image`
            : state.status === 'loading'
              ? 'Reading the image…'
              : 'Not available for this image'}
        </p>
      </header>

      {state.status === 'loading' && (
        <div className="detail__swatches detail__swatches--loading" aria-hidden="true">
          {SWATCH_SKELETONS.map((index) => (
            <span key={index} className="detail__swatch-skeleton" />
          ))}
        </div>
      )}

      {state.status === 'unavailable' && (
        <p className="detail__palette-note" role="status">
          {state.error} Some museum image hosts do not allow pixel access, so no colors
          can be read here. The full work is still available at the museum.
        </p>
      )}

      {state.status === 'ready' && (
        <>
          <ul className="detail__swatches">
            {state.colors.map((color, index) => {
              const isCopied = copied === color.hex
              return (
                <li key={`${color.hex}-${index}`}>
                  <button
                    type="button"
                    className={`detail__swatch${isCopied ? ' detail__swatch--copied' : ''}`}
                    onClick={() => copyColor(color.hex)}
                    aria-label={`Copy color ${color.hex} to clipboard`}
                  >
                    <span
                      className="detail__swatch-chip"
                      style={{ backgroundColor: color.hex, color: color.ink }}
                      aria-hidden="true"
                    >
                      {isCopied ? (
                        <Check size={16} strokeWidth={2.4} />
                      ) : (
                        <span className="detail__swatch-share">
                          {Math.max(1, Math.round(color.share * 100))}%
                        </span>
                      )}
                    </span>
                    <span className="detail__swatch-hex">
                      {isCopied ? 'Copied' : color.hex}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
          <p className="detail__palette-status" role="status" aria-live="polite">
            {copyError
              ? 'Copy failed — select the hex code on a swatch and copy it manually.'
              : copied
                ? `Copied ${copied} to the clipboard.`
                : 'Select a swatch to copy its hex code.'}
          </p>
        </>
      )}
    </section>
  )
}

/**
 * Artwork detail modal — a catalogue leaf with the full image, museum facts,
 * a copyable canvas color palette, and a link out to the home institution.
 *
 * Navigation: ← / → step through the current result list, Esc closes, Tab is
 * trapped inside the dialog. Focus returns to the card that opened it.
 */
export default function DetailModal({
  artwork,
  index = 0,
  total = 0,
  onClose,
  onPrevious,
  onNext,
}) {
  const dialogRef = useRef(null)
  const closeRef = useRef(null)
  const restoreFocusRef = useRef(null)
  const hasPrevious = typeof onPrevious === 'function' && index > 0
  const hasNext = typeof onNext === 'function' && total > 0 && index < total - 1

  /* Lock background scroll, move focus into the dialog, restore on close. */
  useEffect(() => {
    restoreFocusRef.current = document.activeElement
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    closeRef.current?.focus({ preventScroll: true })

    return () => {
      document.body.style.overflow = previousOverflow
      const target = restoreFocusRef.current
      if (target && typeof target.focus === 'function' && document.contains(target)) {
        target.focus({ preventScroll: true })
      }
    }
  }, [])

  /* Global keys in the capture phase so Atlas's Escape handler stays quiet. */
  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        onClose?.()
        return
      }

      if (!event.altKey && !event.ctrlKey && !event.metaKey) {
        if (event.key === 'ArrowLeft' && hasPrevious) {
          event.preventDefault()
          event.stopPropagation()
          onPrevious?.()
          return
        }
        if (event.key === 'ArrowRight' && hasNext) {
          event.preventDefault()
          event.stopPropagation()
          onNext?.()
          return
        }
      }

      if (event.key !== 'Tab') return
      const dialog = dialogRef.current
      if (!dialog) return
      const focusable = dialog.querySelectorAll(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )
      if (focusable.length === 0) {
        event.preventDefault()
        return
      }
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      const active = document.activeElement
      if (!dialog.contains(active)) {
        event.preventDefault()
        first.focus()
      } else if (event.shiftKey && active === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && active === last) {
        event.preventDefault()
        first.focus()
      }
    }

    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [onClose, onPrevious, onNext, hasPrevious, hasNext])

  if (!artwork) return null

  const facts = buildFacts(artwork)
  const handleBackdrop = (event) => {
    if (event.target === event.currentTarget) onClose?.()
  }

  return createPortal(
    <div className="detail" onMouseDown={handleBackdrop}>
      <div
        className="detail__dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="detail-title"
        ref={dialogRef}
      >
        <header className="detail__bar">
          <p className="detail__position">
            {total > 0 && (
              <span className="detail__position-count">
                {index + 1} / {total}
              </span>
            )}
            <span className="detail__position-source">{artwork.sourceLabel}</span>
          </p>

          <div className="detail__controls">
            <button
              type="button"
              className="detail__nav"
              onClick={onPrevious}
              disabled={!hasPrevious}
              aria-label="Previous work"
              title="Previous work (←)"
            >
              <ChevronLeft size={18} strokeWidth={2} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="detail__nav"
              onClick={onNext}
              disabled={!hasNext}
              aria-label="Next work"
              title="Next work (→)"
            >
              <ChevronRight size={18} strokeWidth={2} aria-hidden="true" />
            </button>
            <span className="detail__controls-rule" aria-hidden="true" />
            <button
              type="button"
              className="detail__close"
              ref={closeRef}
              onClick={onClose}
              aria-label="Close artwork details"
              title="Close (Esc)"
            >
              <X size={18} strokeWidth={2} aria-hidden="true" />
            </button>
          </div>
        </header>

        <div className="detail__body">
          <figure className="detail__figure">
            <span className="detail__figure-tag" aria-hidden="true">
              Plate ✦ {artwork.sourceLabel}
            </span>
            <ModalImage key={artwork.key} artwork={artwork} />
          </figure>

          <div className="detail__info">
            <p className="detail__source">
              <span
                className={`detail__dot detail__dot--${artwork.source}`}
                aria-hidden="true"
              />
              {artwork.sourceLabel}
            </p>

            <h2 className="detail__title" id="detail-title">
              {artwork.title}
            </h2>
            <p className="detail__artist">{artwork.artist}</p>

            {facts.length > 0 && (
              <dl className="detail__facts">
                {facts.map((fact) => (
                  <div className="detail__fact" key={fact.label}>
                    <dt>{fact.label}</dt>
                    <dd>{fact.value}</dd>
                  </div>
                ))}
              </dl>
            )}

            {artwork.shortDescription && (
              <p className="detail__desc">{artwork.shortDescription}</p>
            )}

            <PalettePanel key={artwork.key} artwork={artwork} />

            <div className="detail__actions">
              <a
                className="detail__museum-link"
                href={artwork.museumUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                View at {artwork.sourceLabel}
                <ArrowUpRight size={16} strokeWidth={2.2} aria-hidden="true" />
              </a>
              <p className="detail__actions-note">Opens in a new tab.</p>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
