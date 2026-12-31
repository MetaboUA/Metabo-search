#!/usr/bin/env python3
"""
Сумісне приладдя для віджетів кошика (metabo-cart.js).

Використання:
    python3 build_accessories.py docs/search-index.json

Бере готовий індекс пошуку (його будує build_index.py) і кладе поруч:
  accessories.json — до кожного інструмента список сумісного приладдя
  specs.json       — кеш характеристик зі сторінок сайту: для інструментів усі,
                     для приладдя лише допустимі оберти. Щогодини дочитуються нові товари,
                     решта оновлюється раз на два місяці.
Правила підбору — у accessories.py.
Щоб не читати сайт (швидка перевірка), задайте NO_SPECS=1.
"""
import html as htmllib
import json
import os
import re
import sys
import time
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import accessories  # noqa: E402

SITE_BLOCKED = False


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
    """Дочитує характеристики зі сторінок товарів. Кеш — specs.json: {id: [час, [[назва, значення], ...]]}.
    Інструменти — усі характеристики; приладдя (в наявності / під замовлення) — лише допустимі оберти."""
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
    accs = [it for it in data["items"] if root(it[3]) == "Приладдя" and it[6]]
    tool_ids = {str(it[0]) for it in tools}
    todo = []
    for it in tools + accs:
        is_tool = str(it[0]) in tool_ids
        rec = cache.get(str(it[0]))
        if rec is None:
            todo.append((0 if is_tool else (1 if accessories and accessories.RISKY_RPM.search(it[1]) else 1.5), it))
        elif is_tool and not rec[1] and now - rec[0] > 7 * 86400:   # інструмент без характеристик — раз на тиждень
            todo.append((2, it))
        elif now - rec[0] > 60 * 86400:                              # решту оновлюємо раз на 2 місяці
            todo.append((3, it))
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
                print("ПОМИЛКА: сайт не віддає сторінки товарів — характеристики не оновлено")
                global SITE_BLOCKED
                SITE_BLOCKED = True
                break
            continue
        rows = parse_specs(page)
        if str(it[0]) not in tool_ids:   # для приладдя зберігаємо лише оберти, щоб файл був малим
            rows = [r for r in rows if re.search(r"обертів|швидкість", r[0], re.I)]
        cache[str(it[0])] = [now, rows]     # без характеристик теж запам'ятовуємо
        done += 1
        time.sleep(0.3)
    ids = tool_ids | {str(it[0]) for it in accs}
    cache = {k: v for k, v in cache.items() if k in ids}
    left_t = sum(1 for it in tools if str(it[0]) not in cache)
    left_a = sum(1 for it in accs if str(it[0]) not in cache)
    print(f"Характеристики: прочитано {done}, не вдалося {failed}; інструментів {len(tools) - left_t} з {len(tools)}, "
          f"приладдя {len(accs) - left_a} з {len(accs)}" + (" (решта — наступними запусками)" if left_t or left_a else ""))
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
    if len(sys.argv) != 2:
        print(__doc__)
        sys.exit(1)
    index_path = sys.argv[1]
    try:
        with open(index_path, encoding="utf-8") as f:
            data = json.load(f)
    except (OSError, ValueError) as e:
        print(f"ПОМИЛКА: не вдалося прочитати індекс пошуку {index_path} ({e})")
        sys.exit(1)
    out_dir = os.path.dirname(os.path.abspath(index_path))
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
    else:
        print("Приладдя без змін")
    if SITE_BLOCKED:
        # приладдя зібрано з тим, що вже є в кеші, але позначаємо запуск помилкою, щоб прийшов лист
        sys.exit(1)


if __name__ == "__main__":
    main()
