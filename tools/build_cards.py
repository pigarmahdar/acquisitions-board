#!/usr/bin/env python3
"""Build data/cards.json + commander portraits in data/decks.json.

Usage: python3 tools/build_cards.py

Pipeline: report JSON -> card inventory (tables + bold bullets + EXTRA prose
cards) -> Scryfall API lookups (cached in tools/.cache/scry) -> images are
Scryfall CDN URLs stored in the JSON (`image`, commander `portrait`); no
image files are downloaded or committed.

Re-run after tools/parse_reports.py picks up a new report. Purchase prices:
Dec rows come from the ManaBox CSV; Nov rows are only what the report states
(the Nov CSV is gone), so most Nov prices are null.
"""
from __future__ import annotations

import csv
import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REPORTS = ROOT / "data" / "reports"
CACHE = ROOT / "tools" / ".cache" / "scry"
UA = {"User-Agent": "acquisitions-board/0.1", "Accept": "application/json"}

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
    """Exact-name Scryfall API lookup (fuzzy fallback), cached. None if unresolvable."""
    CACHE.mkdir(parents=True, exist_ok=True)
    key = re.sub(r"[^\w-]", "_", name)
    cached = CACHE / f"{key}.json"
    if cached.exists():
        return json.loads(cached.read_text())
    for mode in ("exact", "fuzzy"):
        url = f"https://api.scryfall.com/cards/named?{mode}=" + urllib.parse.quote(name)
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
                record = json.loads(r.read())
        except urllib.error.HTTPError:
            continue
        time.sleep(0.12)  # Scryfall etiquette: <=10 req/s
        cached.write_text(json.dumps(record, indent=1), encoding="utf-8")
        return record
    return None


def face_image(rec: dict, size: str) -> str | None:
    """CDN url for a size ('normal'/'art_crop'), first face for DFCs, query stripped."""
    uris = rec.get("image_uris") or ((rec.get("card_faces") or [{}])[0].get("image_uris") or {})
    url = uris.get(size)
    return url.split("?")[0] if url else None


def scry_by_setnum(set_code: str, num: str) -> dict | None:
    """Scryfall record for one printing, cached. None on lookup miss."""
    CACHE.mkdir(parents=True, exist_ok=True)
    key = re.sub(r"[^\w-]", "_", f"setnum_{set_code}_{num}")
    cached = CACHE / f"{key}.json"
    if cached.exists():
        return json.loads(cached.read_text())
    url = f"https://api.scryfall.com/cards/{set_code}/" + urllib.parse.quote(str(num))
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
            record = json.loads(r.read())
    except urllib.error.HTTPError:
        return None
    time.sleep(0.12)  # Scryfall etiquette: <=10 req/s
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
    dprices = dec_prices()

    all_cards: list[dict] = []
    for entry in index:
        rid = entry["id"]
        report = json.loads((REPORTS / f"{rid}.json").read_text())
        inv = extract_inventory(report)
        print(f"{rid}: {len(inv)} unique cards")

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

            # image: purchased printing for Dec (first ManaBox unit's set/num),
            # exact-name default printing otherwise / on lookup miss.
            # shortcut: one printing per card shown; a haul holding the same
            # card in two printings would need per-unit images.
            image_rec = rec
            units = dprices.get(name) or []
            if rid == "2026-12-13" and units and units[0].get("set"):
                bought = scry_by_setnum(units[0]["set"], units[0]["num"])
                if bought:
                    image_rec = bought
            # small art (146×204) is the stored default so fit-view pans stay
            # light; shapes.jsx swaps card faces to /normal/ when zoomed in.
            card["image"] = face_image(image_rec, "small")

            all_cards.append(card)
            print(f"  {i:02d} {name}")

    # commanders: art-crop CDN url into decks.json `portrait` (deck frames
    # show the illustration window only, so they read as portraits)
    decks_path = ROOT / "data" / "decks.json"
    decks = json.loads(decks_path.read_text())
    by_key = {d["key"]: d for d in decks}
    for key, name in COMMANDERS.items():
        rec = scry_lookup(name)
        if rec and key in by_key:
            by_key[key]["portrait"] = face_image(rec, "art_crop")
            print(f"commander {key}: portrait url")
    decks_path.write_text(json.dumps(decks, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")

    (ROOT / "data" / "cards.json").write_text(
        json.dumps(all_cards, indent=1, ensure_ascii=False), encoding="utf-8")
    print(f"\nwrote data/cards.json ({len(all_cards)} cards)")


if __name__ == "__main__":
    main()
