import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { useEditor } from 'tldraw'

export const BoardContext = createContext(null)
export const useBoard = () => useContext(BoardContext)

// '2026-11-27' -> '27 Nov'. Parsed manually: new Date('2026-11-27') is UTC
// midnight, so toLocaleDateString west of UTC renders the previous day.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export function formatHaulShort(h) {
  const [, m, d] = h.split('-').map(Number)
  return `${d} ${MONTHS[m - 1]}`
}

// ---------------------------------------------------------- top (was hud-top)
// Lives in tldraw's TopPanel slot (top-center) so it never fights
// the style panel, collapses on mobile, and moves with the layout.
export function BoardTopPanel() {
  const ctx = useBoard()
  if (!ctx) return null
  const { haul, hauls, haulTitle, stats, setHaul } = ctx
  return (
    <div className="board-top">
      <div className="hud-title">
        <span className="mark">◉</span> The Board
        <span className="sub">{haulTitle[haul]}</span>
      </div>
      <nav className="case-switch">
        {hauls.map((h) => (
          <button key={h} className={h === haul ? 'on' : ''} onClick={() => setHaul(h)}>
            {formatHaulShort(h)}
          </button>
        ))}
      </nav>
      <div className="hud-stats">
        <span title="total spend">spent <b>${stats.spend_total}</b></span>
        <span title="median price">median <b>${stats.median}</b></span>
        {stats.average && <span title="average price">avg <b>${stats.average}</b></span>}
        {stats.most_expensive && (
          <span title="most expensive">top <b>{stats.most_expensive.name} ${stats.most_expensive.price}</b></span>
        )}
        {stats.top5_share && <span title="top 5 share of spend">top5 <b>{stats.top5_share}%</b></span>}
      </div>
    </div>
  )
}

