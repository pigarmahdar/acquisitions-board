#!/usr/bin/env python3
"""Build data/cards.json + deck/commander images from parsed reports.

Usage: python3 tools/build_cards.py

Pipeline: report JSON -> card inventory (tables + bold bullets + EXTRA prose
cards) -> scry exact lookups (cached in tools/.cache/scry) -> images:
  - 2026-12-13: copied from the Desktop haul folder via its _manifest.json
  - 2026-11-27 + commanders: downloaded with `scry image` (skipped if the
    file already exists, so the script is resumable).

Re-run after tools/parse_reports.py picks up a new report. Purchase prices:
Dec rows come from the ManaBox CSV; Nov rows are only what the report states
(the Nov CSV is gone), so most Nov prices are null.
"""
from __future__ import annotations

import csv
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REPORTS = ROOT / "data" / "reports"
CACHE = ROOT / "tools" / ".cache" / "scry"
CARDS_IMG = ROOT / "public" / "assets" / "cards"
CMDR_IMG = ROOT / "public" / "assets" / "commanders"

DESKTOP_DEC = Path.home() / "Desktop" / "MTG Community Day Haul — Card Images - 13 Dec"
DEC_CSV = Path.home() / "Downloads" / "manabox-scan-2026-12-13.csv"

# Cards that only appear in prose, not in a table or bold bullet:
# report id -> [(name, theme, role)]
EXTRA = {
    "2026-11-27": [
        ("Teferi's Imp", "Morph / phasing", "Phasing — discard out / draw in; cheap blue evasion that doubles as card selection."),
    ],
    "2026-12-13": [
        ("Starfield Vocalist", "Blue answers & taxes", "Trigger doubler on ETB-triggered abilities, warp cost {1}{U}."),
        ("Inevitable Betrayal", "Blue answers & taxes", "Suspend 3, steal a creature — suspend means it is not cast, so it dodges Counterbalance."),
        ("Thought Scour", "Blue answers & taxes", "Mill 2 + draw."),
        ("Shadow Kin", "Blue answers & taxes", "Flash; upkeep each player mills 3, exile a creature from your grave to grow."),
        ("Fade Away", "Blue answers & taxes", "Each creature's controller sacrifices a permanent or pays {1}."),
        ("Inner Sanctum", "Colourless & multicolour satellites", "Cumulative upkeep — pay 2 life or lose it."),
    ],
}

# report id -> {name: purchase_price} where the report states one
KNOWN_PRICES = {
    "2026-11-27": {"Orcrist, Goblin-cleaver": 15.99, "Chamber of Manipulation": 11.99},
}

COMMANDERS = {
    "eluge": "Eluge, the Shoreless Sea",
    "ivy": "Ivy, Gleeful Spellthief",
    "gor": "Gor Muldrak, Amphinologist",
    "sokrates": "Sokrates, Athenian Teacher",
    "mothman": "The Wise Mothman",
    "jared": "Jared Carthalion, True Heir",
    "zedruu": "Zedruu the Greathearted",
    "morophon": "Morophon, the Boundless",
    "tam": "Tam, Mindful First-Year",
    "bumbleflower": "Ms. Bumbleflower",
    "kynaios": "Kynaios and Tiro of Meletis",
    "f4": "Invisible Woman",
}


def scry_lookup(name: str) -> dict | None:
    """Exact-name scry lookup, cached. Returns None if unresolvable."""
    CACHE.mkdir(parents=True, exist_ok=True)
    key = re.sub(r"[^\w-]", "_", name)
    cached = CACHE / f"{key}.json"
    if cached.exists():
        return json.loads(cached.read_text())
    out = subprocess.run(
        ["scry", "name", name, "--exact", "--json"],
        capture_output=True, text=True, timeout=60,
    )
    try:
        data = json.loads(out.stdout)
    except json.JSONDecodeError:
        return None
    data = data if isinstance(data, list) else [data]
    if not data:
        # exact miss: try fuzzy (DFCs, odd punctuation)
        out = subprocess.run(
            ["scry", "fuzzy", name, "--json"],
            capture_output=True, text=True, timeout=60,
        )
        try:
            data = json.loads(out.stdout)
        except json.JSONDecodeError:
            return None
        data = data if isinstance(data, list) else [data]
        if not data:
            return None
    record = data[0]
    cached.write_text(json.dumps(record, indent=1), encoding="utf-8")
    return record


def extract_inventory(report: dict) -> list[dict]:
    """Cards from tables + bold bullets, in report order, with theme + role."""
    items: list[dict] = []
    seen: set[str] = set()

    foils_raw = report["stats"].get("foils_raw") or ""

    def add(name: str, theme: str, role: str, qty: int = 1, foil: bool = False):
        qty_m = re.search(r"×(\d+)", name)
        if qty_m:
            qty = int(qty_m.group(1))
        name = re.sub(r"\s*×\d+$", "", name).strip()
        name = re.sub(r"\s*\(foil\)$", "", name).strip()
        name = re.sub(r"\s*\(PTK\)$", "", name).strip()
        if name and name not in seen:
            seen.add(name)
            items.append({"name": name, "theme": theme, "role": role,
                          "qty": qty, "foil": foil or name.split(",")[0] in foils_raw})

    for sec in report["sections"]:
        theme = re.sub(r"^\d+\. ", "", sec["title"])
        theme = re.sub(r" \(.*\)$", "", theme)
        for block in sec["blocks"]:
            if block["type"] == "heading":
                theme = re.sub(r"^\d+[a-z]?\. ", "", block["text"])
                theme = re.sub(r" \(.*\)$", "", theme)
                continue
            if block["type"] == "table" and block["columns"] and block["columns"][0] == "Card":
                for row in block["rows"]:
                    cell = row["Card"]
                    qty_m = re.search(r"×(\d+)", cell)
                    add(cell, theme,
                        row.get("Effect") or row.get("Angle") or row.get("Role") or "",
                        qty=int(qty_m.group(1)) if qty_m else 1,
                        foil="(foil)" in cell)
            elif block["type"] == "list":
                for text in block["bullets"]:
                    m = re.match(r"\*\*(.+?)\*\* \(([^)]+)\)\s*—\s*(.+)", text)
                    if m:
                        add(m.group(1), theme, f"({m.group(2)}) {m.group(3)}")
    for name, theme, role in EXTRA.get(report["id"], []):
        add(name, theme, role)
    return items


