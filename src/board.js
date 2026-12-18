import { createShapeId, toRichText } from 'tldraw'
import { cards, decks, reports, hauls } from './data.js'
import { registerFit, verdictFor, fitMap } from './shapes.jsx'

const DECK_W = 220
const DECK_H = 300
const CARD_W = 150
const CARD_H = 210

export const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')
const cardsByHaul = (haul) => cards.filter((c) => c.haul === haul)

// ------------------------------------------------------------------ fit maps
// Parse each report's §4 "cleanest mapping" list into fitMap: card name ->
// set of deck keys. Cards listed for a deck are the report's stated homes.
function resolveCard(haulCards, seg) {
  const s = seg.trim().replace(/×\d+\.?$/, '').replace(/\.$/, '').trim()
  const lower = s.toLowerCase()
  const exact = haulCards.find((c) => c.name.toLowerCase() === lower)
  if (exact) return exact.name
  const pre = haulCards.filter((c) => c.name.toLowerCase().startsWith(lower))
  if (pre.length === 1) return pre[0].name
  return null
}

export function parseFitMaps() {
  for (const haul of hauls) {
    const rep = reports[haul]
    const haulCards = cardsByHaul(haul)
    const sec = rep.sections.find((s) => s.title.startsWith('4.'))
    if (!sec) continue
    for (const block of sec.blocks) {
      if (block.type !== 'list') continue
      for (const item of block.numbered) {
        const m = item.match(/^\*\*(.+?)\*\*\s*—\s*(.+)$/)
        if (!m) continue
        const [, deckPart, rest] = m
        const deckNames = deckPart.replace(/\([^)]*\)/g, '').split('/')
        const cardPart = rest.split('. ')[0]
        for (const dn of deckNames) {
          const alias = dn.trim().toLowerCase()
          const deck = decks.find((d) =>
            d.report_alias.some((a) => a.toLowerCase() === alias))
          if (!deck) continue
          for (const seg of cardPart.split(',')) {
            const name = resolveCard(haulCards, seg)
            if (name) registerFit(deck.key, name)
          }
        }
      }
    }
  }
}

// ---------------------------------------------------------------- board setup
function ensure(editor, partial) {
  if (editor.getShape(partial.id)) return false
  editor.createShape(partial)
  return true
}

// radial board: 12 decks on a ring, cards clustered just inside their home
// deck's arc so strings run short and organic instead of long parallels
const CX = 1800
const CY = 1400
const R = 1500

function deckLayout() {
  return decks.map((d, i) => {
    const angle = ((-90 + i * 30) * Math.PI) / 180
    return {
      ...d,
      angle,
      x: CX + R * Math.cos(angle) - DECK_W / 2,
      y: CY + R * Math.sin(angle) - DECK_H / 2,
    }
  })
}

function cardLayout(haul) {
  const layout = deckLayout()
  const cs = cardsByHaul(haul)

  // how many cards call each deck home, for centered fanning
  const homeCount = new Map()
  for (const c of cs) {
    const fitDecks = fitMap.get(c.name)
    const homeKey = fitDecks ? [...fitDecks][0] : null
    if (homeKey) homeCount.set(homeKey, (homeCount.get(homeKey) ?? 0) + 1)
  }

  const slotOf = new Map()
  return cs.map((c) => {
    const fitDecks = fitMap.get(c.name)
    const homeKey = fitDecks ? [...fitDecks][0] : null
    const deck = homeKey ? layout.find((d) => d.key === homeKey) : null
    let angle, radius
    if (deck) {
      const n = homeCount.get(deck.key) ?? 1
      const slot = slotOf.get(deck.key) ?? 0
      slotOf.set(deck.key, slot + 1)
      const step = Math.min(0.075, 0.85 / Math.max(n, 1))
      angle = deck.angle + (slot - (n - 1) / 2) * step + (Math.random() - 0.5) * 0.05
      radius = R - 380 - (slot % 2) * 330 + (Math.random() - 0.5) * 200
    } else {
      angle = Math.random() * Math.PI * 2
      radius = 200 + Math.random() * 520
    }
    return {
      ...c,
      x: CX + radius * Math.cos(angle) - CARD_W / 2,
      y: CY + radius * Math.sin(angle) - CARD_H / 2,
      rotation: (Math.random() - 0.5) * 0.16,
    }
  })
}