// ------------------------------------------------------- share (top-right)
// Noir toggle + fit + queue + deep-link copy + board reset.
// Queue list drops down from here so it's anchored to tldraw's top-right
// instead of floating over the canvas.
export function BoardSharePanel() {
  const ctx = useBoard()
  const editor = useEditor()
  const [copied, setCopied] = useState(false)
  const [confirmReset, setConfirmReset] = useState(false)
  const timersRef = useRef([])
  useEffect(() => () => timersRef.current.forEach(clearTimeout), [])
  if (!ctx) return null
  const {
    haul, hauls, mode, setMode, queueOpen, setQueueOpen, queue, locate,
    spotlight, focusedCard, focusedDeck, fitView, locateNotes, resetBoard,
    showIntro, setShowIntro,
  } = ctx

  const later = (fn, ms) => timersRef.current.push(setTimeout(fn, ms))

  // Deep link to exactly what you're looking at: current case/theme, plus the
  // selected card (or last focused card/deck) if there is one.
  const copyLink = async () => {
    const params = new URLSearchParams(window.location.search)
    if (haul !== hauls[0]) params.set('haul', haul); else params.delete('haul')
    if (spotlight) params.set('theme', spotlight); else params.delete('theme')
    const selected = editor?.getSelectedShapes?.().find((s) => s.type === 'card' || s.type === 'deck')
    const cardName = selected?.type === 'card' ? selected.props.name : focusedCard
    const deckKey = selected?.type === 'deck' ? selected.props.key : focusedDeck
    if (cardName) { params.set('card', cardName); params.delete('deck') }
    else if (deckKey) { params.set('deck', deckKey); params.delete('card') }
    else { params.delete('card'); params.delete('deck') }
    const qs = params.toString()
    const url = `${window.location.origin}${window.location.pathname}${qs ? `?${qs}` : ''}`
    try {
      await navigator.clipboard.writeText(url)
    } catch {
      const ta = document.createElement('textarea')
      ta.value = url
      document.body.appendChild(ta)
      ta.select()
      try { document.execCommand('copy') } catch { /* clipboard unavailable */ }
      ta.remove()
    }
    setCopied(true)
    later(() => setCopied(false), 1800)
  }

  const onResetClick = () => {
    if (!confirmReset) {
      setConfirmReset(true)
      later(() => setConfirmReset(false), 3000)
      return
    }
    setConfirmReset(false)
    resetBoard()
  }

  return (
    <div className="board-share">
      <button className="mode-toggle" onClick={() => setMode(mode === 'noir' ? 'day' : 'noir')}>
        {mode === 'noir' ? '☾ noir' : '☀ daylight'}
      </button>
      <button onClick={fitView}>fit view</button>
      <button onClick={locateNotes} title="Fly to the report's §5 case notes, right of the ring">
        case notes
      </button>
      <button onClick={() => setQueueOpen(!queueOpen)} className={queueOpen ? 'on' : ''}>
        slot-first queue
      </button>
      <button onClick={copyLink} className={copied ? 'on' : ''} title="Copy a link to this case, theme, and card/deck">
        {copied ? 'link copied ✓' : 'copy link'}
      </button>
      <button
        onClick={() => setShowIntro(!showIntro)}
        className={showIntro ? 'on' : ''}
        title="How to read this board"
      >
        ?
      </button>
      <button
        onClick={onResetClick}
        className={confirmReset ? 'danger' : ''}
        title="Restore the board to its original layout (your drags are cleared)"
      >
        {confirmReset ? 'reset — sure?' : 'reset board'}
      </button>
      {queueOpen && (
        <aside className="board-queue">
          <h3>What I would slot first</h3>
          <ol>
            {queue.map((item, i) => {
              const clean = item.replace(/\*\*/g, '')
              const needle = clean.split(/[—→(]/)[0].split(',')[0].trim()
              return (
                <li key={i}>
                  <button onClick={() => locate(needle)}>{clean}</button>
                </li>
              )
            })}
          </ol>
        </aside>
      )}
    </div>
  )
}

// ------------------------------------------------- spotlight (was hud-bottom)
// Lives in tldraw's NavigationPanel slot (bottom row, left of tools)
// so it sits alongside the select/hand toolbar instead of floating
// 96px above it with a z-index hack. Search lives here too: results
// drop upward and fly the camera to a card (opening its dossier) or deck,
// switching case page when the hit belongs to the other haul.
const THEME_LABELS = {
  'Steal & bounce': 'Steal & bounce',
  'Blue answers & taxes': 'Answers & taxes',
  'Copy / mimicry cluster': 'Copy & mimicry',
  'Morph / phasing': 'Morph / phasing',
  'Colourless & multicolour satellites': 'Satellites',
  'Lock pieces': 'Lock pieces',
  'Extra-turn & permission payoffs': 'Extra turns',
  'Six new legends': 'New legends',
}

// Vignette lives in front of the canvas but behind the UI,
// so the lamp-pool look never dims the panels.
export function BoardVignette() {
  return <div className="vignette" />
}

export function BoardSpotlightBar() {
  const ctx = useBoard()
  const [query, setQuery] = useState('')
  if (!ctx) return null
  const { themes, spotlight, setSpotlight, cards, decks, focusCard, focusDeck } = ctx

  const q = query.trim().toLowerCase()
  const cardHits = q
    ? cards
        .filter((c) => c.name.toLowerCase().includes(q) || c.theme.toLowerCase().includes(q))
        .sort((a, b) => {
          const as = a.name.toLowerCase().startsWith(q) ? 0 : 1
          const bs = b.name.toLowerCase().startsWith(q) ? 0 : 1
          return as - bs || a.name.localeCompare(b.name)
        })
        .slice(0, 7)
    : []
  const deckHits = q
    ? decks.filter((d) => d.deck.toLowerCase().includes(q) || d.commander.toLowerCase().includes(q)).slice(0, 3)
    : []

  const pickCard = (c) => { focusCard(c.name, c.haul, { dossier: true }); setQuery('') }
  const pickDeck = (d) => { focusDeck(d.key); setQuery('') }
  const pickFirst = () => {
    if (cardHits[0]) pickCard(cardHits[0])
    else if (deckHits[0]) pickDeck(deckHits[0])
  }

  return (
    <div className="board-spotlight-wrap">
      {q && (
        <div className="search-results" role="listbox" aria-label="Search results">
          {cardHits.length === 0 && deckHits.length === 0 && (
            <div className="search-empty">No cards or decks match “{query.trim()}”</div>
          )}
          {cardHits.map((c) => (
            <button key={`${c.haul}-${c.name}`} onClick={() => pickCard(c)}>
              <span className="sr-name">{c.name}</span>
              <span className="sr-meta">{formatHaulShort(c.haul)} · {THEME_LABELS[c.theme] ?? c.theme}{c.foil ? ' · foil' : ''}</span>
            </button>
          ))}
          {deckHits.map((d) => (
            <button key={d.key} onClick={() => pickDeck(d)}>
              <span className="sr-name">{d.deck}</span>
              <span className="sr-meta">deck · {d.commander}</span>
            </button>
          ))}
        </div>
      )}
      <div className="board-spotlight">
        <div className="board-search">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') pickFirst()
              if (e.key === 'Escape') setQuery('')
            }}
            placeholder="search cards & decks…"
            aria-label="Search cards and decks"
          />
          {query && <button className="search-clear" onClick={() => setQuery('')} aria-label="Clear search">×</button>}
        </div>
        <span className="label">spotlight</span>
        {themes.map((t) => (
          <button
            key={t}
            className={spotlight === t ? 'on' : ''}
            onClick={() => setSpotlight(spotlight === t ? null : t)}
          >
            {THEME_LABELS[t] ?? t}
          </button>
        ))}
        {spotlight && (
          <button className="clear" onClick={() => setSpotlight(null)}>clear</button>
        )}
      </div>
    </div>
  )
}
