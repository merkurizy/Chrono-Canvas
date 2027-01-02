/**
 * Canvas colour-palette extractor.
 *
 * Reads a museum image into a tiny offscreen canvas, groups its opaque pixels
 * into coarse RGB buckets and returns the dominant, visually distinct colours.
 * Works entirely in the browser; nothing is uploaded anywhere.
 *
 * Extraction is best-effort: some museum image hosts do not send CORS headers,
 * which makes the canvas unreadable ("tainted"). `loadCorsImage` asks for a
 * CORS-enabled copy first, and callers receive a normal rejected promise when
 * a palette cannot be read. Successful results are cached per URL.
 */

const SAMPLE_EDGE = 72
const PALETTE_SIZE = 6
const DISTINCT_THRESHOLD = 58
const CORS_TIMEOUT_MS = 12000
const CACHE_LIMIT = 120

const DARK_INK = '#12100c'
const LIGHT_INK = '#fff8f0'

/** url → { palette, sampleUrl } for palettes that were read successfully. */
const paletteCache = new Map()

const clampChannel = (value) => Math.min(255, Math.max(0, Math.round(value)))

/** Convert 0–255 channels to an uppercase-free `#rrggbb` string. */
export function rgbToHex(r, g, b) {
  const toPart = (value) => clampChannel(value).toString(16).padStart(2, '0')
  return `#${toPart(r)}${toPart(g)}${toPart(b)}`
}

/** Choose a readable ink colour for text placed on top of an rgb colour. */
export function pickInkFor(r, g, b) {
  const linear = (channel) => {
    const s = channel / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  const luminance = 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
  return luminance > 0.34 ? DARK_INK : LIGHT_INK
}

function colorDistance(a, b) {
  const dr = a.r - b.r
  const dg = a.g - b.g
  const db = a.b - b.b
  /* A cheap perceptual-ish weighting: green counts most, blue least. */
  return Math.sqrt(2 * dr * dr + 4 * dg * dg + 3 * db * db)
}

/**
 * Quantize raw RGBA pixels (as returned by `CanvasRenderingContext2D`)
 * into up to `count` dominant, distinct colours, ordered by coverage.
 *
 * Pure function — exported separately so it can be unit-tested in Node.
 *
 * @param {Uint8ClampedArray|Uint8Array} data RGBA bytes, 4 per pixel
 * @param {number} width
 * @param {number} height
 * @param {number} [count]
 * @returns {{ r: number, g: number, b: number, hex: string, ink: string, share: number }[]}
 */
export function quantizePixels(data, width, height, count = PALETTE_SIZE) {
  const pixelTotal = Math.max(0, Math.floor(width * height))
  if (!data || pixelTotal === 0) return []

  /* 12-bit RGB buckets: 4 bits per channel, averaged back to true colour. */
  const buckets = new Map()
  let opaque = 0

  for (let index = 0; index < pixelTotal * 4; index += 4) {
    const alpha = data[index + 3]
    if (alpha < 128) continue
    const r = data[index]
    const g = data[index + 1]
    const b = data[index + 2]
    opaque += 1
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4)
    let bucket = buckets.get(key)
    if (!bucket) {
      bucket = { count: 0, r: 0, g: 0, b: 0 }
      buckets.set(key, bucket)
    }
    bucket.count += 1
    bucket.r += r
    bucket.g += g
    bucket.b += b
  }

  if (opaque === 0) return []

  const candidates = [...buckets.values()]
    .map((bucket) => ({
      r: bucket.r / bucket.count,
      g: bucket.g / bucket.count,
      b: bucket.b / bucket.count,
      count: bucket.count,
    }))
    .sort((a, b) => b.count - a.count)

  const chosen = []
  for (const candidate of candidates) {
    if (chosen.length >= count) break
    if (chosen.every((picked) => colorDistance(picked, candidate) >= DISTINCT_THRESHOLD)) {
      chosen.push(candidate)
    }
  }
  /* If the image is nearly monochrome, top up with the next buckets so the
     palette never looks broken or empty. */
  if (chosen.length < count) {
    for (const candidate of candidates) {
      if (chosen.length >= count) break
      if (!chosen.includes(candidate)) chosen.push(candidate)
    }
  }

  /* Top-up entries can sit behind less dominant colours; restore coverage order. */
  chosen.sort((a, b) => b.count - a.count)

  return chosen.map((color) => {
    const r = Math.round(color.r)
    const g = Math.round(color.g)
    const b = Math.round(color.b)
    return {
      r,
      g,
      b,
      hex: rgbToHex(r, g, b),
      ink: pickInkFor(r, g, b),
      share: color.count / opaque,
    }
  })
}

/** Load an image with CORS enabled so its pixels can be read from a canvas. */
export function loadCorsImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image()
    let settled = false
    const finish = (callback, value) => {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      callback(value)
    }
    const timer = window.setTimeout(() => {
      finish(reject, new Error('Timed out while loading the image for colour sampling.'))
    }, CORS_TIMEOUT_MS)

    image.crossOrigin = 'anonymous'
    image.decoding = 'async'
    image.referrerPolicy = 'no-referrer'
    image.onload = () => finish(resolve, image)
    image.onerror = () =>
      finish(reject, new Error('The image could not be loaded with pixel access.'))
    image.src = url
  })
}

/** Draw a loaded image into a small offscreen canvas and extract its palette. */
export function readPaletteFromImage(image, count = PALETTE_SIZE) {
  const sourceWidth = image.naturalWidth || image.width
  const sourceHeight = image.naturalHeight || image.height
  if (!sourceWidth || !sourceHeight) throw new Error('The image has no pixels to sample.')

  const scale = Math.min(1, SAMPLE_EDGE / Math.max(sourceWidth, sourceHeight))
  const width = Math.max(1, Math.round(sourceWidth * scale))
  const height = Math.max(1, Math.round(sourceHeight * scale))

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('Canvas 2D is not available in this browser.')

  context.drawImage(image, 0, 0, width, height)

  let pixels
  try {
    pixels = context.getImageData(0, 0, width, height).data
  } catch {
    /* SecurityError: the host served the image without CORS headers. */
    throw new Error('The image host did not allow pixel access.')
  }

  return quantizePixels(pixels, width, height, count)
}

/**
 * Try each image URL in order until a palette can be read.
 * Resolves to `{ palette, sampleUrl }`; rejects if every URL fails.
 */
export async function extractPaletteFromUrls(urls, { count = PALETTE_SIZE } = {}) {
  const candidates = (Array.isArray(urls) ? urls : [urls]).filter(Boolean)
  if (candidates.length === 0) throw new Error('No image URL is available.')

  const cacheKey = `${candidates[0]}|${count}`
  const cached = paletteCache.get(cacheKey)
  if (cached) return cached

  let lastError = null
  for (const url of candidates) {
    try {
      const image = await loadCorsImage(url)
      const palette = readPaletteFromImage(image, count)
      if (palette.length === 0) {
        lastError = new Error('No opaque pixels were found in the image.')
        continue
      }
      const result = { palette, sampleUrl: url }
      paletteCache.set(cacheKey, result)
      if (paletteCache.size > CACHE_LIMIT) {
        const oldestKey = paletteCache.keys().next().value
        paletteCache.delete(oldestKey)
      }
      return result
    } catch (error) {
      lastError = error
    }
  }

  throw lastError ?? new Error('The palette could not be read from this image.')
}