function noteTexts(haul) {
  // §5 "Nuances worth surfacing": each bullet opens with a bold lead
  // sentence — that becomes the card title, the rest its body.
  const rep = reports[haul]
  const notes = []
  const sec5 = rep.sections.find((s) => s.title.startsWith('5.'))
  if (sec5) {
    for (const b of sec5.blocks) {
      if (b.type !== 'list') continue
      for (const t of b.bullets) {
        const m = t.match(/^\*\*(.+?)\*\*\s*(.*)$/s)
        const clean = (s) => s.replace(/\*/g, '').trim()
        notes.push(m
          ? { title: clean(m[1]), body: clean(m[2]) }
          : { title: '', body: clean(t) })
      }
    }
  }
  return notes
}

export function setupBoard(editor) {
  parseFitMaps()
  const pages = {}
  for (const haul of hauls) {
    let page = editor.getPages().find((p) => p.name === haul)
    if (!page) {
      editor.createPage({ name: haul })
      page = editor.getPages().find((p) => p.name === haul)
    }
    pages[haul] = page.id
  }

  editor.run(() => {
    for (const haul of hauls) {
      const pageId = pages[haul]
      const layout = deckLayout()
      const pos = {}

      for (const d of layout) {
        const deckId = createShapeId(`deck-${slug(haul)}-${d.key}`)
        const created = ensure(editor, {
          id: deckId,
          type: 'deck',
          parentId: pageId,
          x: d.x, y: d.y,
          props: {
            w: DECK_W, h: DECK_H,
            key: d.key, deckName: d.deck, commander: d.commander,
            portrait: d.portrait,
            colors: d.colors,
            overview: d.overview ?? '',
            moxfield: d.moxfield ?? '',
          },
        })
        // persisted boards keep pre-CDN props: refresh image + overview/link in place
        if (!created) {
          const s = editor.getShape(deckId)
          if (s && (s.props.portrait !== d.portrait || s.props.overview !== (d.overview ?? '') || s.props.moxfield !== (d.moxfield ?? ''))) {
            editor.updateShape({
              id: deckId, type: 'deck',
              props: { portrait: d.portrait, overview: d.overview ?? '', moxfield: d.moxfield ?? '' },
            })
          }
        }
      }

      for (const c of cardLayout(haul)) {
        pos[c.name] = c
        const card = cards.find((x) => x.name === c.name && x.haul === haul)
        const fitDecks = fitMap.get(c.name)
        let verdict = ''
        let note = ''
        if (fitDecks) {
          const deck = decks.find((d) => fitDecks.has(d.key))
          if (deck) {
            verdict = 'ok'
            note = `${deck.deck} — report's stated home for ${c.name}`
          }
        }
        const cardId = createShapeId(`card-${slug(haul)}-${slug(c.name)}`)
        const created = ensure(editor, {
          id: cardId,
          type: 'card',
          parentId: pageId,
          x: c.x, y: c.y, rotation: c.rotation,
          props: {
            w: CARD_W, h: CARD_H,
            name: card.name,
            image: card.image,
            role: card.role,
            cmc: card.cmc ?? 0,
            price: card.prices?.usd ?? 0,
            purchase: card.purchase_price ?? 0,
            theme: card.theme,
            haul: card.haul,
            foil: card.foil,
            verdict,
            verdictNote: note,
            flipped: false,
          },
        })
        // persisted boards keep pre-CDN props: refresh the image url in place
        if (!created) {
          const s = editor.getShape(cardId)
          if (s && s.props.image !== card.image) {
            editor.updateShape({ id: cardId, type: 'card', props: { image: card.image } })
          }
        }
      }

      // pre-slotted red strings for cards with a stated home
      const stringIds = []
      for (const [name, fitDecks] of fitMap.entries()) {
        if (!pos[name]) continue
        const deckKey = [...fitDecks][0]
        const cardId = createShapeId(`card-${slug(haul)}-${slug(name)}`)
        const arrowId = createShapeId(`string-${slug(haul)}-${slug(name)}`)
        const deck = layout.find((d) => d.key === deckKey)
        if (!deck) continue
        stringIds.push(arrowId)
        if (ensure(editor, {
          id: arrowId,
          type: 'arrow',
          parentId: pageId,
          x: pos[name].x + CARD_W / 2,
          y: pos[name].y + CARD_H / 2,
          props: {
            kind: 'arc',
            color: 'red',
            size: 's',
            arrowheadStart: 'none',
            arrowheadEnd: 'none',
            bend: -22,
            start: { x: 0, y: 0 },
            end: { x: deck.x + DECK_W / 2 - pos[name].x - CARD_W / 2, y: deck.y + DECK_H / 2 - pos[name].y - CARD_H / 2 },
          },
          meta: { part: 'string', card: name, haul },
        })) {
          editor.createBinding({
            type: 'arrow', fromId: arrowId, toId: cardId,
            props: { terminal: 'start', normalizedAnchor: { x: 0.5, y: 0.5 }, isExact: false, isPrecise: false },
          })
          editor.createBinding({
            type: 'arrow', fromId: arrowId, toId: createShapeId(`deck-${slug(haul)}-${deckKey}`),
            props: { terminal: 'end', normalizedAnchor: { x: 0.5, y: 0.5 }, isExact: false, isPrecise: false },
          })
        }
      }

      // case notes: report §5 nuance cards, one column to the right of the ring
      const notesX = CX + R + 700
      let noteY = CY - 700
      ensure(editor, {
        id: createShapeId(`notelabel-${slug(haul)}`),
        type: 'text',
        parentId: pageId,
        x: notesX,
        y: noteY,
        props: {
          richText: toRichText('Case notes — report §5, “Nuances worth surfacing”'),
          color: 'grey',
          size: 'm',
          w: 520,
          font: 'sans',
          textAlign: 'start',
        },
        meta: { part: 'note', haul },
      })
      noteY += 70
      noteTexts(haul).forEach((n, i) => {
        const text = n.title ? `${n.title}\n${n.body}` : n.body
        const lines = Math.ceil(n.title.length / 36) + Math.ceil(n.body.length / 50) + 2
        const h = 60 + lines * 26
        ensure(editor, {
          id: createShapeId(`note-${slug(haul)}-${i}`),
          type: 'geo',
          parentId: pageId,
          x: notesX,
          y: noteY,
          props: {
            geo: 'rectangle',
            w: 520,
            h,
            richText: toRichText(text),
            color: 'yellow',
            fill: 'semi',
            dash: 'solid',
            size: 's',
            font: 'sans',
            align: 'start',
            verticalAlign: 'start',
            labelColor: 'black',
          },
          meta: { part: 'note', haul },
        })
        noteY += h + 44
      })

      // strings belong behind the cards they connect
      if (stringIds.length) editor.sendToBack(stringIds)
    }
  }, { history: 'ignore' })

  return pages
}

