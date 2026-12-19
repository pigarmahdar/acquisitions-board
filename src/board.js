import { createShapeId, toRichText } from 'tldraw'
import { cards, decks, reports, hauls } from './data.js'

const DECK_W = 220
const DECK_H = 300
const CARD_W = 150
const CARD_H = 210

export const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')
const cardsByHaul = (haul) => cards.filter((c) => c.haul === haul)

// ---------------------------------------------------------------- board setup
function ensure(editor, partial) {
  if (editor.getShape(partial.id)) return false
  editor.createShape(partial)
  return true
}

// radial board: 12 decks on a ring; acquisition cards start in one jumbled
// spread in the middle, for visitors to place by commander themselves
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

// Golden-angle (phyllotaxis) spiral: successive cards land ~137° apart, so
// report-order neighbours end up far apart on the board — a jumble, not a
// sorted grid. Spacing is scaled by haul size so the spread's footprint
// (~430 units radius) stays similar for 33- and 44-card hauls; jitter and
// rotation sell the scatter. Cards overlap neighbours modestly, and the
// grab-to-front handler in attachBoardProtection surfaces buried ones.
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5))

function cardLayout(haul) {
  const cs = cardsByHaul(haul)
  const spacing = 430 / Math.sqrt(cs.length)
  return cs.map((c, i) => {
    const r = spacing * Math.sqrt(i + 0.5)
    const a = i * GOLDEN_ANGLE
    return {
      ...c,
      x: CX + r * Math.cos(a) + (Math.random() - 0.5) * 44 - CARD_W / 2,
      y: CY + r * Math.sin(a) + (Math.random() - 0.5) * 44 - CARD_H / 2,
      rotation: (Math.random() - 0.5) * 0.6,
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
  const pages = {}
  for (const haul of hauls) {
    let page = editor.getPages().find((p) => p.name === haul)
    if (!page) {
      editor.createPage({ name: haul })
      page = editor.getPages().find((p) => p.name === haul)
    }
    pages[haul] = page.id
  }

  // Boards saved under the old layout carry pre-placed red strings. Strip
  // them on load but preserve the visitor's card positions — Reset board is
  // what re-scatters the cards. (Board protection is attached after
  // setupBoard in onMount, so deletion is not blocked here; on the reset
  // path every shape has already been wiped, so this is a no-op.)
  for (const haul of hauls) {
    editor.setCurrentPage(pages[haul])
    const strings = editor.getCurrentPageShapes().filter((s) => s.meta?.part === 'string')
    if (strings.length) editor.deleteShapes(strings.map((s) => s.id))
  }

  editor.run(() => {
    for (const haul of hauls) {
      const pageId = pages[haul]
      const layout = deckLayout()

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
        const card = cards.find((x) => x.name === c.name && x.haul === haul)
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
            verdict: '',
            verdictNote: '',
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
    }
  }, { history: 'ignore' })

  return pages
}

// ----------------------------------------------------------- board protection (part 1)
// Safety lock: board furniture can be moved but never deleted.
// Cards + decks are blocked outright; case-note shapes are blocked when
// they carry our meta tag. User doodles (no meta tag) can still be deleted.
// `resetPermit` is the one deliberate exception: resetBoard() flips it so
// the board can tear itself down and rebuild its initial layout.
let resetPermit = false
let sweepPermit = false

export function attachBoardProtection(editor) {
  const disposeDelete = editor.sideEffects.registerBeforeDeleteHandler('shape', (shape) => {
    if (resetPermit || sweepPermit) return true
    if (shape.type === 'card' || shape.type === 'deck') return false
    if (shape.meta?.part === 'note') return false
  })

  // No ghost cards: only setupBoard's deterministic ids may exist. Any other
  // card/deck (Alt-drag clone, paste, etc.) is swept the moment it is created.
  const disposeCreate = editor.sideEffects.registerAfterCreateHandler('shape', (shape) => {
    if (shape.type !== 'card' && shape.type !== 'deck') return
    if (shape.id.startsWith('shape:card-') || shape.id.startsWith('shape:deck-')) return
    sweepPermit = true
    try {
      editor.run(() => editor.deleteShapes([shape.id]), { history: 'ignore' })
    } finally {
      sweepPermit = false
    }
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
    disposeCreate()
    editor.off('event', handleEvent)
  }
}

// ---------------------------------------------------------------- board reset
// Visitor escape hatch: wipe every shape on every case page and rebuild the
// initial layout via setupBoard — decks back on the ring, cards re-scattered
// in a fresh jumble in the middle (setupBoard's `ensure` recreates them).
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
  setupBoard(editor)
}
