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
  }

  getDefaultProps() {
    return {
      w: 220, h: 300, key: '', deckName: '', commander: '', portrait: '', colors: [],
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
    const p = shape.props
    return (
      <HTMLContainer style={{ pointerEvents: 'none' }}>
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