// ----------------------------------------------------------- board protection (part 1)
// Safety lock: board furniture can be moved but never deleted.
// Cards + decks are blocked outright; arrows/notes are blocked when they
// carry our meta tag. User doodles (no meta tag) can still be deleted.
// `resetPermit` is the one deliberate exception: resetBoard() flips it so
// the board can tear itself down and rebuild its initial layout.
let resetPermit = false

export function attachBoardProtection(editor) {
  const disposeDelete = editor.sideEffects.registerBeforeDeleteHandler('shape', (shape) => {
    if (resetPermit) return true
    if (shape.type === 'card' || shape.type === 'deck') return false
    if (shape.meta?.part === 'string' || shape.meta?.part === 'note') return false
  })

  // Keep the dragged card on top so it never looks sliced under a deck.
  // Decks come along too, so a selected deck's overview popover (rendered
  // beside its frame) is not covered by neighbouring cards.
  const handleEvent = (info) => {
    if (info.name !== 'pointer_down') return
    const selected = editor.getSelectedShapeIds()
    const front = selected.filter((id) => {
      const t = editor.getShape(id)?.type
      return t === 'card' || t === 'deck'
    })
    if (front.length) {
      editor.bringToFront(front)
    }
  }
  editor.on('event', handleEvent)

  return () => {
    disposeDelete()
    editor.off('event', handleEvent)
  }
}

