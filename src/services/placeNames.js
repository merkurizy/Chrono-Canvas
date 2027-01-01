/**
 * Place-name normalization between ChronoCanvas and the open-access sources.
 *
 * ChronoCanvas uses Natural Earth short country names (from world-atlas) as
 * its canonical country vocabulary. Each source names countries differently:
 *
 *   - Art Institute of Chicago filters by `place_of_origin` (often listing
 *     constituent countries such as "England" instead of "United Kingdom").
 *   - The Met filters by `geoLocation`.
 *   - Design Reviewed uses WordPress taxonomy term IDs; term names such as
 *     "America" or "Czech Republic" also differ from our labels.
 *   - Cleveland Museum of Art filters by `culture` (e.g. "American" or
 *     "England" rather than "United States of America" / "United Kingdom").
 *   - Wikimedia Commons has one `Category:Posters of <country>` (with a few
 *     naming quirks) per country under `Category:Posters by country`.
 *
 * This file bridges those naming gaps. For each canonical name:
 *   - `aic`: one or more `place_of_origin.keyword` values (OR-ed together).
 *            An empty array means the collection has no matching place.
 *   - `met`: a `geoLocation` value, or `null` when The Met has no matching
 *            place and the request can be skipped.
 *   - `dr`: a Design Reviewed `country` term ID, or `null` when it has no
 *           matching country term.
 *   - `commons`: a Commons category name (e.g. "Posters of Italy"), or `null`.
 *   - `cma`: a Cleveland Museum of Art `culture` value, or `null`.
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

/* --------------------------------------------------------------------------
   Design Reviewed — WordPress `country` taxonomy term IDs
   -------------------------------------------------------------------------- */

export const DESIGN_REVIEWED_COUNTRIES = {
  'United States of America': 3692, // term name: "America"
  Argentina: 3512,
  Australia: 3915,
  Austria: 3690,
  Belgium: 3704,
  Brazil: 3914,
  Bulgaria: 4462,
  Canada: 3703,
  China: 5010,
  Cuba: 4460,
  Czechia: 3701, // term name: "Czech Republic"
  Denmark: 3661,
  Egypt: 4945,
  Estonia: 4733,
  Finland: 4364,
  France: 3458,
  Germany: 3358,
  Greece: 4469,
  Hungary: 3709,
  India: 4744,
  Iraq: 4372,
  Israel: 3708,
  Italy: 3515,
  Japan: 3180,
  Latvia: 4470,
  Lebanon: 4374,
  Mexico: 4984,
  Morocco: 4357,
  Netherlands: 3175,
  'New Zealand': 4530,
  Norway: 3719,
  Poland: 3693,
  Portugal: 3710,
  Romania: 5009,
  Russia: 3691,
  'Saudi Arabia': 5012,
  'South Africa': 4461,
  'South Korea': 4983,
  Spain: 4238,
  Sudan: 5013,
  Sweden: 3702,
  Switzerland: 3252,
  'United Kingdom': 3673,
  Uruguay: 3881,
}

/** Design Reviewed term names that differ from our display labels. */
export const DESIGN_REVIEWED_PLACE_NAMES = {
  America: 'United States',
  'Czech Republic': 'Czechia',
}

/* --------------------------------------------------------------------------
   Wikimedia Commons — Category:Posters by country subcategories
   -------------------------------------------------------------------------- */

export const COMMONS_POSTER_CATEGORIES = {
  Afghanistan: 'Posters of Afghanistan',
  Algeria: 'Posters of Algeria',
  Argentina: 'Posters of Argentina',
  Armenia: 'Posters of Armenia',
  Australia: 'Posters of Australia',
  Austria: 'Posters of Austria',
  Azerbaijan: 'Posters of Azerbaijan',
  Bangladesh: 'Posters of Bangladesh',
  Belarus: 'Posters of Belarus',
  Belgium: 'Posters of Belgium',
  Bolivia: 'Posters of Bolivia',
  'Bosnia and Herz.': 'Posters of Bosnia and Herzegovina',
  Brazil: 'Posters of Brazil',
  Bulgaria: 'Posters of Bulgaria',
  Cameroon: 'Posters of Cameroon',
  Canada: 'Posters of Canada',
  Chile: 'Posters of Chile',
  China: 'Posters of China',
  Colombia: 'Posters of Colombia',
  Croatia: 'Posters of Croatia',
  Cuba: 'Posters of Cuba',
  Czechia: 'Posters of the Czech Republic',
  Denmark: 'Posters of Denmark',
  Egypt: 'Posters of Egypt',
  'El Salvador': 'Posters of El Salvador',
  Estonia: 'Posters of Estonia',
  Finland: 'Posters of Finland',
  France: 'Posters of France',
  Georgia: 'Posters of Georgia (country)',
  Germany: 'Posters of Germany',
  Ghana: 'Posters of Ghana',
  Greece: 'Posters of Greece',
  Guatemala: 'Posters of Guatemala',
  Haiti: 'Posters of Haiti',
  Hungary: 'Posters of Hungary',
  India: 'Posters of India',
  Indonesia: 'Posters of Indonesia',
  Iran: 'Posters of Iran',
  Iraq: 'Posters of Iraq',
  Ireland: 'Posters of Ireland',
  Israel: 'Posters of Israel',
  Italy: 'Posters of Italy',
  Jamaica: 'Posters of Jamaica',
  Japan: 'Posters of Japan',
  Kazakhstan: 'Posters of Kazakhstan',
  Kenya: 'Posters of Kenya',
  Kosovo: 'Posters of Kosovo',
  Kyrgyzstan: 'Posters of Kyrgyzstan',
  Latvia: 'Posters of Latvia',
  Lebanon: 'Posters of Lebanon',
  Libya: 'Posters of Libya',
  Lithuania: 'Posters of Lithuania',
  Luxembourg: 'Posters of Luxembourg',
  Macedonia: 'Posters of North Macedonia',
  Malaysia: 'Posters of Malaysia',
  Mexico: 'Posters of Mexico',
  Mongolia: 'Posters of Mongolia',
  Morocco: 'Posters of Morocco',
  Mozambique: 'Posters of Mozambique',
  Myanmar: 'Posters of Myanmar',
  Nepal: 'Posters of Nepal',
  Netherlands: 'Posters of the Netherlands',
  'New Zealand': 'Posters of New Zealand',
  Nicaragua: 'Posters of Nicaragua',
  Nigeria: 'Posters of Nigeria',
  'North Korea': 'Posters of North Korea',
  Norway: 'Posters of Norway',
  Palestine: 'Posters of Palestine',
  Paraguay: 'Posters of Paraguay',
  Peru: 'Posters of Peru',
  Philippines: 'Posters of the Philippines',
  Poland: 'Posters of Poland',
  Portugal: 'Posters of Portugal',
  Romania: 'Posters of Romania',
  Russia: 'Posters of Russia',
  Serbia: 'Posters of Serbia',
  Slovakia: 'Posters of Slovakia',
  Slovenia: 'Posters of Slovenia',
  'South Africa': 'Posters of South Africa',
  'South Korea': 'Posters of South Korea',
  Spain: 'Posters of Spain',
  Sweden: 'Posters of Sweden',
  Switzerland: 'Posters of Switzerland',
  Syria: 'Posters of Syria',
  Taiwan: 'Posters of Taiwan',
  Tajikistan: 'Posters of Tajikistan',
  Thailand: 'Posters of Thailand',
  'Timor-Leste': 'Posters of East Timor',
  Tunisia: 'Posters of Tunisia',
  Turkey: 'Posters of Turkey',
  Turkmenistan: 'Posters of Turkmenistan',
  Uganda: 'Posters of Uganda',
  Ukraine: 'Posters of Ukraine',
  'United Kingdom': 'Posters of the United Kingdom',
  'United States of America': 'Posters of the United States',
  Uruguay: 'Posters of Uruguay',
  Uzbekistan: 'Posters in Uzbekistan',
  Venezuela: 'Posters of Venezuela',
  Vietnam: 'Posters of Vietnam',
}