def fetch_image(name: str, out_dir: Path, prefix: str = "") -> str | None:
    out_dir.mkdir(parents=True, exist_ok=True)
    safe = name.replace("/", " - ")
    existing = list(out_dir.glob(f"{prefix}{safe}.*"))
    if existing:
        return existing[0].name
    out = subprocess.run(
        ["scry", "image", name, "--size", "normal", "--out", str(out_dir)],
        capture_output=True, text=True, timeout=120,
    )
    try:
        info = json.loads(out.stdout)
    except json.JSONDecodeError:
        print(f"  !! image failed for {name}: {out.stdout[:120]} {out.stderr[:120]}")
        return None
    if not info.get("saved"):
        print(f"  !! image failed for {name}: {info.get('error')}")
        return None
    saved = Path(info["saved"])
    target = out_dir / f"{prefix}{safe}{saved.suffix}"
    saved.rename(target)
    return target.name


def dec_manifest() -> dict[str, str]:
    """name -> manifest filename for the 13 Dec Desktop folder."""
    manifest = DESKTOP_DEC / "_manifest.json"
    if not manifest.exists():
        return {}
    rows = json.loads(manifest.read_text())
    return {r["name"]: r["file"] for r in rows}


def dec_prices() -> dict[str, list[dict]]:
    """name -> [{set, num, price, foil}] from the 13 Dec ManaBox CSV."""
    prices: dict[str, list[dict]] = {}
    with open(DEC_CSV, encoding="utf-8-sig") as f:
        for row in csv.DictReader(f):
            prices.setdefault(row["Name"], []).append({
                "set": row["Set code"], "num": row["Collector number"],
                "foil": row["Foil"] == "foil",
                "price": float(row["Purchase price"]) if row["Purchase price"] else None,
            })
    return prices


def main() -> None:
    index = json.loads((REPORTS / "index.json").read_text())
    manifest = dec_manifest()
    dprices = dec_prices()

    all_cards: list[dict] = []
    for entry in index:
        rid = entry["id"]
        report = json.loads((REPORTS / f"{rid}.json").read_text())
        inv = extract_inventory(report)
        print(f"{rid}: {len(inv)} unique cards")
        out_dir = CARDS_IMG / rid

        for i, item in enumerate(inv, 1):
            name = item["name"]
            rec = scry_lookup(name)
            if rec is None:
                print(f"  !! unresolved: {name}")
                continue

            card = {
                "name": rec["name"],
                "haul": rid,
                "qty": item["qty"],
                "foil": item["foil"],
                "cmc": rec.get("cmc"),
                "type_line": rec.get("type_line"),
                "colors": rec.get("colors", []),
                "color_identity": rec.get("color_identity", []),
                "oracle_text": rec.get("oracle_text", ""),
                "prices": {
                    "usd": (rec.get("prices") or {}).get("usd"),
                    "usd_foil": (rec.get("prices") or {}).get("usd_foil"),
                },
                "theme": item["theme"],
                "role": item["role"],
                "units": [],
            }

            # purchase price: Dec CSV rows / Nov report statements
            if rid == "2026-12-13":
                for u in dprices.get(name, []):
                    card["units"].append(dict(u))
                if card["units"]:
                    card["purchase_price"] = sum(u["price"] or 0 for u in card["units"])
                else:
                    card["purchase_price"] = None
            else:
                price = KNOWN_PRICES.get(rid, {}).get(name)
                card["purchase_price"] = price

            # image: Desktop manifest for Dec, scry download otherwise
            if rid == "2026-12-13" and name in manifest:
                src = DESKTOP_DEC / manifest[name]
                dst = out_dir / manifest[name]
                out_dir.mkdir(parents=True, exist_ok=True)
                if not dst.exists() and src.exists():
                    shutil.copy(src, dst)
                card["image"] = f"assets/cards/{rid}/{manifest[name]}"
            else:
                fname = fetch_image(name, out_dir, prefix=f"{i:02d} - ")
                card["image"] = f"assets/cards/{rid}/{fname}" if fname else None

            all_cards.append(card)
            print(f"  {i:02d} {name}")

    # commanders
    for key, name in COMMANDERS.items():
        fname = fetch_image(name, CMDR_IMG)
        print(f"commander {key}: {fname}")

    (ROOT / "data" / "cards.json").write_text(
        json.dumps(all_cards, indent=1, ensure_ascii=False), encoding="utf-8")
    print(f"\nwrote data/cards.json ({len(all_cards)} cards)")


if __name__ == "__main__":
    main()
