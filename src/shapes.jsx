import {
  BaseBoxShapeUtil, HTMLContainer, T, useValue,
} from 'tldraw'
import { decks } from './data.js'

// ---------------------------------------------------------------- card shape
// `flipped` stays in the prop schema only so previously persisted docs load;
// the dossier now renders from the editing state (double-click to peek).
export class CardShapeUtil extends BaseBoxShapeUtil {
  static type = 'card'
  static props = {
    w: T.number,
    h: T.number,
    name: T.string,
    image: T.string,
    role: T.string,
    cmc: T.number.optional(),
    price: T.number.optional(),
    purchase: T.number.optional(),
    theme: T.string,
    haul: T.string,
    foil: T.boolean,
    verdict: T.string, // '' | 'ok' | 'warn' | 'bad'
    verdictNote: T.string,
    flipped: T.boolean,
  }

  getDefaultProps() {
    return {
      w: 150, h: 210, name: '', image: '', role: '', cmc: 0,
      price: 0, purchase: 0, theme: '', haul: '', foil: false,
      verdict: '', verdictNote: '', flipped: false,
    }
  }

  // double-click starts editing; CardFace swaps to the dossier while editing
  canEdit() {
    return true
  }

  // Part 2 — cards stay card-shaped: move-only, no stretch/rotate handles.
  // This keeps the 63x88 Magic ratio intact so art never looks cropped.
  canResize() {
    return false
  }

  hideResizeHandles() {
    return true
  }

  hideRotateHandle() {
    return true
  }

  component(shape) {
    return (
      <HTMLContainer style={{ pointerEvents: 'all', cursor: 'grab' }}>
        <CardFace shape={shape} util={this} />
      </HTMLContainer>
    )
  }

  getIndicatorPath(shape) {
    const { w, h } = shape.props
    const p = new Path2D()
    p.roundRect(0, 0, w, h, 8)
    return p
  }
}

function CardFace({ shape, util }) {
  const editing = useValue(
    'editing',
    () => util.editor.getEditingShapeId() === shape.id,
    [shape.id],
  )
  return editing ? <CardBack shape={shape} /> : <CardFront shape={shape} />
}

function verdictBadge(verdict) {
  if (verdict === 'ok') return { cls: 'v-ok', text: '✅' }
  if (verdict === 'warn') return { cls: 'v-warn', text: '⚠️' }
  if (verdict === 'bad') return { cls: 'v-bad', text: '❌' }
  return null
}

function CardFront({ shape }) {
  const p = shape.props
  const v = verdictBadge(p.verdict)
  return (
    <div className="card-face">
      <img src={p.image} alt={p.name} draggable={false} />
      {v && <div className={`card-badge ${v.cls}`}>{v.text}</div>}
      {p.foil && <div className="card-foil">foil</div>}
    </div>
  )
}

function CardBack({ shape }) {
  const p = shape.props
  const v = verdictBadge(p.verdict)
  return (
    <div className="card-face card-dossier">
      <div className="d-name">{p.name}</div>
      <div className="d-meta">
        {p.cmc != null && <span>cmc {p.cmc}</span>}
        {p.price ? <span>${p.price.toFixed(2)}</span> : null}
        {p.purchase ? <span>paid ${p.purchase.toFixed(2)}</span> : null}
      </div>
      <div className="d-role">{p.role}</div>
      {v && <div className={`d-verdict ${v.cls}`}>{p.verdictNote}</div>}
    </div>
  )
}

// ---------------------------------------------------------------- deck shape
export class DeckShapeUtil extends BaseBoxShapeUtil {
  static type = 'deck'
  static props = {
    w: T.number,
    h: T.number,
    key: T.string,
    deckName: T.string,
    commander: T.string,
    portrait: T.string,
    colors: T.arrayOf(T.string).optional(),
    overview: T.string.optional(),
    moxfield: T.string.optional(),
  }

  getDefaultProps() {
    return {
      w: 220, h: 300, key: '', deckName: '', commander: '', portrait: '', colors: [],
      overview: '', moxfield: '',
    }
  }

  // Decks are fixed frames too — movable, but never resizable.
  canResize() {
    return false
  }

  hideResizeHandles() {
    return true
  }

