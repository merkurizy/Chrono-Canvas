/**
 * World map geometry for ChronoCanvas.
 *
 * Loads the Natural Earth 1:110m country topology bundled with `world-atlas`,
 * converts it to GeoJSON with `topojson-client`, projects it with d3-geo's
 * Natural Earth projection, and exposes ready-to-render SVG path strings.
 * Everything is computed once at module load, so the SVG is static and cheap.
 */
import { geoGraticule10, geoNaturalEarth1, geoPath } from 'd3-geo'
import { feature } from 'topojson-client'
import worldTopology from 'world-atlas/countries-110m.json'

/** Intrinsic size of the map's SVG viewBox (the SVG itself scales responsively). */
export const MAP_WIDTH = 960
export const MAP_HEIGHT = 500

const MAP_PADDING = 12

/**
 * Antarctica is left out on purpose: it holds no museum collections and would
 * take up a large share of the vertical space, shrinking the inhabited world.
 */
const EXCLUDED_COUNTRY_IDS = new Set(['010'])

const collection = feature(worldTopology, worldTopology.objects.countries)

const landFeatures = collection.features.filter(
  (f) => !EXCLUDED_COUNTRY_IDS.has(String(f.id)),
)

const land = { type: 'FeatureCollection', features: landFeatures }

/**
 * Raw GeoJSON features (longitude/latitude) for the clickable countries.
 * Used by the WebGL globe to paint its equirectangular textures and to look
 * up which country sits under a point on the sphere.
 */
export const countryFeatures = landFeatures

const projection = geoNaturalEarth1().fitExtent(
  [
    [MAP_PADDING, MAP_PADDING],
    [MAP_WIDTH - MAP_PADDING, MAP_HEIGHT - MAP_PADDING],
  ],
  land,
)

const pathGenerator = geoPath(projection)

/** SVG path for the globe outline (also used as the clickable ocean backdrop). */
export const spherePath = pathGenerator({ type: 'Sphere' }) ?? ''

/** SVG path for the latitude/longitude graticule. */
export const graticulePath = pathGenerator(geoGraticule10()) ?? ''

/**
 * Every clickable country/territory on the map, sorted by display name.
 *
 * - `id`   — ISO 3166-1 numeric code as a string when world-atlas has one.
 *            A few territories (Kosovo, Somaliland, N. Cyprus) have no numeric
 *            id in the topology, so their topology name is used instead.
 * - `name` — Natural Earth's short English name (e.g. "United States of
 *            America", "Dem. Rep. Congo"). This is the canonical country name
 *            used across ChronoCanvas; museum place names are normalized to it
 *            in the service layer (Phase 4).
 * - `path` — projected SVG path string for the country's geometry.
 */
export const countries = landFeatures
  .map((f) => {
    const name = f.properties?.name ?? 'Unknown'
    return {
      id: String(f.id ?? name),
      name,
      path: pathGenerator(f) ?? '',
    }
  })
  .filter((c) => c.path.length > 0)
  .sort((a, b) => a.name.localeCompare(b.name))

/** O(1) lookup by country id. */
export const countriesById = new Map(countries.map((c) => [c.id, c]))
