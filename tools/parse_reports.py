#!/usr/bin/env python3
"""Parse Acquisition Report markdown files into structured JSON.

Usage: python3 tools/parse_reports.py [--vault <Acquisitions folder>]

Reads every "* Acquisition Report.md" in the vault Acquisitions folder and
writes data/reports/<date>.json. The parser is generic: sections, tables,
bulleted and numbered lists, and card mentions are extracted structurally.
Headline stats (spend, median, ...) are regex-parsed from the bold stats
paragraph; anything unmatched is left null rather than guessed.

Adding a new report: write the markdown in the same shape as the existing
ones, then run this script. New sections are picked up automatically.
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_VAULT = Path.home() / "Documents/Bacon Notes/1. Personal/Magic The Gathering/Acquisitions"
OUT_DIR = ROOT / "data" / "reports"

# ---------------------------------------------------------------- stats regexes
STAT_PATTERNS = {
    "spend_total": [r"\*\*Spend:\*\* \$([\d,]+(?:\.\d+)?)"],
    "spend_note": [r"\*\*Spend:\*\* \$[\d,.]+ total (.+?\))\."],
    "median": [r"[Mm]edian (?:~)?\$([\d,]+(?:\.\d+)?)"],
    "average": r"[Aa]verage \$([\d,]+(?:\.\d+)?)",
    "most_expensive": [r"[Mm]ost expensive: ([^(]+?) \(\$([\d,]+(?:\.\d+)?)\)"],
    "top5_share": [r"[Tt]op 5 purchases = ([\d.]+)% of spend"],
}


def parse_stats(text: str) -> dict:
    stats: dict = {
        "spend_total": None, "spend_note": None, "median": None,
        "average": None, "rarity": {}, "foils_raw": None, "foil_count": 0,
        "most_expensive": None, "top5_share": None,
    }
    m = re.search(STAT_PATTERNS["spend_total"][0], text)
    if m:
        stats["spend_total"] = float(m.group(1).replace(",", ""))
    m = re.search(STAT_PATTERNS["spend_note"][0], text)
    if m:
        note = m.group(1).strip()
        stats["spend_note"] = note if len(note) < 120 else None
    m = re.search(STAT_PATTERNS["median"][0], text)
    if m:
        stats["median"] = float(m.group(1).replace(",", ""))
    m = re.search(STAT_PATTERNS["average"], text)
    if m:
        stats["average"] = float(m.group(1).replace(",", ""))
    for rarity in ("rare", "mythic", "uncommon", "common", "special"):
        rm = re.search(rf"(\d+) {rarity}", text)
        if rm:
            stats["rarity"][rarity] = int(rm.group(1))
    fm = re.search(r"(Two|Three|Four|One|\d+) foil", text)
    if fm:
        words = {"One": 1, "Two": 2, "Three": 3, "Four": 4}
        stats["foil_count"] = words.get(fm.group(1), int(fm.group(1)) if fm.group(1).isdigit() else 0)
        fm2 = re.search(r"foil[s]? \(([^)]+)\)", text)
        if fm2:
            stats["foils_raw"] = fm2.group(1).strip()
    m = re.search(STAT_PATTERNS["most_expensive"][0], text)
    if m:
        stats["most_expensive"] = {"name": m.group(1).strip(), "price": float(m.group(2).replace(",", ""))}
    m = re.search(STAT_PATTERNS["top5_share"][0], text)
    if m:
        stats["top5_share"] = float(m.group(1))
    return stats


# ---------------------------------------------------------------- md structures
def split_table(lines: list[str], start: int) -> tuple[list[dict], list[str], int]:
    """Parse a markdown table starting at lines[start] ('| a | b |').
    Returns (rows as dicts, remaining lines after the table, next index)."""
    header = [c.strip() for c in lines[start].strip().strip("|").split("|")]
    i = start + 2  # skip separator row
    rows = []
    while i < len(lines) and lines[i].strip().startswith("|"):
        cells = [c.strip() for c in lines[i].strip().strip("|").split("|")]
        # pad / trim in case of ragged rows
        while len(cells) < len(header):
            cells.append("")
        rows.append(dict(zip(header, cells)))
        i += 1
    return rows, lines[i:], i


def is_table_sep(line: str) -> bool:
    s = line.strip()
    return s.startswith("|") and set(s) <= set("|-: ") and "-" in s


def parse_lists(lines: list[str]) -> dict:
    """Split a block of lines into bullets / numbered / paragraphs."""
    bullets, numbered, paragraphs = [], [], []
    buf: list[str] = []

    def flush():
        if buf:
            paragraphs.append(" ".join(buf).strip())
            buf.clear()

    for line in lines:
        s = line.strip()
        if not s:
            flush()
            continue
        bm = re.match(r"^[-*] (.+)$", s)
        nm = re.match(r"^\d+\. (.+)$", s)
        if bm:
            flush()
            bullets.append(bm.group(1).strip())
        elif nm:
            flush()
            numbered.append(nm.group(1).strip())
        else:
            buf.append(s)
    flush()
    return {"bullets": bullets, "numbered": numbered, "paragraphs": paragraphs}


def section_blocks(lines: list[str]) -> list[dict]:
    """Group a section's raw lines into typed blocks (table / list / prose)."""
    blocks: list[dict] = []
    i = 0
    prose_buf: list[str] = []

    def flush_prose():
        if prose_buf:
            blocks.append({"type": "prose", "text": " ".join(prose_buf).strip()})
            prose_buf.clear()

    while i < len(lines):
        line = lines[i]
        s = line.strip()
        if s.startswith("### "):
            flush_prose()
            blocks.append({"type": "heading", "text": s[4:].strip()})
            i += 1
            continue
        if s.startswith("|") and i + 1 < len(lines) and is_table_sep(lines[i + 1]):
            flush_prose()
            rows, _, _ = split_table(lines, i)
            cols = list(rows[0].keys()) if rows else []
            blocks.append({"type": "table", "columns": cols, "rows": rows})
            # advance past table
            i += 2
            while i < len(lines) and lines[i].strip().startswith("|"):
                i += 1
            continue
        if re.match(r"^([-*]|\d+\.) ", s):
            flush_prose()
            j = i
            while j < len(lines) and re.match(r"^\s*([-*]|\d+\.) ", lines[j]):
                j += 1
            blocks.append({"type": "list", **parse_lists(lines[i:j])})
            i = j
            continue
        if s:
            prose_buf.append(s)
        i += 1
    flush_prose()
    return blocks


