#!/usr/bin/env python3
"""
Будує компактний індекс пошуку з YML/XML-фіда Хорошопа.

Використання:
    python3 build_index.py ФІД search-index.json [ФІД_СТАТУСІВ]

    Сумісне приладдя для кошика збирає окремий скрипт build_accessories.py
    (він бере готовий search-index.json, тож фід читається лише тут).

    ФІД          — YML-фід Хорошопа (Prom): товари, ціни, «є / немає»
    ФІД_СТАТУСІВ — необов'язково: Google Merchant фід Хорошопа, з нього беремо
                   різницю між «В наявності» та «Під замовлення» (preorder)
    Обидва можна задати файлом або посиланням.

Формат результату (JSON):
{
  "v": 1,
  "built": "2026-12-16 12:26",
  "base": "https://metaboua.com.ua/",          # префікс посилань на товари
  "img":  "https://metaboua.com.ua/content/images/",  # префікс картинок
  "cats": { "1238": ["Болгарки (кутові шліфмашини)", 1224], ... },
  "items": [ [id, назва, артикул, id_категорії, ціна, стара_ціна|0, статус, картинка, slug], ... ]
}
Статус: 1 — в наявності, 2 — під замовлення, 0 — немає в наявності.
Фід для Prom розрізняє лише «є» (available="true") і «немає» (available=""), тому «під замовлення»
там рахується як «в наявності». Якщо у фіді є поле <stock>/<presence> (Hotline, Rozetka) або
кількість на складі, скрипт визначить усі три статуси.
}
"""
import json
import os
import re
import sys
import time
import urllib.request
import xml.etree.ElementTree as ET


BASE = "https://metaboua.com.ua/"
IMG = "https://metaboua.com.ua/content/images/"


def load(src: str) -> bytes:
    if src.startswith("http://") or src.startswith("https://"):
        # Хорошоп інколи не віддає фід (перегенерація, перевантаження) — пробуємо кілька разів
        last = None
        for attempt in range(4):
            if attempt:
                time.sleep(30 * attempt)
            try:
                req = urllib.request.Request(src, headers={"User-Agent": "metabo-search-indexer"})
                with urllib.request.urlopen(req, timeout=120) as r:
                    body = r.read()
                if len(body) < 1000:
                    raise ValueError(f"фід підозріло короткий ({len(body)} байт)")
                return body
            except Exception as e:  # noqa: BLE001
                last = e
                print(f"Спроба {attempt + 1}: не вдалося завантажити фід ({e})")
        raise last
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


def status(o) -> int:
    """1 — в наявності, 2 — під замовлення, 0 — немає."""
    for tag in ("stock", "presence", "availability", "stock_status"):
        t = (o.findtext(tag) or "").strip().lower()
        if not t:
            continue
        if "замовл" in t or "заказ" in t or "order" in t or "очіку" in t or "ожида" in t:
            return 2
        if "немає" in t or "нет" in t or "out" in t or "відсут" in t or "отсут" in t:
            return 0
        if "наявн" in t or "налич" in t or "склад" in t or "in stock" in t or t in ("true", "1", "yes"):
            return 1
    for tag in ("quantity_in_stock", "stock_quantity", "quantity"):
        q = o.findtext(tag)
        if q is not None and q.strip():
            try:
                if float(q.replace(",", ".")) > 0:
                    return 1
            except ValueError:
                pass
            return 2 if o.get("available") == "true" else 0
    a = (o.get("available") or "").strip().lower()
    return 1 if a == "true" else 0


def google_statuses(raw: bytes) -> dict:
    """посилання на товар -> 'in stock' | 'preorder' | 'backorder' | 'out of stock'"""
    ns = "{http://base.google.com/ns/1.0}"
    res = {}
    for it in ET.fromstring(raw).iter("item"):
        link = (it.findtext(ns + "link") or "").strip()
        av = (it.findtext(ns + "availability") or "").strip().lower().replace("_", " ")
        if link and av:
            res[link] = av
    return res


def strip(prefix: str, s: str) -> str:
    return s[len(prefix):] if s.startswith(prefix) else s


def build(raw: bytes, gstat: dict = None) -> dict:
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
        url = (o.findtext("url") or "").strip()
        st = status(o)
        # Prom-фід свіжіший і вирішує «є / немає»; Google-фід уточнює «під замовлення»
        if st == 1 and gstat and gstat.get(url) in ("preorder", "backorder"):
            st = 2
        items.append([
            int(o.get("id")) if (o.get("id") or "").isdigit() else o.get("id"),
            name,
            (o.findtext("vendorCode") or "").strip(),
            int(o.findtext("categoryId") or 0),
            num(o.findtext("price")),
            num(o.findtext("oldprice")),
            st,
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


# ---------------------------------------------------------------------------
# Характеристики інструментів зі сторінок товарів (для підбору приладдя)
# ---------------------------------------------------------------------------

def write_if_changed(path: str, obj: dict, keys) -> bool:
    try:
        with open(path, encoding="utf-8") as f:
            old = json.load(f)
        if all(old.get(k) == obj.get(k) for k in keys):
            return False
    except (OSError, ValueError):
        pass
    with open(path, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
    return True


def main():
    if len(sys.argv) not in (3, 4):
        print(__doc__)
        sys.exit(1)
    gstat = None
    if len(sys.argv) == 4 and sys.argv[3].strip():
        try:
            gstat = google_statuses(load(sys.argv[3].strip()))
            print(f"Статуси з Google-фіда: {len(gstat)} товарів")
        except Exception as e:  # фід статусів не критичний — працюємо без нього
            print(f"УВАГА: не вдалося прочитати фід статусів ({e}), «під замовлення» не розрізняємо")
    try:
        data = build(load(sys.argv[1]), gstat)
    except Exception as e:  # noqa: BLE001
        # Чотири спроби не вдались: на сайті лишається попередній індекс,
        # а запуск позначається помилкою, щоб прийшов лист від GitHub
        print(f"ПОМИЛКА: фід товарів недоступний після 4 спроб ({e}). На сайті лишається попередній індекс.")
        sys.exit(1)

    # Якщо товари не змінились — файл не чіпаємо (щоб не робити зайвих комітів)
    if write_if_changed(sys.argv[2], data, ("items", "cats")):
        st = {k: sum(1 for i in data["items"] if i[6] == k) for k in (1, 2, 0)}
        print(f"OK: {len(data['items'])} товарів (в наявності {st[1]}, під замовлення {st[2]}, немає {st[0]}), "
              f"{len(data['cats'])} категорій -> {sys.argv[2]}")
    else:
        print("Без змін — індекс не оновлюю")


if __name__ == "__main__":
    main()
