# The Board — Acquisition Reports as an Interactive Canvas

A FigJam-style infinite canvas where each MTG acquisition report is a case file:
12 commander decks on a ring, cards scattered in clusters near the deck the
report says they belong to, red string showing the connections, and a live
verdict engine that grades any card you drag onto any deck.

Built on the [tldraw SDK](https://tldraw.dev) (hobby license — see below).

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
```

Production build (serves as static files; ES modules need a local server,
double-clicking index.html will not work):

```bash
npm run build
npm run preview    # or: python3 -m http.server -d dist
```

## Using the board

- **Drag cards anywhere.** Positions persist in your browser (localStorage).
- **Drop a card onto a deck** for a verdict: ✅ the report's stated home ·
  ⚠️ legal but off-plan · ❌ illegal — the card bounces back and keeps the
  reason (e.g. "Boil is R-illegal in Island, Pass").
- **Double-click a card** to peek at its dossier (the report's prose, prices,
  foil status). Click away to close.
- **Case switcher** (top bar): 27 Nov 2026 vs 13 Dec 2026. Stats morph with it.
- **Spotlight** (bottom bar): dims everything outside one theme cluster.
- **Slot-first queue**: the report's §6 list; click an item to fly to that card.
- **☾ noir / ☀ daylight** toggle, top right.

## Adding a new acquisition report

1. Write `Acquisitions/YYYY-MM-DD Acquisition Report.md` in the vault, same
   shape as the existing ones (`##` sections, `###` theme subsections, markdown
   tables and bullets).
2. `python3 tools/parse_reports.py` — parses the vault reports into
   `data/reports/*.json`.
3. `python3 tools/build_cards.py` — resolves every card via `scry`, fetches
   images (`scry image`), copies any ManaBox-csv prices, writes
   `data/cards.json`.
4. New report IDs get picked up from `data/reports/index.json`; add its title
   to `src/data.js` (`hauls`, `haulTitle`) and — if the report has a §4
   "cleanest mapping" list — the board pre-slots it automatically.

New commander or deck: add it to `data/decks.json` and the `COMMANDERS` map in
`tools/build_cards.py` + `tools/fetch_commander_art.py`, then run both. The
deck frames use Scryfall **art crops** (`<commander>-art.jpg`), so they read as
portraits at any frame size.

If a report mentions cards only in prose (not tables or bold bullets), add
them to `EXTRA` in `tools/build_cards.py`.

## Layout of the data

- `data/cards.json` — per card: scryfall metadata (cmc, colour identity,
  oracle text, prices), purchase price (Dec from the ManaBox CSV; Nov mostly
  null — that CSV no longer exists, only the prices stated in the report),
  theme cluster, report role text, image path.
- `data/decks.json` — the 12 commanders, colours, archetypes, report aliases.
- `data/reports/*.json` — full structured parse of each report.
- `public/assets/cards/<date>/`, `public/assets/commanders/` — images.

## Verdict rules

- ❌ illegal: the card's colour identity is not a subset of the deck's colours.
- ✅ ok: the deck appears in the report's §4 "cleanest mapping" for that card.
- ⚠️ warn: legal, but the report doesn't map it there.

## tldraw license

The tldraw SDK needs a license key in production. This project is personal /
non-commercial, so request a free **hobby license** at
https://tldraw.dev/community/license and put the key in `.env.local`:

```
VITE_TLDRAW_KEY=your-key-here
```

Without a key the app runs fine in `npm run dev` but shows tldraw's
"Get a license for production" watermark in a built site.

## Dev / verification scripts

- `node tools/shot.mjs <url> <out.png>` — screenshot a page (headless Chromium).
- `node tools/shot-interactions.mjs` — walks case switch, spotlight, queue,
  day mode; saves `/tmp/board-i-*.png`.
- `node tools/shot-drag.mjs` — verifies the verdict engine (illegal bounce,
  warn, ok, dossier peek).

If the board ever looks stale after pulling data changes, clear the site's
localStorage (the canvas persists positions and replays only *missing* shapes).
