import { useEffect, useMemo, useRef, useState } from 'react'
import { Tldraw } from 'tldraw'
import 'tldraw/tldraw.css'
import './theme.css'
import { cards, decks, reports, hauls, haulTitle } from './data.js'
import { CardShapeUtil, DeckShapeUtil } from './shapes.jsx'
import { setupBoard, attachVerdictListener, attachBoardProtection, resetBoard, slug } from './board.js'
import { BoardContext, BoardTopPanel, BoardSharePanel, BoardSpotlightBar, BoardVignette } from './hud.jsx'

// Part 1 — keep only navigation/selection tools.
// Drops eraser, draw, arrow, geo, text, note, etc. so the board
// can't be scribbled over or wiped by accident. Move + zoom stay.
const boardOverrides = {
  tools(_editor, tools) {
    const keep = new Set(['select', 'hand', 'zoom', 'laser'])
    for (const id of Object.keys(tools)) {
      if (!keep.has(id)) delete tools[id]
    }
    return tools
  },
}

const LICENSE_KEY = import.meta.env.VITE_TLDRAW_KEY ?? ''
const INTRO_KEY = 'acquisitions-board-intro-dismissed-v1'

// ---------------------------------------------------------- deep-link helpers
// URLs are the shareable surface: ?haul=2026-12-13&theme=Lock+pieces&card=Boil
// (card/deck also accept slugs: card=boil, deck=island-pass | eluge | <commander>).
function parseLink() {
  const p = new URLSearchParams(window.location.search)
  const cardParam = p.get('card')
  const deckParam = p.get('deck')
  const card = cardParam
    ? cards.find((c) => c.name.toLowerCase() === cardParam.toLowerCase() || slug(c.name) === slug(cardParam))
    : null
  const deck = deckParam
    ? decks.find((d) =>
        d.key.toLowerCase() === deckParam.toLowerCase() ||
        slug(d.deck) === slug(deckParam) ||
        slug(d.commander) === slug(deckParam))
    : null
  const haulParam = p.get('haul')
  const haul = hauls.includes(haulParam) ? haulParam : card ? card.haul : hauls[0]
  const themeParam = p.get('theme')
  const theme = themeParam
    ? [...new Set(cards.filter((c) => c.haul === haul).map((c) => c.theme))]
        .find((t) => t.toLowerCase() === themeParam.toLowerCase()) ?? null
    : null
  return { haul, theme, card, deck }
}

function buildUrl({ haul, theme, cardName, deckKey }) {
  const params = new URLSearchParams(window.location.search)
  if (haul && haul !== hauls[0]) params.set('haul', haul); else params.delete('haul')
  if (theme) params.set('theme', theme); else params.delete('theme')
  if (cardName) params.set('card', cardName); else params.delete('card')
  if (deckKey) params.set('deck', deckKey); else params.delete('deck')
  const qs = params.toString()
  return `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`
}

const introDismissed = () => {
  try { return localStorage.getItem(INTRO_KEY) === '1' } catch { return false }
}
const rememberIntroDismissed = () => {
  try { localStorage.setItem(INTRO_KEY, '1') } catch { /* private mode etc. */ }
}

