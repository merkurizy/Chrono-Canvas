# ChronoCanvas

**A night atlas of world art.** Explore paintings, posters, graphic design and museum objects on an interactive globe or map, then filter them by country and by any span of history — from 3000 BCE to today.

ChronoCanvas is a static, client-side React app. It uses no API keys, no backend and no build-time data snapshots: every result is fetched live in your browser from open, CORS-enabled museum and archive APIs.

## Features

- **Interactive atlas** — a 3D globe (WebGL, Three.js) and a flat vector world map (D3 + TopoJSON) sharing one selection state. Click a country, tab to it, or use the clear control; clicking the ocean or re-clicking clears the selection. The last-used view is remembered, and the app falls back to the 2D map automatically if WebGL is unavailable.
- **Timeline with exact year gaps** — drag the dual-handle slider, click era presets (Renaissance, Modern, etc.), or **type an exact From/To year** in the year fields. Enter years like `1914`–`1918`, or BCE years as `-500` or `500 BCE`; reversed order is swapped automatically and values are clamped to 3000 BCE – 2026 CE.
- **Five live sources in one gallery** — results from the Art Institute of Chicago, The Met, Cleveland Museum of Art, Design Reviewed and Wikimedia Commons are interleaved round-robin so every source gets a turn. Each card shows its source, title, maker, date and place, links to the original page, and shows a quiet placeholder if an image can't load.
- **Graceful degradation** — if one source is down, rate-limited or blocked, the gallery still fills from the others and shows a short notice naming the failed source. A full outage shows an error state with a retry button.
- **Shareable URLs** — country and year span are mirrored to the query string, so any view can be bookmarked or shared.
- **Keyboard, responsive and reduced-motion friendly** — every control is reachable and labelled, layouts adapt to phone widths, and animations respect `prefers-reduced-motion`.

## Sources

| Source | What it contributes | API |
| --- | --- | --- |
| Art Institute of Chicago | Paintings, prints, drawings and more; IIIF images with blurred placeholders | `api.artic.edu` |
| The Metropolitan Museum of Art | Open Access works across all departments | `collectionapi.metmuseum.org` |
| Cleveland Museum of Art | CC0 open-access works (painting, print, poster, drawing, manuscript…) | `openaccess-api.clevelandart.org` |
| Design Reviewed | Graphic design artefacts and posters, with designer and format metadata | `designreviewed.com` (WordPress REST) |
| Wikimedia Commons | Posters by country (bitmap files with dated metadata) | `commons.wikimedia.org/w/api.php` |

Country names are mapped to each source's own vocabulary in `src/services/placeNames.js` (Design Reviewed country terms, Wikimedia Commons "Posters of …" categories, and CMA culture names). Cleveland results are additionally verified so a work is actually attributed to the selected country, not merely made by an artist born there. Wikimedia posters are searched per country; a worldwide search skips Commons because there is no single global poster category.

## Usage

```bash
npm install
npm run dev       # start the Vite dev server (http://localhost:5173)
npm run build     # production build in dist/
npm run preview   # serve the production build locally
npm run lint      # oxlint
```

Requires Node.js 20+ (developed on Node 26).

### URL parameters

| Parameter | Example | Meaning |
| --- | --- | --- |
| `country` | `?country=380` | Numeric country id from the Natural Earth map data in `src/data/worldMap.js` (380 = Italy) |
| `from` | `&from=1914` | Start year; negative values are BCE (`-500` = 500 BCE) |
| `to` | `&to=1918` | End year |

Missing or malformed values fall back to "whole world, all time". Example: `/?country=380&from=1910&to=1913`.

## Project structure

```
src/
  App.jsx                    Page shell (header, Atlas, Timeline, Gallery, footer)
  components/
    Atlas/                   Hero instrument: view toggle, region readout, intro rail
    Globe/                   Three.js 3D globe with country picking and hover
    Map/                     D3-geo SVG world map fallback/view
    Timeline/                Era presets, dual slider, exact year-gap form
    Gallery/                 Source-aware gallery, cards, skeletons, error/warning states
  hooks/
    useFilters.js            Country + exact years state, URL sync, presets
    useArtworks.js           Debounced fetching, pagination, abort handling
  services/
    museums.js               Five-source search engine: normalizers, interleaving,
                             caching, rate-limit retry, warnings
    placeNames.js            Country-name → source-term mappings and resolution
  data/worldMap.js           Canonical country list (Natural Earth names/ids)
  utils/timeline.js          Year↔position math, presets, ticks, formatting
  styles/                    theme.css design tokens + base.css reset/globals
```

## Deployment

`npm run build` produces a fully static site in `dist/` — host it on GitHub Pages, Netlify, Vercel, Cloudflare Pages, or any static file server. No environment variables or server functions are needed. If you host it under a sub-path (e.g. `https://user.github.io/chronocanvas/`), set `base: '/chronocanvas/'` in `vite.config.js`.

## Notes and limitations

- **Design Reviewed bot protection** — the site sits behind a Cloudflare challenge that may reject requests from some networks or automated browsers. When that happens the gallery shows a notice and the other four sources carry the page.
- **Wikimedia rate limits** — bursts of API requests can return HTTP 429. The service fetches at most one page per take and retries once before degrading to a warning.
- **Date ranges** — when a museum only records a work as a range (e.g. `c. 1912–1922`), it is included for any selected gap that overlaps that range. Dates shown on cards are the source's own labels.
- **Hotlinked images** — thumbnails are loaded from each institution's CDN. If a source blocks or fails an image request, the card shows its placeholder rather than a broken image.
- **Design Reviewed / Cleveland CORS cache** — Cleveland's edge cache can store responses without CORS headers for the same URL; the app appends a stable marker to keep its requests separate.

## Credits

Built with [React](https://react.dev), [Vite](https://vite.dev), [Three.js](https://threejs.org), [d3-geo](https://d3js.org), [topojson-client](https://github.com/topojson/topojson-client) and [world-atlas](https://github.com/topojson/world-atlas); icons by [Lucide](https://lucide.dev); fonts Fraunces and DM Sans via Fontsource. Collection data and imagery belong to the respective institutions and are used under their open-access terms.
