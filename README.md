# The Board — Curate the Haul

Every acquisition report is a case file, and this board hands you the case:
twelve commander decks on a ring, and the haul's cards jumbled in a pile in
the middle. Nothing is pre-placed and nothing is graded. Drag each card to
the commander you think it belongs to — onto its frame, or fanned around it —
read its dossier, check the deck's overview and full list on Moxfield, and
build the arrangement you believe in. Your board saves in your browser;
**reset board** scatters a fresh jumble whenever you want to start the
argument again.

Built on the [tldraw SDK](https://tldraw.dev) (hobby license — see
*Deploying & license* below).

## Curate the haul

- **Drag cards to commanders.** Park a card on or near a frame to claim it
  belongs there. There are no right answers and no penalties — the pile is
  yours to sort, re-sort, or argue with. Positions persist in your browser.
- **Cards start jumbled in the middle** of the ring, overlapping at random
  angles. Grabbing a buried card brings it to the front.
- **Double-click a card** to peek at its dossier: what the report says the
  card is for, its prices, and foil status. Click away to close.
- **Click a commander frame** to pop a card beside it: a one-sentence
  overview of the deck and a **View deck on Moxfield** link to the full
  deck list. Click away to close.
- **Search** (bottom bar): fly to any card (opens its dossier) or deck,
  across both cases — no case-switching needed.
- **Spotlight** (bottom bar): dims everything outside one theme cluster.
- **Case switcher** (top bar): switch hauls; the stats morph with it.
- **Case notes** button: flies to the report's §5 notes column right of the
  ring (excluded from fit view so the board itself stays large).
- **☾ noir / ☀ daylight** toggle, **fit view**, and **help** (reopens the
  "How to read this board" legend), top right.
- **Reset board** (top right, asks to confirm): decks back on the ring and
  cards re-scattered fresh in the middle, clearing your arrangement.
- On phones the HUD panels pin clear of tldraw's own chrome, tap targets
  grow, and the opening view floors its zoom so the pile opens readable.

### Share a view (deep links)

The URL always reflects what you're looking at, so views can be shared from
the website, notes, or socials. **Copy link to this view** (top right)
copies a shareable URL to *this exact view* — current case, spotlight theme,
and the selected (or last-focused) card/deck. Opening it lands on the same
view; a card link also opens that card's dossier. (Your full card
arrangement lives in your browser, not in the link.)

| Param | Values | Notes |
|---|---|---|
| `haul` | `2026-11-27` · `2026-12-13` | omitted for the default case |
| `theme` | e.g. `Lock pieces` | spotlight dimming; case-insensitive |
| `card` | card name or slug, e.g. `Boil`, `boil` | flies there and opens the dossier; implies its haul |
| `deck` | deck key, deck-name slug, or commander slug, e.g. `eluge`, `island-pass` | flies to the deck frame |

Examples: `?haul=2026-12-13&card=Boil` opens Boil's dossier on the Dec board;
`?theme=Lock+pieces` shows only the lock pieces at full opacity.

---

## How it's built

### Stack

A React + Vite single-page app on the tldraw SDK, deployed as static files
to GitHub Pages. Card and commander images are Scryfall CDN URLs stored in
JSON — no image files are downloaded or committed. Local development needs
no license key; production does (see *Deploying & license*).

### Board model (`src/board.js`, `src/shapes.jsx`)

- **Layout.** Twelve decks sit on a ring (`CX 1800, CY 1400, R 1500`). Cards
  start in a golden-angle spiral around the ring centre — successive cards
  land ~137° apart, so report-order neighbours scatter instead of lining
  up — with spacing scaled to keep the spread's footprint (~430 units
  radius) similar for 33- and 44-card hauls, plus position jitter and
  random rotation. The report's §5 case notes form a column right of the
  ring.
- **Card shapes** are custom tldraw shapes: front face is the card image
  (plus a foil chip); entering the editing state (double-click) swaps in
  the dossier face.
- **Deck shapes** are portrait art-crops with a scrim naming the deck and
  commander. While a deck is selected, a popover beside the frame shows
  its `overview` sentence and Moxfield link. Because shape HTML scales
  with canvas zoom, the popover counter-scales to a constant on-screen
  size and flips to the deck's left near the viewport edge.
- **HUD panels live in tldraw's own slots** (`src/hud.jsx`): top panel
  (title, case switcher, stats), share panel (noir toggle, fit view, case
  notes, copy link, help, reset), and the bottom spotlight/search bar.
  Only navigation tools (select, hand, zoom, laser) are enabled, so the
  board can't be scribbled over by accident.
- **Fit view** frames decks + cards and deliberately excludes the
  case-notes column; on narrow screens it floors the zoom and centres on
  the ring, which is where the pile is.

### State, persistence, and migration

