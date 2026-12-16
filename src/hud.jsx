import { createContext, useContext } from 'react'
import { useEditor } from 'tldraw'

export const BoardContext = createContext(null)
export const useBoard = () => useContext(BoardContext)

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
            {new Date(h).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}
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
// Noir toggle + fit + queue. Queue list drops down from here so it's
// anchored to tldraw's top-right instead of floating over the canvas.
export function BoardSharePanel() {
  const ctx = useBoard()
  const editor = useEditor()
  if (!ctx) return null
  const { mode, setMode, queueOpen, setQueueOpen, queue, locate } = ctx

  const fit = () => editor?.zoomToFit({ animation: { duration: 400 } })

  return (
    <div className="board-share">
      <button className="mode-toggle" onClick={() => setMode(mode === 'noir' ? 'day' : 'noir')}>
        {mode === 'noir' ? '☾ noir' : '☀ daylight'}
      </button>
      <button onClick={fit}>fit view</button>
      <button onClick={() => setQueueOpen(!queueOpen)} className={queueOpen ? 'on' : ''}>
        slot-first queue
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
// 96px above it with a z-index hack.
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
  if (!ctx) return null
  const { themes, spotlight, setSpotlight } = ctx
  return (
    <div className="board-spotlight">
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
  )
}
