/**
 * Canvas texture helpers for the 3D globe.
 *
 * The globe's surface is painted as an equirectangular map (exactly the
 * projection a UV-mapped sphere expects) from the same Natural Earth country
 * geometries that power the flat SVG map. Two textures are generated:
 *
 *   1. Base map    — ultramarine ocean, cream graticule, warm paper land,
 *                    warm-black borders.
 *   2. Highlight   — transparent; only the hovered / selected countries are
 *                    painted on demand (vermilion / sunflower), then
 *                    composited over the base globe with an unlit material.
 *
 * It also provides `countryAtLonLat`, a fast point-in-country lookup used for
 * pointer hover / click on the sphere.
 */
import { geoBounds, geoContains, geoEquirectangular, geoGraticule10, geoPath } from 'd3-geo'
import { getHeatmapColor } from '../../services/heatmap.js'

export const TEXTURE_WIDTH = 2048
export const TEXTURE_HEIGHT = 1024

/** Stable id for a feature, matching the ids produced in src/data/worldMap.js. */
const featureId = (f) => String(f.id ?? f.properties?.name ?? 'Unknown')

const projection = geoEquirectangular()
  .translate([TEXTURE_WIDTH / 2, TEXTURE_HEIGHT / 2])
  .scale(TEXTURE_WIDTH / (2 * Math.PI))
  .precision(0.4)

const graticule = geoGraticule10()

/* Palette for the texture painting. Kept in sync with the paper / ink / spot
   tokens in src/styles/theme.css (canvas needs literal colors, not CSS
   variables). */
const PAINT = {
  oceanTop: '#eaeae6',
  oceanMid: '#f2f2ee',
  oceanBottom: '#e6e6e2',
  graticule: 'rgba(17, 17, 17, 0.08)',
  landTop: '#ffffff',
  landBottom: '#f7f7f5',
  border: '#b8b8b2',
  hoverFill: '#111111',
  hoverStroke: '#111111',
  activeFill: '#d61f26',
  activeStroke: '#ffffff',
}

function createCanvas() {
  const canvas = document.createElement('canvas')
  canvas.width = TEXTURE_WIDTH
  canvas.height = TEXTURE_HEIGHT
  return canvas
}

/**
 * Paints the opaque base map: an ultramarine ocean with a lighter equatorial
 * band, cream graticule and warm paper landmasses outlined in warm-black ink
 * — a riso-printed world plate.
 */
export function createBaseMapCanvas(features) {
  const canvas = createCanvas()
  const ctx = canvas.getContext('2d')
  const path = geoPath(projection, ctx)

  /* Ocean with a subtle equatorial band of lighter colour. */
  const ocean = ctx.createLinearGradient(0, 0, 0, TEXTURE_HEIGHT)
  ocean.addColorStop(0, PAINT.oceanTop)
  ocean.addColorStop(0.5, PAINT.oceanMid)
  ocean.addColorStop(1, PAINT.oceanBottom)
  ctx.fillStyle = ocean
  ctx.fillRect(0, 0, TEXTURE_WIDTH, TEXTURE_HEIGHT)

  /* Graticule. */
  ctx.beginPath()
  path(graticule)
  ctx.strokeStyle = PAINT.graticule
  ctx.lineWidth = 1
  ctx.stroke()

  /* Land fill: one shared warm paper gradient so continents read as printed stock. */
  const land = ctx.createLinearGradient(0, 80, 0, TEXTURE_HEIGHT - 80)
  land.addColorStop(0, PAINT.landTop)
  land.addColorStop(1, PAINT.landBottom)
  ctx.fillStyle = land
  ctx.lineJoin = 'round'
  for (const f of features) {
    ctx.beginPath()
    path(f)
    ctx.fill()
  }

  /* Borders drawn in a second pass so they sit on top of every fill. */
  ctx.strokeStyle = PAINT.border
  ctx.lineWidth = 1.6
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  for (const f of features) {
    ctx.beginPath()
    path(f)
    ctx.stroke()
  }

  return canvas
}

/**
 * Creates the transparent highlight layer. Call `draw({ selectedId, hoveredId })`
 * whenever the selection or hover changes; `canvas` is the texture source.
 */
export function createHighlightLayer(features) {
  const canvas = createCanvas()
  const ctx = canvas.getContext('2d')
  const path = geoPath(projection, ctx)
  const featuresById = new Map(features.map((f) => [featureId(f), f]))

  function paint(feature, fill, stroke, lineWidth) {
    ctx.beginPath()
    path(feature)
    ctx.fillStyle = fill
    ctx.fill()
    ctx.strokeStyle = stroke
    ctx.lineWidth = lineWidth
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    ctx.stroke()
  }

  function draw({ selectedId = null, hoveredId = null, heatmap = null } = {}) {
    ctx.clearRect(0, 0, TEXTURE_WIDTH, TEXTURE_HEIGHT)

    if (heatmap?.enabled) {
      const counts = heatmap.counts
      const maxCount = heatmap.maxCount ?? 0
      for (const f of features) {
        const id = featureId(f)
        if (id === selectedId || id === hoveredId) continue
        const count = counts?.get(id) ?? 0
        paint(f, getHeatmapColor(count, maxCount), PAINT.border, 1.1)
      }
    }

    if (hoveredId && hoveredId !== selectedId) {
      const hovered = featuresById.get(hoveredId)
      if (hovered) paint(hovered, PAINT.hoverFill, PAINT.hoverStroke, 1.8)
    }

    if (selectedId) {
      const selected = featuresById.get(selectedId)
      if (selected) paint(selected, PAINT.activeFill, PAINT.activeStroke, 2.4)
    }
  }

  return { canvas, draw }
}

/**
 * Builds a fast longitude/latitude → country lookup.
 * A bounding-box check (with a small padding) filters out almost every
 * feature; only the few candidates are tested with d3-geo's spherical
 * point-in-polygon containment.
 */
export function createCountryLocator(features) {
  const entries = features.map((feature) => {
    const [[west, south], [east, north]] = geoBounds(feature)
    const crossesAntimeridian = west > east
    return {
      id: featureId(feature),
      name: feature.properties?.name ?? 'Unknown',
      feature,
      west: west - 0.4,
      east: east + 0.4,
      south: south - 0.4,
      north: north + 0.4,
      crossesAntimeridian,
    }
  })

  return function countryAtLonLat(lon, lat) {
    for (const c of entries) {
      if (lat < c.south || lat > c.north) continue
      const inLongitude = c.crossesAntimeridian
        ? lon >= c.west || lon <= c.east
        : lon >= c.west && lon <= c.east
      if (!inLongitude) continue
      if (geoContains(c.feature, [lon, lat])) {
        return { id: c.id, name: c.name }
      }
    }
    return null
  }
}
