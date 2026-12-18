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

## Deploying (GitHub Pages)

Repo: https://github.com/pigarmahdar/acquisitions-board (public)
Live: https://pigarmahdar.github.io/acquisitions-board/

Every push to `main` triggers `.github/workflows/deploy.yml`, which builds
with Vite and deploys `dist/` via the official Pages actions. Pages itself
was enabled once with:

```bash
gh api --method POST repos/pigarmahdar/acquisitions-board/pages -f build_type=workflow
```

The workflow injects `VITE_TLDRAW_KEY` from the repo's Actions secrets —
see the license section below; **the live canvas stays blank without it**.

Project sites are served from `/acquisitions-board/`, so production builds
default to that base path (`vite.config.js`). To move to a custom domain:
add `public/CNAME` containing the domain and point DNS at GitHub Pages —
the workflow detects the CNAME file and builds with base `/` automatically.

Manual redeploy: `gh workflow run "Deploy to GitHub Pages" --ref main`.

## Using the board

- **Drag cards anywhere.** Positions persist in your browser (localStorage).
- **Drop a card onto a deck** for a verdict: ✅ the report's stated home ·
  ⚠️ legal but off-plan · ❌ illegal — the card bounces back and keeps the
  reason (e.g. "Boil is R-illegal in Island, Pass").
- **Double-click a card** to peek at its dossier (the report's prose, prices,
  foil status). Click away to close.
- **Click a commander frame** to pop a deck card beside it: a one-sentence
  overview of the deck (`overview` in `data/decks.json`) and, where recorded,
  a **View deck on Moxfield** link (`moxfield` URL). Click away to close.
- **Case switcher** (top bar): 27 Nov 2026 vs 13 Dec 2026. Stats morph with it.
- **Spotlight** (bottom bar): dims everything outside one theme cluster.
- **☾ noir / ☀ daylight** toggle, top right.
- **Search** (bottom bar): fly to any card (opens its dossier) or deck, across
  both cases — no case-switching needed.
- **Case notes** button: flies to the §5 notes column right of the ring
  (excluded from fit view so the board itself stays large).
- **Reset board**: restores the original layout, clearing your drags (asks to
  confirm). **Help** reopens the "How to read this board" legend.

### Deep links

The URL always reflects what you're looking at, so links can be shared from
the website, notes, or socials. **Copy link to this view** (top right) copies
a shareable URL to *this exact view* — not just the homepage: the current
case and spotlight theme, plus the selected (or last-focused) card/deck if
you've flown to one. Opening it lands on the same view; a card link also
opens that card's dossier.

| Param | Values | Notes |
|---|---|---|
| `haul` | `2026-11-27` · `2026-12-13` | omitted for the default case |
| `theme` | e.g. `Lock pieces` | spotlight dimming; case-insensitive |
| `card` | card name or slug, e.g. `Boil`, `boil` | flies there and opens the dossier; implies its haul |
| `deck` | deck key, deck-name slug, or commander slug, e.g. `eluge`, `island-pass` | flies to the deck frame |

Examples: `?haul=2026-12-13&card=Boil` opens Boil's dossier on the Dec board;
`?theme=Lock+pieces` shows only the lock pieces at full opacity.

## Adding a new acquisition report

1. Write `Acquisitions/YYYY-MM-DD Acquisition Report.md` in the vault, same
   shape as the existing ones (`##` sections, `###` theme subsections, markdown
   tables and bullets).
2. `python3 tools/parse_reports.py` — parses the vault reports into
   `data/reports/*.json`.
3. `python3 tools/build_cards.py` — resolves every card via the Scryfall API
   (cached in `tools/.cache/scry`), copies any ManaBox-csv prices, and writes
   `data/cards.json` plus commander `portrait` urls in `data/decks.json`.
   Images are Scryfall CDN urls — nothing is downloaded or committed.
4. New report IDs get picked up from `data/reports/index.json`; add its title
   to `src/data.js` (`hauls`, `haulTitle`) and — if the report has a §4
   "cleanest mapping" list — the board pre-slots it automatically.

New commander or deck: add it to `data/decks.json` and the `COMMANDERS` map in
`tools/build_cards.py`, then run both scripts. The deck frames use Scryfall
**art crops** (the `portrait` url in `decks.json`), so they read as portraits
at any frame size.

If a report mentions cards only in prose (not tables or bold bullets), add
them to `EXTRA` in `tools/build_cards.py`.

## Layout of the data

- `data/cards.json` — per card: scryfall metadata (cmc, colour identity,
  oracle text, prices), purchase price (Dec from the ManaBox CSV; Nov mostly
  null — that CSV no longer exists, only the prices stated in the report),
  theme cluster, report role text, and `image` (Scryfall CDN url — the
  purchased printing for Dec, default printing otherwise).
- `data/decks.json` — the 12 commanders, colours, archetypes, report aliases,
  and `portrait` (Scryfall art-crop CDN url). Optional `overview` (one sentence
  shown on the selected-deck popover) and `moxfield` (deck URL) fields live
  here too and survive `build_cards.py` regeneration, which only rewrites
  `portrait`.
- `data/reports/*.json` — full structured parse of each report.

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

Keys encode the allowed hosts, so request the key for
`pigarmahdar.github.io` (and re-request/update it when a custom domain is
chosen). For GitHub Pages, store the same value as the repo secret
`VITE_TLDRAW_KEY` instead — the deploy workflow reads it at build time.

Without a key the app runs fine on `localhost`/`127.0.0.1` (development
mode), but on a public domain tldraw removes the canvas a few seconds
after load (`tl-license-expired`) — verified against the live Pages
deploy. A hobby license keeps the "made with tldraw" watermark, which is
required by its terms.

## Dev / verification scripts

- `node tools/shot.mjs <url> <out.png>` — screenshot a page (headless Chromium).
- `node tools/shot-interactions.mjs` — walks case switch, spotlight,
  day mode; saves `/tmp/board-i-*.png`.
- `node tools/shot-drag.mjs` — verifies the verdict engine (illegal bounce,
  warn, ok, dossier peek).
- `node tools/shot-deeplinks.mjs` — verifies deep links, search fly-to,
  copy-link contents, board reset, and the intro legend.
- `node tools/shot-mobile.mjs` — mobile audit at phone portrait/small/
  landscape sizes: panel rects, overlap checks, tap interactions.

If the board ever looks stale after pulling data changes, clear the site's
localStorage (the canvas persists positions and replays only *missing* shapes).