  hideRotateHandle() {
    return true
  }

  component(shape) {
    return (
      <HTMLContainer style={{ pointerEvents: 'none' }}>
        <DeckFace shape={shape} util={this} />
      </HTMLContainer>
    )
  }

  getIndicatorPath(shape) {
    const { w, h } = shape.props
    const p = new Path2D()
    p.roundRect(0, 0, w, h, 12)
    return p
  }
}

// Clicking a commander selects its frame; while selected, a popover beside
// the frame shows the deck's one-sentence overview and its Moxfield link
// (when decks.json has one). The popover is a sibling of .deck-face (which
// clips via overflow:hidden) and re-enables pointer events for the link;
// stopPropagation keeps link clicks from starting a canvas drag.
function DeckFace({ shape, util }) {
  const p = shape.props
  const selected = useValue(
    'deck-selected',
    () => util.editor.getSelectedShapeIds().includes(shape.id),
    [shape.id],
  )
  // Shape HTML scales with canvas zoom, so counter-scale the popover to a
  // constant on-screen size; flip it to the deck's left when the right side
  // would run off the viewport (e.g. a phone tap on a ring deck).
  const zoom = useValue('deck-zoom', () => util.editor.getZoomLevel(), [])
  const placeLeft = useValue('deck-pop-side', () => {
    const b = util.editor.getShapePageBounds(shape.id)
    if (!b) return false
    return util.editor.pageToScreen({ x: b.x + b.w, y: b.y }).x > window.innerWidth - 250
  }, [shape.id])
  const stop = (e) => e.stopPropagation()
  return (
    <>
      <div className="deck-face">
        <img src={p.portrait} alt={p.commander} draggable={false} />
        <div className="deck-scrim">
          <div className="deck-name">{p.deckName}</div>
          <div className="deck-cmdr">{p.commander}</div>
          <div className="deck-pips">
            {(p.colors || []).map((c) => (
              <span key={c} className={`pip pip-${c}`}>{c}</span>
            ))}
          </div>
        </div>
      </div>
      {selected && (p.overview || p.moxfield) && (
        <div
          className="deck-popover"
          onPointerDown={stop}
          style={{
            transform: `scale(${1 / zoom})`,
            transformOrigin: placeLeft ? 'top right' : 'top left',
            left: placeLeft ? undefined : `calc(100% + ${12 / zoom}px)`,
            right: placeLeft ? `calc(100% + ${12 / zoom}px)` : undefined,
          }}
        >
          <div className="deck-pop-name">{p.deckName}</div>
          <div className="deck-pop-cmdr">{p.commander}</div>
          {p.overview && <p className="deck-pop-overview">{p.overview}</p>}
          {p.moxfield && (
            <a
              className="deck-pop-link"
              href={p.moxfield}
              target="_blank"
              rel="noreferrer"
              onPointerDown={stop}
              onClick={stop}
            >
              View deck on Moxfield ↗
            </a>
          )}
        </div>
      )}
    </>
  )
}

// ------------------------------------------------------------- verdict engine
// color-identity legality: card colors must be a subset of the deck's colors
export function isLegal(card, deck) {
  return (card.color_identity || []).every((c) => deck.colors.includes(c))
}

// The reports' "cleanest mapping" lists, parsed from the report JSON at load
// time in board.js and stored here as deck-key -> card-name set.
export const fitMap = new Map() // card name -> Set(deck key)

export function registerFit(deckKey, cardName) {
  if (!fitMap.has(cardName)) fitMap.set(cardName, new Set())
  fitMap.get(cardName).add(deckKey)
}

export function verdictFor(card, deck) {
  if (!isLegal(card, deck)) {
    const bad = (card.color_identity || []).filter((c) => !deck.colors.includes(c))
    return {
      verdict: 'bad',
      note: `${card.name} is ${bad.join('') || 'colour-identity'}-illegal in ${deck.deck}`,
    }
  }
  const fits = fitMap.get(card.name)
  if (fits && fits.has(deck.key)) {
    return { verdict: 'ok', note: `${deck.deck} — report's stated home for ${card.name}` }
  }
  return { verdict: 'warn', note: `${deck.deck}: legal, but off-plan` }
}