App state (current haul, spotlight theme, focused card/deck, intro card)
lives in `src/App.jsx` and is mirrored into the URL with
`history.replaceState`, which is what makes deep links and
**copy link to this view** work. The canvas itself persists in the browser
(tldraw `persistenceKey`). On load, `setupBoard` creates only *missing*
shapes and refreshes changed props (images, overviews, links) in place —
so data updates land without wiping anyone's arrangement. Boards saved
under an earlier layout that pre-placed cards with connecting strings are
migrated the same way: the old string shapes are stripped on load, card
positions are kept, and only **reset board** re-scatters. (The card schema
keeps `verdict`/`verdictNote` props for the same reason: old saved
documents must still load, even though verdicts themselves are gone.)

Board furniture is delete-protected (cards, decks, and case notes can't be
removed; the reset wipe is the one deliberate exception), and grabbing a
card or deck brings it to the front so popovers and dragged cards are
never buried.

### Data pipeline

- `tools/parse_reports.py` parses the vault's acquisition-report markdown
  into `data/reports/*.json` (sections, blocks, stats).
- `tools/build_cards.py` inventories each report's card tables and bold
  bullets (plus prose-only cards listed in `EXTRA`), resolves every card
  via the Scryfall API (cached in `tools/.cache/scry`), and writes
  `data/cards.json`: per-card Scryfall metadata (cmc, colour identity,
  oracle text, prices), theme, report role text, purchase price (Dec haul
  from the ManaBox CSV; Nov from prices stated in the report), and the
  Scryfall CDN `image` (the purchased printing for Dec). It also writes
  commander `portrait` (art-crop) URLs into `data/decks.json`.
- `data/decks.json` holds the 12 commanders: colours, archetypes, report
  aliases, portraits, and per-deck `overview` + `moxfield` fields. Those
  fields survive regeneration, which only rewrites `portrait`.

### Adding a new acquisition report

1. Write `Acquisitions/YYYY-MM-DD Acquisition Report.md` in the vault, same
   shape as the existing ones (`##` sections, `###` theme subsections,
   markdown tables and bullets).
2. `python3 tools/parse_reports.py` — parses the vault reports into
   `data/reports/*.json`.
3. `python3 tools/build_cards.py` — resolves every card via the Scryfall
   API and rewrites `data/cards.json` / commander portraits.
4. Add the new haul's title to `src/data.js` (`hauls`, `haulTitle`). Its
   cards will jumble into the middle like the others — no placement work.

New commander or deck: add it to `data/decks.json` and the `COMMANDERS`
map in `tools/build_cards.py`, then run both scripts. The deck frames use
Scryfall **art crops** (the `portrait` url), so they read as portraits at
any frame size.

If a report mentions cards only in prose (not tables or bold bullets), add
them to `EXTRA` in `tools/build_cards.py`.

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

## Deploying & license (GitHub Pages)

Repo: https://github.com/pigarmahdar/acquisitions-board (public)
Live: https://pigarmahdar.github.io/acquisitions-board/

Every push to `main` triggers `.github/workflows/deploy.yml`, which builds
with Vite and deploys `dist/` via the official Pages actions. Pages itself
was enabled once with:

```bash
gh api --method POST repos/pigarmahdar/acquisitions-board/pages -f build_type=workflow
```

Project sites are served from `/acquisitions-board/`, so production builds
default to that base path (`vite.config.js`). To move to a custom domain:
add `public/CNAME` containing the domain and point DNS at GitHub Pages —
the workflow detects the CNAME file and builds with base `/` automatically.

Manual redeploy: `gh workflow run "Deploy to GitHub Pages" --ref main`.

The tldraw SDK needs a license key in production. This project is personal /
non-commercial, so request a free **hobby license** at
https://tldraw.dev/community/license and put the key in `.env.local`:

```
VITE_TLDRAW_KEY=your-key-here
```

Keys encode the allowed hosts, so request the key for
`pigarmahdar.github.io` (and re-request/update it when a custom domain is
chosen). For GitHub Pages, store the same value as the repo secret
`VITE_TLDRAW_KEY` instead — the deploy workflow reads it at build time;
**the live canvas stays blank without it**.

Without a key the app runs fine on `localhost`/`127.0.0.1` (development
mode), but on a public domain tldraw removes the canvas a few seconds
after load (`tl-license-expired`) — verified against the live Pages
deploy. A hobby license keeps the "made with tldraw" watermark, which is
required by its terms.

## Dev / verification scripts

- `node tools/shot.mjs <url> <out.png>` — screenshot a page (headless Chromium).
- `node tools/shot-interactions.mjs` — walks case switch, spotlight,
  day mode; saves `/tmp/board-i-*.png`.
- `node tools/shot-drag.mjs` — verifies curatorial dragging (a card dropped
  anywhere stays there, can be dragged away again) and the dossier peek.
- `node tools/shot-deeplinks.mjs` — verifies deep links, search fly-to,
  copy-link contents, board reset re-scatter, and the intro legend.
- `node tools/shot-mobile.mjs` — mobile audit at phone portrait/small/
  landscape sizes: panel rects, overlap checks, tap interactions.

If the board ever looks stale after pulling data changes, clear the site's
localStorage (the canvas persists positions and replays only *missing* shapes).
