#!/usr/bin/env python3
"""Download Scryfall art-crop images for the 12 commanders.

Usage: python3 tools/fetch_commander_art.py

The deck frames show the illustration window only (art_crop), not the full
card, so they read as portraits at any frame size. Resumable: existing files
are skipped. Art-crop URLs are the normal image URL with /art_crop/ in place
of /normal/ (same Scryfall CDN asset).
"""
from __future__ import annotations

import json
import re
import subprocess
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / "tools" / ".cache" / "scry"
OUT = ROOT / "public" / "assets" / "commanders"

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
    key = re.sub(r"[^\w-]", "_", name)
    cached = CACHE / f"{key}.json"
    if cached.exists():
        return json.loads(cached.read_text())
    out = subprocess.run(["scry", "name", name, "--exact", "--json"],
                         capture_output=True, text=True, timeout=60)
    try:
        data = json.loads(out.stdout)
    except json.JSONDecodeError:
        return None
    data = data if isinstance(data, list) else [data]
    if not data:
        return None
    CACHE.mkdir(parents=True, exist_ok=True)
    cached.write_text(json.dumps(data[0], indent=1), encoding="utf-8")
    return data[0]


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for key, name in COMMANDERS.items():
        target = OUT / f"{name}-art.jpg"
        if target.exists():
            print(f"skip {name}")
            continue
        rec = scry_lookup(name)
        if not rec:
            print(f"!! unresolved: {name}")
            continue
        normal = (rec.get("image_uris") or {}).get("normal")
        if not normal:
            print(f"!! no image_uris: {name}")
            continue
        art_url = normal.replace("/normal/", "/art_crop/")
        with urllib.request.urlopen(art_url, timeout=60) as r:
            target.write_bytes(r.read())
        print(f"saved {target.name} ({target.stat().st_size // 1024} kB)")


if __name__ == "__main__":
    main()
