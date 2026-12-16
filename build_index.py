#!/usr/bin/env python3
"""
Будує компактний індекс пошуку з YML/XML-фіда Хорошопа.

Використання:
    python3 build_index.py ФІД search-index.json [ФІД_СТАТУСІВ]

    Поруч із search-index.json скрипт також кладе:
      accessories.json — сумісне приладдя до кожного інструмента (для кошика і сторінки товару)
      specs.json       — характеристики інструментів зі сторінок сайту (запам'ятовуються,
                         щоразу дочитуються лише нові товари)
    Щоб не читати сайт (наприклад, для швидкої перевірки), задайте NO_SPECS=1.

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
import html as htmllib
import json
import os
import re
import sys
import time
import urllib.request
import xml.etree.ElementTree as ET

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
try:
    import accessories  # noqa: E402  (сумісне приладдя; без цього файлу просто пропускаємо)
except ImportError:
    accessories = None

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

def _clean(fragment: str) -> str:
    return re.sub(r"\s+", " ", htmllib.unescape(re.sub(r"<[^>]+>", " ", fragment))).strip()


def parse_specs(page: str) -> list:
    rows = []
    for row in re.findall(r'<tr[^>]*product-features__row[^>]*>(.*?)</tr>', page, re.S):
        t = re.search(r'product-features__cell-title[^>]*>(.*?)</span>', row, re.S) or re.search(r"<th[^>]*>(.*?)</th>", row, re.S)
        v = re.search(r"<td[^>]*>(.*?)</td>", row, re.S)
        if t and v:
            rows.append([_clean(t.group(1)), _clean(v.group(1))])
    return rows


def update_specs(data: dict, path: str, budget_sec: int = 540) -> dict:
    """Дочитує характеристики нових інструментів. Кеш — specs.json: {id: [час, [[назва, значення], ...]]}."""
    try:
        with open(path, encoding="utf-8") as f:
            cache = json.load(f)
    except (OSError, ValueError):
        cache = {}
    cats = data["cats"]

    def root(c):
        name, n = None, 0
        while c and str(c) in cats and n < 10:
            name, c, n = cats[str(c)][0], cats[str(c)][1], n + 1
        return name

    now = int(time.time())
    tools = [it for it in data["items"] if root(it[3]) == "Інструменти"]
    todo = []
    for it in tools:
        rec = cache.get(str(it[0]))
        if rec is None:
            todo.append((0, it))
        elif not rec[1] and now - rec[0] > 7 * 86400:      # без характеристик — перевіряємо раз на тиждень
            todo.append((1, it))
        elif now - rec[0] > 60 * 86400:                     # решту оновлюємо раз на 2 місяці
            todo.append((2, it))
    todo.sort(key=lambda x: x[0])
    started, done, failed = time.time(), 0, 0
    for _, it in todo:
        if time.time() - started > budget_sec:
            break
        url = data["base"] + str(it[8])
        page = None
        for attempt in range(2):
            try:
                req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (metabo-search-indexer)"})
                with urllib.request.urlopen(req, timeout=30) as r:
                    page = r.read().decode("utf-8", "replace")
                break
            except Exception:
                time.sleep(2)
        if page is None:
            failed += 1
            if failed >= 15 and done == 0:
                print("УВАГА: сайт не віддає сторінки товарів — характеристики не оновлено")
                break
            continue
        rows = parse_specs(page)
        cache[str(it[0])] = [now, rows]     # без характеристик теж запам'ятовуємо: перевіримо за тиждень
        done += 1
        time.sleep(0.3)
    ids = {str(it[0]) for it in tools}
    cache = {k: v for k, v in cache.items() if k in ids}
    left = sum(1 for it in tools if str(it[0]) not in cache)
    print(f"Характеристики: прочитано {done}, не вдалося {failed}, у кеші {len(cache)} з {len(tools)}"
          + (f", ще {left} — наступного запуску" if left else ""))
    with open(path, "w", encoding="utf-8") as f:
        json.dump(cache, f, ensure_ascii=False, separators=(",", ":"))
    return {k: v[1] for k, v in cache.items()}


def build_accessories(data: dict, specs: dict) -> dict:
    by_id = {it[0]: it for it in data["items"]}
    tools, stats = accessories.compute(data["items"], data["cats"], {int(k): v for k, v in specs.items()})
    used = sorted({a for ids in tools.values() for a in ids})
    acc = {}
    for a in used:
        it = by_id[a]
        acc[str(a)] = [it[1], it[2], it[4], it[5], it[6], it[7], it[8]]   # назва, артикул, ціна, стара, статус, фото, slug
    print(f"Приладдя: підібрано для {len(tools)} інструментів, {len(used)} різних товарів")
    return {"v": 1, "base": data["base"], "img": data["img"], "acc": acc, "tools": tools}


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

    # Сумісне приладдя (лише якщо поруч лежить accessories.py)
    if accessories is None:
        return
    out_dir = os.path.dirname(os.path.abspath(sys.argv[2]))
    specs_path = os.path.join(out_dir, "specs.json")
    if os.environ.get("NO_SPECS"):
        try:
            with open(specs_path, encoding="utf-8") as f:
                specs = {k: v[1] for k, v in json.load(f).items()}
        except (OSError, ValueError):
            specs = {}
    else:
        specs = update_specs(data, specs_path)
    acc = build_accessories(data, specs)
    if write_if_changed(os.path.join(out_dir, "accessories.json"), acc, ("acc", "tools")):
        print("accessories.json оновлено")


if __name__ == "__main__":
    main()