/* --------------------------------------------------------------------------
   Cleveland Museum of Art — `culture` values
   -------------------------------------------------------------------------- */

const CMA_CULTURES = {
  // CMA uses the adjective for American and English art (and has far more
  // works under "England" than under "United Kingdom").
  'United States of America': 'American',
  'United Kingdom': 'England',
  Czechia: 'Czech Republic',
  'South Korea': 'Korea',
  'Bosnia and Herz.': 'Bosnia and Herzegovina',
  'Central African Rep.': 'Central African Republic',
  'Dem. Rep. Congo': 'Democratic Republic of the Congo',
  'Dominican Rep.': 'Dominican Republic',
  'Eq. Guinea': 'Equatorial Guinea',
  'W. Sahara': 'Western Sahara',
  Macedonia: 'North Macedonia',
  'S. Sudan': 'South Sudan',
  'Solomon Is.': 'Solomon Islands',
  'Timor-Leste': 'East Timor',
}

/** Countries with no works in the Cleveland open-access collection. */
const CMA_NO_MATCH = new Set(['Falkland Is.', 'Fr. S. Antarctic Lands'])

/* --------------------------------------------------------------------------
   Resolver
   -------------------------------------------------------------------------- */

/**
 * Resolve a canonical country name to each source's place vocabulary.
 *
 * Returns `{ worldwide, aic, met, dr, commons, cma }`:
 *   - `worldwide: true` means no place filter at all (browse the whole world)
 *     and every source receives `null` (no filter).
 *   - For a selected country, a `null` value means that source has no match
 *     for the country (skip it); `aic` uses an empty array for the same idea
 *     for historical reasons.
 */
export function resolveMuseumPlaces(countryName) {
  if (!countryName) {
    return {
      worldwide: true,
      aic: null,
      met: null,
      dr: null,
      commons: null,
      cma: null,
    }
  }
  const alias = PLACE_ALIASES[countryName]
  return {
    worldwide: false,
    aic: alias ? [...alias.aic] : [countryName],
    met: alias ? alias.met : countryName,
    dr: DESIGN_REVIEWED_COUNTRIES[countryName] ?? null,
    commons: COMMONS_POSTER_CATEGORIES[countryName] ?? null,
    cma: CMA_NO_MATCH.has(countryName)
      ? null
      : (CMA_CULTURES[countryName] ?? countryName),
  }
}

/**
 * Curated list of canonical country names queried when building the global
 * heatmap across sources that lack a single bulk-aggregation endpoint.
 * Includes every Design Reviewed country plus major museum collections.
 */
export const HEATMAP_COUNTRY_NAMES = [
  ...new Set([
    ...Object.keys(DESIGN_REVIEWED_COUNTRIES),
    'Iran',
    'Turkey',
    'Ukraine',
    'Ireland',
    'Colombia',
    'Chile',
    'Peru',
    'Thailand',
    'Vietnam',
    'Indonesia',
    'Philippines',
    'Pakistan',
    'Nigeria',
    'Kenya',
    'Algeria',
    'Tunisia',
    'Syria',
    'Lithuania',
    'Slovakia',
    'Slovenia',
    'Croatia',
    'Serbia',
    'Armenia',
    'Georgia',
    'Cuba',
    'Venezuela',
    'Bolivia',
    'Taiwan',
    'Nepal',
    'Myanmar',
  ]),
]