// ----------------------------------------------------------- verdict listener
let disposeVerdict = null

export function attachVerdictListener(editor) {
  disposeVerdict?.() // never stack two listeners (hot reload / board reset)
  const lastGood = new Map() // shape id -> {x, y}
  const bounced = new Set() // shape ids whose next change is our own bounce
  for (const s of editor.getCurrentPageShapes()) {
    if (s.type === 'card') lastGood.set(s.id, { x: s.x, y: s.y })
  }

  function verdictAt(shape) {
    const cx = shape.x + shape.props.w / 2
    const cy = shape.y + shape.props.h / 2
    return editor.getCurrentPageShapes().find((s) =>
      s.type === 'deck' &&
      cx >= s.x && cx <= s.x + s.props.w &&
      cy >= s.y && cy <= s.y + s.props.h)
  }

  // live feedback while moving: badge only, never fight the drag
  const unlisten = editor.store.listen(({ changes }) => {
    for (const [id, diff] of Object.entries(changes.updated ?? {})) {
      const [prev, next] = diff
      if (next?.typeName !== 'shape' || next.type !== 'card') continue
      if (prev.x === next.x && prev.y === next.y) continue
      if (bounced.delete(id)) continue // our own bounce-back: keep the ❌ visible

      const deckShape = verdictAt(next)
      if (!deckShape) {
        lastGood.set(id, { x: next.x, y: next.y })
        if (next.props.verdict) {
          editor.updateShape({ id, type: 'card', props: { verdict: '', verdictNote: '' } })
        }
        continue
      }
      const card = cards.find((c) => c.name === next.props.name && c.haul === next.props.haul)
      const deck = decks.find((d) => d.key === deckShape.props.key)
      if (!card || !deck) continue
      const res = verdictFor(card, deck)
      if (res.verdict !== 'bad') {
        lastGood.set(id, { x: next.x, y: next.y })
      } else if (!lastGood.has(id)) {
        lastGood.set(id, { x: prev.x, y: prev.y })
      }
      if (res.verdict !== next.props.verdict || res.note !== next.props.verdictNote) {
        editor.updateShape({ id, type: 'card', props: { verdict: res.verdict, verdictNote: res.note } })
      }
    }
  })

  // on release: illegal drops bounce back to the last legal spot
  const onPointerUp = (info) => {
    if (info.name !== 'pointer_up') return
    for (const s of editor.getCurrentPageShapes()) {
      if (s.type !== 'card' || s.props.verdict !== 'bad') continue
      const back = lastGood.get(s.id)
      if (!back || (back.x === s.x && back.y === s.y)) continue
      bounced.add(s.id)
      editor.updateShape({ id: s.id, type: 'card', x: back.x, y: back.y })
    }
  }
  editor.on('event', onPointerUp)

  disposeVerdict = () => {
    try { unlisten?.() } catch { /* already gone */ }
    try { editor.off('event', onPointerUp) } catch { /* already gone */ }
    disposeVerdict = null
  }
  return disposeVerdict
}

// ---------------------------------------------------------------- board reset
// Visitor escape hatch: wipe every shape on every case page and rebuild the
// initial layout via setupBoard (its `ensure` calls recreate what's missing).
// The verdict listener is re-attached afterwards so its lastGood map matches
// the fresh positions instead of the pre-reset ones.
export function resetBoard(editor) {
  resetPermit = true
  try {
    for (const page of [...editor.getPages()]) {
      editor.setCurrentPage(page.id)
      const ids = editor.getCurrentPageShapes().map((s) => s.id)
      if (ids.length) editor.deleteShapes(ids)
    }
  } finally {
    resetPermit = false
  }
  disposeVerdict?.()
  setupBoard(editor)
  attachVerdictListener(editor)
}