def parse_report(path: Path) -> dict:
    text = path.read_text(encoding="utf-8")
    lines = text.splitlines()

    title_m = re.match(r"# (.+)$", lines[0])
    date_m = re.search(r"(\d{4}-\d{2}-\d{2})", path.stem)

    # source line = first non-header paragraph
    source = ""
    for line in lines[1:]:
        s = line.strip()
        if s.startswith("Source:"):
            source = s[len("Source:"):].strip()
            break

    # stats = first bold Spend paragraph
    stats_text = next((l.strip() for l in lines if l.strip().startswith("**Spend:**")), "")
    stats = parse_stats(stats_text)

    # split into ## sections
    sections = []
    cur = None
    cur_lines: list[str] = []
    verification = ""

    def close():
        nonlocal cur, cur_lines
        if cur:
            sections.append({"title": cur, "blocks": section_blocks(cur_lines)})
        cur, cur_lines = None, []

    for line in lines:
        h2 = re.match(r"^## (.+)$", line)
        if h2:
            close()
            cur = h2.group(1).strip()
            continue
        if cur is not None:
            if line.strip() == "---":
                continue
            fm = re.match(r"^\*(.+)\*$", line.strip())
            if fm:
                verification = fm.group(1).strip()
                continue
            cur_lines.append(line)
    close()

    return {
        "id": date_m.group(1) if date_m else path.stem,
        "title": title_m.group(1).strip() if title_m else path.stem,
        "source": source,
        "stats": stats,
        "sections": sections,
        "verification": verification,
    }


def main() -> None:
    vault = DEFAULT_VAULT
    if "--vault" in sys.argv:
        vault = Path(sys.argv[sys.argv.index("--vault") + 1])
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    reports = sorted(vault.glob("*Acquisition Report.md"))
    if not reports:
        sys.exit(f"no reports found in {vault}")

    index = []
    for path in reports:
        data = parse_report(path)
        out = OUT_DIR / f"{data['id']}.json"
        out.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")
        index.append({"id": data["id"], "title": data["title"],
                      "spend_total": data["stats"]["spend_total"]})
        print(f"wrote {out.relative_to(ROOT)}  ({len(data['sections'])} sections)")

    (OUT_DIR / "index.json").write_text(json.dumps(index, indent=2), encoding="utf-8")
    print(f"index: {[e['id'] for e in index]}")


if __name__ == "__main__":
    main()
