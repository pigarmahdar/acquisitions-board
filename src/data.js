import cardsJson from '../data/cards.json'
import decksJson from '../data/decks.json'
import r1127 from '../data/reports/2026-11-27.json'
import r1213 from '../data/reports/2026-12-13.json'

export const cards = cardsJson
export const decks = decksJson
export const reports = { '2026-11-27': r1127, '2026-12-13': r1213 }
export const hauls = ['2026-11-27', '2026-12-13']

export const haulTitle = {
  '2026-11-27': '27 Nov 2026 — Blue Control & Borrowing',
  '2026-12-13': '13 Dec 2026 — Stax & Lock Pieces',
}