export default function App() {
  const editorRef = useRef(null)
  const pagesRef = useRef({})
  const disposeRef = useRef(null)
  const pendingFocusRef = useRef(null)

  // initial view comes from the URL (deep link) — parsed once, synchronously,
  // so the first render is already on the right case page.
  const [initialLink] = useState(parseLink)
  const [haul, setHaul] = useState(initialLink.haul)
  const [mode, setMode] = useState('noir')
  const [spotlight, setSpotlight] = useState(initialLink.theme)
  const [queueOpen, setQueueOpen] = useState(false)
  const [focusedCard, setFocusedCard] = useState(initialLink.card?.name ?? null)
  const [focusedDeck, setFocusedDeck] = useState(initialLink.deck?.key ?? null)
  const [showIntro, setShowIntro] = useState(() => !introDismissed() && !initialLink.card && !initialLink.deck)

  const rep = reports[haul]
  const stats = rep.stats
  const themes = [...new Set(cards.filter((c) => c.haul === haul).map((c) => c.theme))]

  // ------------------------------------------------------------- camera moves
  const boundsOf = (shapes) => {
    const editor = editorRef.current
    if (!editor || !shapes.length) return null
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
    for (const s of shapes) {
      const b = editor.getShapePageBounds(s)
      if (!b) continue
      minX = Math.min(minX, b.x); minY = Math.min(minY, b.y)
      maxX = Math.max(maxX, b.x + b.w); maxY = Math.max(maxY, b.y + b.h)
    }
    return Number.isFinite(minX) ? { x: minX, y: minY, w: maxX - minX, h: maxY - minY } : null
  }

  // fit = decks + cards only; the §5 case-notes column sits outside the ring
  // and would otherwise shrink the whole board (use "case notes" to visit it).
  const fitView = () => {
    const editor = editorRef.current
    if (!editor) return
    const shapes = editor.getCurrentPageShapes().filter((s) => s.type === 'card' || s.type === 'deck')
    const bounds = boundsOf(shapes)
    if (bounds) {
      // narrow viewports: fitting the whole 3600px ring shrinks cards to
      // ~13px. shortcut: floor the opening zoom and pan from there; add a
      // guided deck-by-deck tour when mobile needs a structured path.
      // (computed from bounds+viewport: camera.z is stale mid-animation)
      const fitZoom = Math.min(
        window.innerWidth / (bounds.w + 120), window.innerHeight / (bounds.h + 120))
      const minZoom = window.innerWidth < 720 ? 0.35 : 0.22
      if (fitZoom < minZoom) {
        const cx = bounds.x + bounds.w / 2, cy = bounds.y + bounds.h / 2
        editor.zoomToBounds(
          { x: cx - window.innerWidth / (2 * minZoom), y: cy - window.innerHeight / (2 * minZoom), w: window.innerWidth / minZoom, h: window.innerHeight / minZoom },
          { targetZoom: minZoom, inset: 0, animation: { duration: 450 } })
      } else {
        editor.zoomToBounds(bounds, { inset: 60, animation: { duration: 450 } })
      }
    }
    else editor.zoomToFit({ animation: { duration: 450 } })
  }

  const locateNotes = () => {
    const editor = editorRef.current
    if (!editor) return
    const shapes = editor.getCurrentPageShapes().filter((s) => s.meta?.part === 'note')
    const bounds = boundsOf(shapes)
    if (bounds) editor.zoomToBounds(bounds, { inset: 80, animation: { duration: 500 } })
  }

  const locateCardNow = (name, { dossier = false } = {}) => {
    const editor = editorRef.current
    if (!editor) return false
    const hit = editor.getCurrentPageShapes().find(
      (s) => s.type === 'card' && s.props.name.toLowerCase() === name.toLowerCase())
    if (!hit) return false
    editor.select(hit.id)
    editor.zoomToBounds(editor.getShapePageBounds(hit), {
      targetZoom: 1, inset: 240, animation: { duration: 450 },
    })
    if (dossier) editor.setEditingShape(hit.id) // double-click peek, programmatically
    setFocusedCard(hit.props.name)
    setFocusedDeck(null)
    return true
  }

  const locateDeckNow = (key) => {
    const editor = editorRef.current
    if (!editor) return false
    const hit = editor.getCurrentPageShapes().find(
      (s) => s.type === 'deck' && s.props.key === key)
    if (!hit) return false
    editor.select(hit.id)
    editor.zoomToBounds(editor.getShapePageBounds(hit), {
      targetZoom: 0.9, inset: 180, animation: { duration: 450 },
    })
    setFocusedDeck(key)
    setFocusedCard(null)
    return true
  }

  // fly to a card, switching case page first if needed (deferred until the
  // page-switch effect has run; consumed by applyPendingFocus below).
  const focusCard = (name, cardHaul, opts) => {
    const card = cards.find((c) => c.name.toLowerCase() === name.toLowerCase())
    if (!card) return
    if (cardHaul && cardHaul !== haul) {
      pendingFocusRef.current = { type: 'card', name: card.name, dossier: opts?.dossier }
      setHaul(cardHaul)
    } else {
      locateCardNow(card.name, opts)
    }
  }

  // decks exist on every case page, so no haul switch is needed.
  const focusDeck = (key) => {
    if (!decks.some((d) => d.key === key)) return
    if (editorRef.current) locateDeckNow(key)
    else pendingFocusRef.current = { type: 'deck', key }
  }

  const applyPendingFocus = () => {
    const pending = pendingFocusRef.current
    if (!pending) return false
    pendingFocusRef.current = null
    if (pending.type === 'card') return locateCardNow(pending.name, { dossier: pending.dossier })
    return locateDeckNow(pending.key)
  }

  // queue items are prose fragments; find the card they name (existing behaviour)
  const locate = (needle) => {
    const editor = editorRef.current
    if (!editor) return
    const hit = editor.getCurrentPageShapes().find((s) =>
      s.type === 'card' && s.props.name.toLowerCase().includes(needle.toLowerCase()))
    if (hit) focusCard(hit.props.name, haul, { dossier: true })
  }

  // --------------------------------------------------------------- board reset
  const doResetBoard = () => {
    const editor = editorRef.current
    if (!editor) return
    resetBoard(editor)
    setSpotlight(null)
    setFocusedCard(null)
    setFocusedDeck(null)
    setQueueOpen(false)
    editor.setCurrentPage(pagesRef.current[haul])
    setTimeout(fitView, 60)
  }

  const onMount = (editor) => {
    editorRef.current = editor
    window.__editor = editor // dev/debug hook
    editor.user.updateUserPreferences({ colorScheme: 'dark' })
    pagesRef.current = setupBoard(editor)
    disposeRef.current = attachBoardProtection(editor)
    attachVerdictListener(editor)
    editor.setCurrentPage(pagesRef.current[initialLink.haul])
    applySpotlight(initialLink.theme)
    if (initialLink.card) {
      pendingFocusRef.current = { type: 'card', name: initialLink.card.name, dossier: true }
      setTimeout(() => applyPendingFocus(), 150)
    } else if (initialLink.deck) {
      pendingFocusRef.current = { type: 'deck', key: initialLink.deck.key }
      setTimeout(() => applyPendingFocus(), 150)
    } else {
      fitView()
      setTimeout(fitView, 150)
    }
  }

  // cleanup protection listeners on unmount (hot-reload safe)
  useEffect(() => () => disposeRef.current?.(), [])

  // case switch (+ deferred cross-haul focus from search/queue/deep links)
  useEffect(() => {
    const editor = editorRef.current
    if (!editor) return
    editor.setCurrentPage(pagesRef.current[haul])
    if (pendingFocusRef.current) {
      setTimeout(() => applyPendingFocus(), 90)
    } else {
      fitView()
    }
    const nextSpotlight = spotlight && cards.some((c) => c.haul === haul && c.theme === spotlight) ? spotlight : null
    setSpotlight(nextSpotlight)
    applySpotlight(nextSpotlight)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [haul])

  // keep the URL shareable: haul/theme/focused card or deck, without reloads
  useEffect(() => {
    const url = buildUrl({ haul, theme: spotlight, cardName: focusedCard, deckKey: focusedDeck })
    window.history.replaceState(null, '', url)
  }, [haul, spotlight, focusedCard, focusedDeck])

  // noir / daylight
  useEffect(() => {
    const editor = editorRef.current
    if (!editor) return
    editor.user.updateUserPreferences({ colorScheme: mode === 'noir' ? 'dark' : 'light' })
    document.body.dataset.mode = mode
  }, [mode])

  // theme spotlight: dim cards that don't match. Extracted because it must
  // re-apply after board setup (first load) and after every case-page switch,
  // where freshly created shapes start at full opacity.
  const applySpotlight = (value) => {
    const editor = editorRef.current
    if (!editor) return
    const pageCards = editor.getCurrentPageShapes().filter((s) => s.type === 'card')
    editor.run(() => {
      for (const s of pageCards) {
        const dim = value && s.props.theme !== value
        editor.updateShape({ id: s.id, type: 'card', opacity: dim ? 0.12 : 1 })
      }
    }, { history: 'ignore' })
  }

  useEffect(() => { applySpotlight(spotlight) }, [spotlight]) // eslint-disable-line react-hooks/exhaustive-deps

  const queue = []
  for (const sec of rep.sections) {
    for (const b of sec.blocks) {
      if (b.type === 'list' && sec.title.startsWith('6.')) queue.push(...b.numbered)
    }
  }

  const dismissIntro = () => {
    setShowIntro(false)
    rememberIntroDismissed()
  }

  // HUD move-in: panels live inside tldraw so they share layout,
  // get useEditor(), and never need z-index hacks.
  const boardComponents = useMemo(() => ({
    TopPanel: BoardTopPanel,
    SharePanel: BoardSharePanel,
    NavigationPanel: BoardSpotlightBar,
    InFrontOfTheCanvas: BoardVignette,
    MenuPanel: null,
    PageMenu: null,
    StylePanel: null,
    Minimap: null,
  }), [])

  const boardUi = useMemo(() => ({
    haul, hauls, haulTitle, stats, setHaul,
    mode, setMode,
    spotlight, setSpotlight, themes,
    queue, queueOpen, setQueueOpen, locate,
    cards, decks, focusCard, focusDeck, fitView, locateNotes, resetBoard: doResetBoard,
    focusedCard, focusedDeck, showIntro, setShowIntro,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [haul, stats, mode, spotlight, themes, queue, queueOpen, focusedCard, focusedDeck, showIntro])

  return (
    <div className="board-app">
      <div className="canvas-wrap">
        <BoardContext.Provider value={boardUi}>
          <Tldraw
            licenseKey={LICENSE_KEY}
            persistenceKey="acquisitions-board-v3"
            shapeUtils={[CardShapeUtil, DeckShapeUtil]}
            overrides={boardOverrides}
            components={boardComponents}
            onMount={onMount}
          />
        </BoardContext.Provider>
        {showIntro && (
          <aside className="intro-card" aria-label="How to read this board">
            <button className="intro-close" onClick={dismissIntro} aria-label="Dismiss introduction">×</button>
            <h2>How to read this board</h2>
            <p>Every haul is a case file: purchased cards scattered around the twelve decks they were bought for.</p>
            <ul>
              <li><b>Drag a card onto a deck</b> for a verdict — ✅ stated home · ⚠️ legal, off-plan · ❌ illegal (it bounces back).</li>
              <li><b>Double-click a card</b> to peek at its dossier: role, price, foil.</li>
              <li><span className="legend-string" /> Red string = the report’s stated home for that card.</li>
              <li><b>Spotlight</b> (bottom) dims everything outside one theme. Pan right, or use “case notes”, for the report’s nuances.</li>
              <li>Messed up the board? <b>Reset board</b> (top right) restores it.</li>
            </ul>
            <div className="intro-actions">
              <button onClick={() => { dismissIntro(); setQueueOpen(true) }}>Show me the slot-first queue</button>
              <button onClick={dismissIntro}>Got it</button>
            </div>
          </aside>
        )}
      </div>
    </div>
  )
}
