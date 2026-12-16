import { useEffect, useMemo, useRef, useState } from 'react'
import { Tldraw, createShapeId } from 'tldraw'
import 'tldraw/tldraw.css'
import './theme.css'
import { cards, decks, reports, hauls, haulTitle } from './data.js'
import { CardShapeUtil, DeckShapeUtil } from './shapes.jsx'
import { setupBoard, attachVerdictListener, attachBoardProtection } from './board.js'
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

export default function App() {
  const editorRef = useRef(null)
  const pagesRef = useRef({})
  const disposeRef = useRef(null)
  const [haul, setHaul] = useState(hauls[0])
  const [mode, setMode] = useState('noir')
  const [spotlight, setSpotlight] = useState(null)
  const [queueOpen, setQueueOpen] = useState(false)

  const rep = reports[haul]
  const stats = rep.stats
  const themes = [...new Set(cards.filter((c) => c.haul === haul).map((c) => c.theme))]

  const onMount = (editor) => {
    editorRef.current = editor
    window.__editor = editor // dev/debug hook
    editor.user.updateUserPreferences({ colorScheme: 'dark' })
    pagesRef.current = setupBoard(editor)
    disposeRef.current = attachBoardProtection(editor)
    attachVerdictListener(editor)
    editor.setCurrentPage(pagesRef.current[hauls[0]])
    editor.zoomToFit({ animation: { duration: 400 } })
    setTimeout(() => editor.zoomToFit({ animation: { duration: 600 } }), 100)
  }

  // cleanup protection listeners on unmount (hot-reload safe)
  useEffect(() => () => disposeRef.current?.(), [],)

  // case switch
  useEffect(() => {
    const editor = editorRef.current
    if (!editor) return
    editor.setCurrentPage(pagesRef.current[haul])
    editor.zoomToFit({ animation: { duration: 500 } })
    setSpotlight(null)
  }, [haul])

  // noir / daylight
  useEffect(() => {
    const editor = editorRef.current
    if (!editor) return
    editor.user.updateUserPreferences({ colorScheme: mode === 'noir' ? 'dark' : 'light' })
    document.body.dataset.mode = mode
  }, [mode])

  // theme spotlight: dim cards that don't match
  useEffect(() => {
    const editor = editorRef.current
    if (!editor) return
    const pageCards = editor.getCurrentPageShapes().filter((s) => s.type === 'card')
    editor.run(() => {
      for (const s of pageCards) {
        const dim = spotlight && s.props.theme !== spotlight
        editor.updateShape({ id: s.id, type: 'card', opacity: dim ? 0.12 : 1 })
      }
    }, { history: 'ignore' })
  }, [spotlight])

  const locate = (needle) => {
    const editor = editorRef.current
    if (!editor) return
    const hit = editor.getCurrentPageShapes().find((s) =>
      s.type === 'card' && s.props.name.toLowerCase().includes(needle.toLowerCase()))
    if (!hit) return
    editor.select(hit.id)
    editor.zoomToBounds(editor.getShapePageBounds(hit), {
      targetZoom: 1,
      inset: 240,
      animation: { duration: 400 },
    })
  }

  const queue = []
  for (const sec of rep.sections) {
    for (const b of sec.blocks) {
      if (b.type === 'list' && sec.title.startsWith('6.')) queue.push(...b.numbered)
    }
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
  }), [haul, stats, mode, spotlight, themes, queue, queueOpen])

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
      </div>
    </div>
  )
}
