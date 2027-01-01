/**
 * Place-name normalization between ChronoCanvas and museum APIs.
 *
 * ChronoCanvas uses Natural Earth short country names (from world-atlas) as
 * its canonical country vocabulary. The Art Institute of Chicago filters by
 * `place_of_origin` (often listing constituent countries such as "England"
 * instead of "United Kingdom"), while The Met filters by `geoLocation`.
 * This table bridges the naming gaps; anything not listed is assumed to use
 * the same name on both sides.
 *
 * For each canonical name:
 *   - `aic`: one or more `place_of_origin.keyword` values (OR-ed together).
 *            An empty array means the collection has no matching place.
 *   - `met`: a `geoLocation` value, or `null` when The Met has no matching
 *            place and the request can be skipped.
 */

const PLACE_ALIASES = {
  'United States of America': { aic: ['United States'], met: 'United States' },
  'United Kingdom': {
    aic: ['United Kingdom', 'England', 'Scotland', 'Wales'],
    met: 'United Kingdom',
  },
  Czechia: { aic: ['Czech Republic', 'Bohemia'], met: 'Czech Republic' },
  Russia: { aic: ['Russia'], met: 'Russia' },
  'South Korea': { aic: ['South Korea', 'Korea'], met: 'Korea' },
  'North Korea': { aic: ['North Korea', 'Korea'], met: 'Korea' },
  Macedonia: { aic: ['Macedonia', 'North Macedonia'], met: 'Macedonia' },
  "Côte d'Ivoire": {
    aic: ["Côte d'Ivoire", 'Ivory Coast'],
    met: "Côte d'Ivoire",
  },
  'Côte d’Ivoire': {
    aic: ['Côte d’Ivoire', 'Ivory Coast'],
    met: 'Côte d’Ivoire',
  },
  eSwatini: { aic: ['Swaziland', 'Eswatini'], met: 'Swaziland' },
  'Dem. Rep. Congo': {
    aic: ['Democratic Republic of the Congo', 'Congo'],
    met: 'Democratic Republic of the Congo',
  },
  Congo: { aic: ['Congo', 'Republic of the Congo'], met: 'Republic of the Congo' },
  'Central African Rep.': { aic: ['Central African Republic'], met: 'Central African Republic' },
  'Dominican Rep.': { aic: ['Dominican Republic'], met: 'Dominican Republic' },
  'Eq. Guinea': { aic: ['Equatorial Guinea'], met: 'Equatorial Guinea' },
  'S. Sudan': { aic: ['South Sudan'], met: 'South Sudan' },
  'Bosnia and Herz.': { aic: ['Bosnia and Herzegovina'], met: 'Bosnia and Herzegovina' },
  'W. Sahara': { aic: ['Western Sahara'], met: 'Western Sahara' },
  'Solomon Is.': { aic: ['Solomon Islands'], met: 'Solomon Islands' },
  'Timor-Leste': { aic: ['Timor-Leste', 'East Timor'], met: 'Timor-Leste' },
  Myanmar: { aic: ['Myanmar', 'Burma'], met: 'Myanmar' },
  Turkey: { aic: ['Turkey'], met: 'Turkey' },
  Iran: { aic: ['Iran'], met: 'Iran' },
  Taiwan: { aic: ['Taiwan'], met: 'Taiwan' },
  Palestine: { aic: ['Palestine'], met: 'Palestine' },
  Somaliland: { aic: ['Somalia'], met: 'Somalia' },
  'N. Cyprus': { aic: ['Cyprus'], met: 'Cyprus' },
  'Falkland Is.': { aic: [], met: null },
  'Fr. S. Antarctic Lands': { aic: [], met: null },
}

/** Canonical names added by Natural Earth variations, mapped defensively. */
PLACE_ALIASES.Türkiye = PLACE_ALIASES.Turkey
PLACE_ALIASES['Bosnia and Herzegovina'] = PLACE_ALIASES['Bosnia and Herz.']
PLACE_ALIASES['Democratic Republic of the Congo'] = PLACE_ALIASES['Dem. Rep. Congo']
PLACE_ALIASES['Central African Republic'] = PLACE_ALIASES['Central African Rep.']
PLACE_ALIASES['Dominican Republic'] = PLACE_ALIASES['Dominican Rep.']
PLACE_ALIASES['Equatorial Guinea'] = PLACE_ALIASES['Eq. Guinea']
PLACE_ALIASES['South Sudan'] = PLACE_ALIASES['S. Sudan']
PLACE_ALIASES['Solomon Islands'] = PLACE_ALIASES['Solomon Is.']

/**
 * Resolve a canonical country name to each museum's place vocabulary.
 *
 * Returns `{ aic, met }`:
 *   - `{ aic: null, met: null }` — no place filter (browse the whole world).
 *   - `aic: null` means "no filter"; `aic: []` means "no matching works".
 *   - `met: null` means either no filter or skip, distinguished by the
 *     `worldwide` flag.
 */
export function resolveMuseumPlaces(countryName) {
  if (!countryName) {
    return { worldwide: true, aic: null, met: null }
  }
  const alias = PLACE_ALIASES[countryName]
  return {
    worldwide: false,
    aic: alias ? [...alias.aic] : [countryName],
    met: alias ? alias.met : countryName,
  }
}
