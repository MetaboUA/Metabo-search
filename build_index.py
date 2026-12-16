#!/usr/bin/env python3
"""
Будує компактний індекс пошуку з YML/XML-фіда Хорошопа.

Використання:
    python3 build_index.py feed.xml search-index.json
    python3 build_index.py https://metaboua.com.ua/....xml search-index.json

Формат результату (JSON):
{
  "v": 1,
  "built": "2026-12-16 12:26",
  "base": "https://metaboua.com.ua/",          # префікс посилань на товари
  "img":  "https://metaboua.com.ua/content/images/",  # префікс картинок
  "cats": { "1238": ["Болгарки (кутові шліфмашини)", 1224], ... },
  "items": [ [id, назва, артикул, id_категорії, ціна, стара_ціна|0, в_наявності 1|0, картинка, slug], ... ]
}
"""
import json
import sys
import urllib.request
import xml.etree.ElementTree as ET

BASE = "https://metaboua.com.ua/"
IMG = "https://metaboua.com.ua/content/images/"


def load(src: str) -> bytes:
    if src.startswith("http://") or src.startswith("https://"):
        req = urllib.request.Request(src, headers={"User-Agent": "metabo-search-indexer"})
        with urllib.request.urlopen(req, timeout=120) as r:
            return r.read()
    with open(src, "rb") as f:
        return f.read()


def num(text):
    if not text:
        return 0
    try:
        v = float(text.replace(",", "."))
        return int(v) if v.is_integer() else round(v, 2)
    except ValueError:
        return 0


def strip(prefix: str, s: str) -> str:
    return s[len(prefix):] if s.startswith(prefix) else s


def build(raw: bytes) -> dict:
    root = ET.fromstring(raw)
    shop = root.find("shop")
    cats = {}
    for c in shop.iter("category"):
        parent = c.get("parentId")
        cats[c.get("id")] = [(c.text or "").strip(), int(parent) if parent else 0]

    items = []
    for o in shop.iter("offer"):
        name = (o.findtext("name") or "").strip()
        if not name:
            continue
        pic = o.findtext("picture") or ""
        url = o.findtext("url") or ""
        items.append([
            int(o.get("id")) if (o.get("id") or "").isdigit() else o.get("id"),
            name,
            (o.findtext("vendorCode") or "").strip(),
            int(o.findtext("categoryId") or 0),
            num(o.findtext("price")),
            num(o.findtext("oldprice")),
            1 if o.get("available") == "true" else 0,
            strip(IMG, pic),
            strip(BASE, url),
        ])

    return {
        "v": 1,
        "built": root.get("date", ""),
        "base": BASE,
        "img": IMG,
        "cats": cats,
        "items": items,
    }


def main():
    if len(sys.argv) != 3:
        print(__doc__)
        sys.exit(1)
    data = build(load(sys.argv[1]))
    with open(sys.argv[2], "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    avail = sum(1 for i in data["items"] if i[6])
    print(f"OK: {len(data['items'])} товарів ({avail} в наявності), {len(data['cats'])} категорій -> {sys.argv[2]}")


if __name__ == "__main__":
    main()
