# -*- coding: utf-8 -*-
"""
Підбір сумісного приладдя до інструментів MetaboUA.

Як це працює:
  1. Для кожного інструмента складається «профіль»: діаметр диска болгарки, розмір пильного
     диска, тип патрона (SDS-plus, SDS-max, шестигранник 1/4", квадрат 1/2"), цанга, розмір
     шліфстрічки, опорної тарілки, напруга акумулятора тощо. Дані беруться з характеристик
     на сторінці товару, а якщо їх немає — з назви моделі (W 9-125 → 125 мм).
  2. Для типу інструмента (за категорією) є правила: які категорії приладдя підходять і за
     якою ознакою їх перевіряти. Наприклад, торцювальна пила 216 мм → лише пильні диски 216x30.
  3. Приладдя, якого немає в наявності, не пропонується. Результат — до 12 товарів на інструмент,
     згрупованих за видом (диски, круги, бури...), найкращі — першими.

Модуль не має залежностей, крім стандартної бібліотеки Python.
"""
import re
from collections import defaultdict

# ---------------------------------------------------------------------------
# 1. Профіль інструмента
# ---------------------------------------------------------------------------

def _num(s):
    try:
        return float(str(s).replace(',', '.'))
    except ValueError:
        return None


def _rpm_max(v):
    """«2800 - 11000 /min» → 11000; «11000 об/хв» → 11000."""
    nums = [int(x.replace(' ', '').replace('\u00a0', '')) for x in re.findall(r'\d[\d \u00a0]{2,6}\d', v or '')]
    nums = [n for n in nums if 500 <= n <= 60000]
    return max(nums) if nums else None


RISKY_RPM = re.compile(r'щітк|повстян|губк|полірув|фетр|нетканий абразив', re.I)


def tool_rpm(rows):
    """Найбільші оберти інструмента без навантаження (з характеристик)."""
    best = None
    for k, v in rows or []:
        if re.search(r'обертів холостого ходу|Оберти холостого ходу|Кількість обертів \(холост', k or '', re.I):
            n = _rpm_max(v)
            if n and (best is None or n > best):
                best = n
    return best


def acc_rpm(rows):
    """Допустимі оберти приладдя («Макс. кількість обертів»)."""
    for k, v in rows or []:
        if re.search(r'Макс[^ ]* (кількість )?обертів|Максимальна швидкість обертання|Макс[^ ]* швидкість', k or '', re.I):
            n = _rpm_max(v)
            if n:
                return n
    return None


def profile_from_rows(rows):
    """rows — список [назва характеристики, значення] зі сторінки товару."""
    p = {}
    for k0, v0 in rows or []:
        k = re.sub(r'\s+', ' ', k0 or '').strip()
        v = re.sub(r'\s+', ' ', v0 or '').strip()
        if not k or k.startswith('_'):
            continue
        m = None
        if re.search(r'Шліфувальні диски|Відрізні круги|Діаметр дисків|Чашковий|тарілчастий|Діаметр шліфувального інструменту', k, re.I):
            m = re.search(r'(\d{2,3})', v)
            if m:
                p.setdefault('disc', int(m.group(1)))
            m = re.search(r'\d{2,3}\s*x\s*\d+\s*x\s*(\d+)', v)   # точило: 200 x 25 x 32
            if m:
                p.setdefault('disc_bore', int(m.group(1)))
        elif re.search(r'Діаметр опорного диску|Для опорних дисків', k, re.I):
            m = re.search(r'(\d{2,3})', v)
            if m:
                p.setdefault('pad', int(m.group(1)))
        elif re.search(r'Пилков(ий диск|е полотно)', k, re.I) and re.search(r'\d', v):
            m = re.search(r'(\d{3})\s*(?:x\s*(\d+(?:[.,]\d)?))?', v)
            if m:
                p['blade'] = int(m.group(1))
                if m.group(2):
                    p['bore'] = _num(m.group(2))
        elif re.search(r'^Патрон$|Тип затискання|Шпиндель патрону', k, re.I):
            if re.search(r'SDS-plus', v, re.I): p['chuck'] = 'sds-plus'
            elif re.search(r'SDS-max', v, re.I): p['chuck'] = 'sds-max'
            elif re.search(r'шестигранник 1/4', v, re.I): p['chuck'] = 'hex14'
            elif re.search(r'чотири\S* 1/2', v, re.I): p['drive'] = '1/2'
            elif re.search(r'чотири\S* 3/4', v, re.I): p['drive'] = '3/4'
            elif re.search(r'Starlock|OIS', v, re.I): p['chuck'] = 'starlock'
            elif re.search(r'M\s?14', v, re.I): p['chuck'] = 'm14'
            elif re.search(r'Швидкозатискний|під ключ', v, re.I): p.setdefault('chuck', 'jaw')
        elif re.search(r'^Розмір кріплення', k, re.I):
            d = re.sub(r'[^0-9/]', '', v)
            if d in ('1/2', '3/4', '1', '1/4'):
                p['drive'] = d
        elif re.search(r'Напруга акумуляторного блока', k, re.I):
            m = re.search(r'(\d+(?:[.,]\d)?)', v)
            if m:
                p['volt'] = _num(m.group(1))
                if p['volt'] == 10.8:      # 10,8 В у Metabo — це клас 12 В
                    p['volt'] = 12.0
        elif re.search(r'Отвір цангового', k, re.I):
            m = re.search(r'(\d+)', v)
            if m:
                p['collet'] = int(m.group(1))
        elif re.search(r'Всмоктувальний шланг', k, re.I):
            m = re.search(r'(\d+(?:[.,]\d)?)', v)
            if m:
                p['hose'] = _num(m.group(1))
        elif re.search(r'Ширина шліфувальної стрічки', k, re.I):
            ws = [int(x) for x in re.findall(r'\d+', v)]
            if ws:
                p['belt_w'] = (min(ws), max(ws))
        elif re.search(r'Довжина шліфувальної стрічки', k, re.I):
            m = re.search(r'(\d{3,4})', v)
            if m:
                p['belt_l'] = int(m.group(1))
        elif re.search(r'стрічк', k, re.I) and re.search(r'\d+\s*x\s*\d+', v):
            m = re.search(r'(\d+)\s*x\s*(\d+)', v)
            p.setdefault('belts', []).append((int(m.group(1)), int(m.group(2))))
        elif re.search(r'Довжина пилкової стрічки', k, re.I):
            m = re.search(r'(\d{3,4})', v)
            if m:
                p['bandsaw'] = int(m.group(1))
    return p


def model_of(name):
    """Модель — латинська частина назви до першого українського слова: «KGS 216 M Торцювальна пила» → «KGS 216 M»."""
    m = re.match(r'^\s*((?:[A-Za-z0-9][\w./+-]*\s*)+)', name or '')
    return (m.group(1).strip() if m else '').strip()


def complete_from_name(p, name, kind, cordless=False):
    """Доповнює профіль з назви, якщо характеристик немає."""
    model = model_of(name)
    if kind in ('grinder', 'combo') and 'disc' not in p:
        m = re.search(r'-(\d{3})\b', model) or re.search(r'\b(1[12]5|150|180|230)\b', model)
        if m:
            p['disc'] = int(m.group(1))
    if kind in ('circ_saw', 'mitre_saw', 'table_saw') and 'blade' not in p:
        nums = [int(x) for x in re.findall(r'\b(\d{3})\b', model) if 150 <= int(x) <= 460]
        if nums:
            p['blade'] = nums[-1]
    if kind == 'chainsaw':
        m = re.search(r'\b(\d{2})\s*(?:см)?$', model) or re.search(r'LTX(?: BL)? (\d{2})\b', model)
        if m:
            p['bar'] = int(m.group(1))
    if 'volt' not in p and cordless:
        m = re.search(r'\b(36-18|18|12|36|14\.4)\b', model) or re.search(r'\b(18|12|36)\s*(?:V|В)\b', name)
        if m:
            v = m.group(1)
            p['volt'] = 18.0 if v == '36-18' else float(v)
        elif re.search(r'PowerMaxx', name, re.I):
            p['volt'] = 12.0
    return p


# ---------------------------------------------------------------------------
# 2. Тип інструмента за категорією
# ---------------------------------------------------------------------------

KIND_BY_CATEGORY = [
    (r'Набори інструментів', 'combo'),
    (r'Болгарки', 'grinder'),
    (r'Відрізні пили по металу', 'cutoff_saw'),
    (r'Торцювальні пили', 'mitre_saw'),
    (r'Настільні циркулярні', 'table_saw'),
    (r'Циркулярні пили', 'circ_saw'),
    (r'Лобзики', 'jigsaw'),
    (r'Шабельні пили', 'recip_saw'),
    (r'Ланцюгові пили', 'chainsaw'),
    (r'Стрічкові пили', 'band_saw'),
    (r'Мультитули', 'multitool'),
    (r'Перфоратори|Відбійні молотки', 'hammer'),
    (r'Гайковерти', 'wrench'),
    (r'Акумуляторні ударні дрилі-шуруповерти', 'drill_driver_impact'),
    (r'Акумуляторні дрилі-шуруповерти', 'drill_driver'),
    (r'Шуруповерти для гіпсокартону', 'drywall'),
    (r'Ударні дрилі', 'drill_impact'),
    (r'Дрилі', 'drill'),
    (r'Прямі шліфмашини|Пневматичні шліфмашини', 'die_grinder'),
    (r'Ексцентрикові', 'ecc_sander'),
    (r'Вібраційні та дельта', 'orbital_sander'),
    (r'Стрічкові шліфмашини', 'belt_sander'),
    (r'Полірувальні машини', 'polisher'),
    (r'Шліфмашини для стін і бетону', 'concrete_grinder'),
    (r'Щіткові шліфмашини', 'brush_sander'),
    (r'Акумуляторні шліфмашини', 'cordless_sander'),
    (r'Точила', 'bench_grinder'),
    (r'Рейсмусові|Рубанки|Електрорубанки', 'planer'),
    (r'Пилососи|Стружковідсмоктувачі', 'vacuum'),
    (r'Міксери', 'mixer'),
    (r'Клейові пістолети', 'glue_gun'),
    (r'Степлери|Пневматичні пістолети', 'nailer'),
    (r'Компресори', 'compressor'),
    (r'Пневмоінструмент', 'air_tool'),
    (r'Насоси', 'pump'),
    (r'Штроборізи', 'chaser'),
    (r'Фрезери', 'router'),
    (r'Кущорізи', 'hedge'),
]


def kind_of(cat_path, name):
    # спершу найглибша категорія: «Пили та лобзики > Ланцюгові пили» — це ланцюгова пила, а не лобзик
    for level in reversed(cat_path):
        for rx, kind in KIND_BY_CATEGORY:
            if re.search(rx, level, re.I):
                return _refine(kind, name)
    return 'other'


def _refine(kind, name):
    # акумуляторна шліфмашина може бути прямою (GVB), ексцентриковою (SXA) тощо
    if kind == 'cordless_sander':
        if re.search(r'прямошліф', name, re.I): return 'die_grinder'
        if re.search(r'ексцентрик', name, re.I): return 'ecc_sander'
        if re.search(r'вібрац|дельта', name, re.I): return 'orbital_sander'
        if re.search(r'стрічков', name, re.I): return 'belt_sander'
        if re.search(r'кутов', name, re.I): return 'grinder'
    return kind


# ---------------------------------------------------------------------------
# 3. Приладдя: що можна прочитати з назви
# ---------------------------------------------------------------------------

def acc_info(name):
    n = name.replace('×', 'x').replace('х', 'x')   # кирилична «х» у розмірах
    info = {}
    # діаметр x отвір: 216x30, 125 x 1,0 x 22,23, 230x22,23мм
    m = re.search(r'(?<![\d.,])(\d{2,3})\s*x\s*(\d+(?:[.,]\d+)?)(?:\s*x\s*(\d+(?:[.,]\d+)?))?', n)
    if m:
        info['d'] = int(m.group(1))
        if m.group(3):
            info['bore'] = _num(m.group(3))
            info['t'] = _num(m.group(2))
        else:
            info['bore'] = _num(m.group(2))
    m2 = re.search(r'(?:Ø\s*)?(?<![\d.,x])(\d{2,3})\s*мм', n)
    if m2 and 'd' not in info:
        info['d'] = int(m2.group(1))
    info['ds'] = set(int(x) for x in re.findall(r'(?<![\d.,])(\d{2,3})(?=\s*(?:мм|x|mm|\b))', n))
    info['sds_plus'] = bool(re.search(r'SDS[- ]?plus', n, re.I))
    info['sds_max'] = bool(re.search(r'SDS[- ]?max', n, re.I))
    info['m14'] = bool(re.search(r'\bM\s?14\b|М\s?14', n))
    info['starlock'] = bool(re.search(r'Starlock|OIS', n, re.I))
    info['half'] = bool(re.search(r'1/2\s*["”″\']|1/2"', n))
    info['3q'] = bool(re.search(r'3/4\s*["”″\']', n))
    info['set'] = bool(re.search(r'\bнабір|\bкомплект|\bкасета|\bкоробка|\d+\s*предм', n, re.I))
    m = re.search(r'(\d{1,3})\s*x\s*(\d{3,4})\s*мм', n)
    if m:
        info['belt'] = (int(m.group(1)), int(m.group(2)))
    m = re.search(r'(\d{3,4})\s*x\s*\d+\s*x\s*\d', n)
    if m:
        info['band'] = int(m.group(1))
    m = re.search(r'(\d{2})\s*см', n)
    if m:
        info['cm'] = int(m.group(1))
    m = re.search(r'хвостовик\s*(\d+)\s*мм|/\s*(\d)\s*-\s*MX|x\s*(\d)\s*мм,\s*P', n)
    if m:
        info['shank'] = int(next(g for g in m.groups() if g))
    m = re.search(r'(\d{1,2}(?:[.,]\d)?)\s*(?:–|-)?\s*(?:\d{1,2}\s*)?В\b', n)
    info['volts'] = set(_num(x) for x in re.findall(r'(\d{2}(?:[.,]\d)?)\s*В\b', n))
    if re.search(r'12\s*[–-]\s*18\s*В', n):
        info['volts'] |= {12.0, 14.4, 18.0}
    return info


def mentions(acc_name, model):
    """Чи згадує приладдя саме цю модель (KGS 216, SXE 3125, ASR 35)."""
    toks = model.split()
    if not toks:
        return 0
    fam = toks[0]
    if len(fam) < 2 or not re.match(r'^[A-Za-z]', fam):
        return 0
    num = next((t for t in toks[1:] if re.match(r'^\d', t)), None)
    an = ' ' + re.sub(r'[,;()/]', ' ', acc_name) + ' '
    if num and re.search(r'\b' + re.escape(fam) + r'\s?' + re.escape(num) + r'\b', an, re.I):
        return 2
    if re.search(r'(?<![A-Za-zА-Яа-яІіЇїЄє])' + re.escape(fam) + r'(?![A-Za-zА-Яа-яІіЇїЄє])', an, re.I):
        return 1
    return 0


# ---------------------------------------------------------------------------
# 4. Правила: тип інструмента → категорії приладдя і перевірка сумісності
# ---------------------------------------------------------------------------
# Кожне правило: (регулярка назви категорії приладдя, перевірка(info, profile, accName, model) → бал або None,
#                 вага групи, скільки товарів максимум з цієї групи)

def need_d(key):
    def f(i, p, n, mdl):
        if key not in p:
            return None
        return 1.0 if i.get('d') == p[key] else None
    return f


def disc_bore(i, p, n, mdl):
    """Круги для болгарки: діаметр має збігатися, посадка 22,23 (або без посадки в назві)."""
    if 'disc' not in p:
        return None
    if p['disc'] not in i['ds'] and i.get('d') != p['disc']:
        return None
    if i.get('bore') and not (22 <= i['bore'] <= 22.3) and p['disc'] >= 100:
        return None
    return 1.0


def saw_blade(i, p, n, mdl):
    if 'blade' not in p or i.get('d') != p['blade']:
        return None
    if p.get('bore') and i.get('bore') and abs(i['bore'] - p['bore']) > 0.1:
        return None
    if re.search(r'кільце|перехідн', n, re.I):
        return None
    return 1.0


def grinder_brush(i, p, n, mdl):
    if 'disc' not in p:
        return None
    if i['m14']:
        return 0.9
    if i.get('bore') and 22 <= i['bore'] <= 22.3 and i.get('d', 999) <= p['disc']:
        return 1.0
    return None


def grinder_guard(i, p, n, mdl):
    if 'disc' not in p or p['disc'] not in i['ds']:
        return None
    if not re.search(r'кожух', n, re.I):
        return None
    return 1.0 if mentions(n, mdl) or not re.search(r'[A-Z]{2,}\s?\d', n) else None


def backing_pad_m14(i, p, n, mdl):
    if 'disc' not in p or not i['m14'] or i.get('d') != p['disc']:
        return None
    return 1.0


def sds(kind):
    def f(i, p, n, mdl):
        if p.get('chuck') != kind:
            return None
        ok = i['sds_plus'] if kind == 'sds-plus' else i['sds_max']
        return 1.0 if ok else None
    return f


def jaw_drill_bits(i, p, n, mdl):
    if i['sds_plus'] or i['sds_max']:
        return None
    return 1.2 if i['set'] else 0.8


def bits_hex(i, p, n, mdl):
    if i['half'] or i['3q'] or re.search(r'торцев\w* (ключ|голов)', n, re.I):
        return None
    return 1.2 if i['set'] else 1.0


def sockets(size):
    def f(i, p, n, mdl):
        if p.get('drive') != size:
            return None
        ok = i['half'] if size == '1/2' else i['3q']
        return 1.0 if ok and re.search(r'торцев|головк', n, re.I) else None
    return f


def velcro(i, p, n, mdl):
    d = p.get('pad') or p.get('disc')
    if not d or i.get('d') != d:
        return None
    if re.search(r'опорн|тарілч|проміжн', n, re.I):
        return None
    return 1.0 + 0.3 * (mentions(n, mdl) > 0)


def sander_pad(i, p, n, mdl):
    d = p.get('pad') or p.get('disc')
    if not d or i.get('d') != d or i['m14']:
        return None
    return 1.0 if mentions(n, mdl) else 0.6


def belts(i, p, n, mdl):
    b = i.get('belt')
    if not b:
        return None
    if p.get('belts') and b in p['belts']:
        return 1.0
    if p.get('belt_l') == b[1] and (not p.get('belt_w') or p['belt_w'][0] <= b[0] <= p['belt_w'][1]):
        return 1.0
    return None


def band_blades(i, p, n, mdl):
    if not p.get('bandsaw') or i.get('band') != p['bandsaw']:
        return None
    return 1.0


def chain_parts(i, p, n, mdl):
    if not p.get('bar') or i.get('cm') != p['bar']:
        return None
    return 1.0


def die_bits(i, p, n, mdl):
    c = p.get('collet')
    if not c:
        return None
    if i.get('shank') == c:
        return 1.0
    if re.search(r'(?<![\d,.])' + str(c) + r'\s*мм', n) and re.search(r'хвостов|штифт|фрез', n, re.I):
        return 0.8
    return None


def bench_wheels(i, p, n, mdl):
    if 'disc' not in p or i.get('d') != p['disc']:
        return None
    if p.get('disc_bore') and i.get('bore') and int(i['bore']) != p['disc_bore']:
        return None
    return 1.0


def by_model(min_level=1):
    def f(i, p, n, mdl):
        lvl = mentions(n, mdl)
        return (0.7 + 0.3 * lvl) if lvl >= min_level else None
    return f


def hose_match(i, p, n, mdl):
    lvl = mentions(n, mdl)
    if lvl == 2:
        return 1.0
    # у назві інша модель тієї ж серії («до AS 18 LP C» для AS 20 L) — не підходить
    fam = re.match(r'\s*([A-Za-z]{2,4})', mdl or '')
    if fam and re.search(r'\b' + re.escape(fam.group(1)) + r'\s?\d', n, re.I):
        return None
    if lvl:
        return 0.8
    if p.get('hose') and re.search(r'Ø\s*' + str(int(p['hose'])) + r'\s*мм', n):
        return 0.9
    return None


def vac_bag(i, p, n, mdl):
    """Мішки/фільтри пилососа: точна модель у назві або об'єм бака (ASR 35 → «35/50 л»)."""
    lvl = mentions(n, mdl)
    if lvl == 2:
        return 1.0
    m = re.search(r'\b(\d{2})\b', mdl)
    if not m:
        return None
    vol = m.group(1)
    for grp in re.findall(r'((?:\d{2}\s*/\s*)*\d{2})\s*(?:л|L\b|літр)', n):
        if vol in re.split(r'\s*/\s*', grp):
            # чужа модель у назві (ASR 50 L) — не підходить
            if re.search(r'\b[A-Z]{2,4}\s?\d{2}', n) and lvl == 0:
                return None
            return 0.8
    return None


def polish_pad(i, p, n, mdl):
    """Полірувальні губки/хутро на липучці під опорну тарілку полірувальної машини."""
    d = p.get('pad') or p.get('disc')
    if not d or not i.get('d') or not re.search(r'липуч', n, re.I):
        return None
    return 1.0 if d - 30 <= i['d'] <= d + 5 else None


def any_item(w=1.0, prefer_sets=False):
    def f(i, p, n, mdl):
        return w + (0.3 if prefer_sets and i['set'] else 0)
    return f


def concrete_cup(i, p, n, mdl):
    if 'disc' not in p or (i.get('d') != p['disc'] and p['disc'] not in i['ds']):
        return None
    return 1.0 if re.search(r'чашков', n, re.I) else None


def batteries(i, p, n, mdl):
    v = p.get('volt')
    if not v:
        return None
    if re.search(r'Базовий комплект', n, re.I):
        return 1.2 if v == 18 else None
    if re.search(r'Зарядн', n, re.I):
        return 0.9 if (v in i['volts'] or (v == 18 and not i['volts'])) else None
    if re.search(r'Акумуляторн\w* блок', n, re.I):
        if v in i['volts']:
            return 1.0
    return None


def cutoff_wheels_355(i, p, n, mdl):
    return 1.0 if 355 in i['ds'] and not re.search(r'алмаз', n, re.I) else None


GRINDER = [
    (r'^Відрізні круги', disc_bore, 1.0, 3),
    (r'^Алмазні відрізні', disc_bore, 0.9, 2),
    (r'^Пелюсткові', disc_bore, 0.8, 2),
    (r'^Зачисні', disc_bore, 0.7, 1),
    (r'^Дротяні щітки', grinder_brush, 0.6, 1),
    (r'^Фіброві', need_d('disc'), 0.5, 1),
    (r'^Опорні тарілки', backing_pad_m14, 0.5, 1),
    (r'^Кожухи', grinder_guard, 0.3, 1),
]
RULES = {
    'grinder': GRINDER,
    'cutoff_saw': [(r'^Відрізні круги', cutoff_wheels_355, 1.0, 3)],
    'mitre_saw': [(r'^Пиляльні диски', saw_blade, 1.0, 6)],
    'table_saw': [(r'^Пиляльні диски', saw_blade, 1.0, 6)],
    'circ_saw': [(r'^Пиляльні диски', saw_blade, 1.0, 6), (r'^Напрямні шини', by_model(2), 0.5, 2)],
    'jigsaw': [(r'^Пилки для лобзика', any_item(1.0, prefer_sets=True), 1.0, 6)],
    'recip_saw': [(r'^Полотна для шабельної', any_item(1.0, prefer_sets=True), 1.0, 6)],
    'chainsaw': [(r'^Ланцюги і шини', chain_parts, 1.0, 4)],
    'band_saw': [(r'^Полотна для стрічкових', band_blades, 1.0, 6)],
    'multitool': [(r'^Полотна для мультитула', any_item(1.0, prefer_sets=True), 1.0, 6)],
    'hammer': [
        (r'^Бури SDS-plus', sds('sds-plus'), 1.0, 3),
        (r'^Бури SDS-max', sds('sds-max'), 1.0, 3),
        (r'^Зубила', lambda i, p, n, m: 1.0 if (p.get('chuck') == 'sds-plus' and i['sds_plus']) or (p.get('chuck') == 'sds-max' and i['sds_max']) else None, 0.8, 2),
        (r'^Набори свердел', lambda i, p, n, m: 1.0 if (p.get('chuck') == 'sds-plus' and i['sds_plus']) or (p.get('chuck') == 'sds-max' and i['sds_max']) else None, 0.9, 1),
        (r'^Коронки по бетону', lambda i, p, n, m: 1.0 if not re.search(r'Хвостовик|Перехідник|Центрувальн', n) and ((p.get('chuck') == 'sds-plus' and i['sds_plus']) or (p.get('chuck') == 'sds-max' and i['sds_max'])) else None, 0.5, 1),
    ],
    'drill_driver': [
        (r'^Біти і насадки', bits_hex, 1.0, 3),
        (r'^Набори свердел', jaw_drill_bits, 0.9, 2),
        (r'^Свердла по металу', jaw_drill_bits, 0.7, 1),
        (r'^Свердла по дереву', jaw_drill_bits, 0.6, 1),
    ],
    'drill_driver_impact': [
        (r'^Біти і насадки', bits_hex, 1.0, 3),
        (r'^Набори свердел', jaw_drill_bits, 0.9, 2),
        (r'^Свердла по бетону', jaw_drill_bits, 0.7, 1),
        (r'^Свердла по металу', jaw_drill_bits, 0.6, 1),
    ],
    'drill': [
        (r'^Набори свердел', jaw_drill_bits, 1.0, 2),
        (r'^Свердла по металу', jaw_drill_bits, 0.8, 2),
        (r'^Свердла по дереву', jaw_drill_bits, 0.7, 1),
        (r'^Патрони', lambda i, p, n, m: 0.6 if not (i['sds_plus'] or i['sds_max']) and re.search(r'Futuro', n) else None, 0.4, 1),
    ],
    'drill_impact': [
        (r'^Набори свердел', jaw_drill_bits, 1.0, 2),
        (r'^Свердла по бетону', jaw_drill_bits, 0.9, 2),
        (r'^Свердла по металу', jaw_drill_bits, 0.7, 1),
    ],
    'drywall': [(r'^Біти і насадки', bits_hex, 1.0, 4), (r'^Скоби і цвяхи', by_model(1), 0.5, 2)],
    'wrench': [
        (r'^Біти і насадки', lambda i, p, n, m: sockets('1/2')(i, p, n, m) or sockets('3/4')(i, p, n, m) or (bits_hex(i, p, n, m) if p.get('chuck') == 'hex14' else None), 1.0, 4),
    ],
    'die_grinder': [(r'^Борфрези', die_bits, 1.0, 6)],
    'ecc_sander': [(r'^Шліфувальні диски на липучці', velcro, 1.0, 5), (r'^Опорні тарілки', sander_pad, 0.6, 1), (r'^Мішки для пилу', by_model(1), 0.4, 1)],
    'orbital_sander': [(r'^Шліфувальний папір', by_model(1), 1.0, 5), (r'^Мішки для пилу', by_model(1), 0.4, 1)],
    'belt_sander': [(r'^Шліфувальні стрічки', belts, 1.0, 6), (r'^Полірування', belts, 0.5, 2)],
    'polisher': [(r'^Полірування', polish_pad, 1.0, 4),
                 (r'^Опорні тарілки', backing_pad_m14, 0.6, 1)],
    'concrete_grinder': [(r'^Алмазні відрізні', concrete_cup, 1.0, 3), (r'^Опорні тарілки', by_model(1), 0.5, 1)],
    'brush_sander': [(r'^Полірування', by_model(1), 1.0, 4)],
    'bench_grinder': [(r'^Круги для точила', bench_wheels, 1.0, 4)],
    'planer': [(r'^Ножі для рубанка', by_model(1), 1.0, 3)],
    'vacuum': [(r'^Мішки для пилу', vac_bag, 1.0, 3), (r'^Фільтри', vac_bag, 1.0, 2), (r'^Шланги і насадки', hose_match, 0.6, 2)],
    'mixer': [(r'^Насадки-мішалки', any_item(1.0), 1.0, 4)],
    'glue_gun': [(r'^Клейові стрижні', any_item(1.0), 1.0, 3)],
    'nailer': [(r'^Скоби і цвяхи', by_model(1), 1.0, 4)],
    'compressor': [(r'^Шланги', any_item(1.0), 1.0, 2), (r"^З'єднання|^З’єднання", any_item(0.8), 0.8, 2), (r'^Підготовка повітря', any_item(0.7), 0.6, 1)],
    'air_tool': [(r'^Шланги', any_item(1.0), 0.8, 2)],
    'pump': [(r'^Приладдя для насосів', by_model(1), 1.0, 3)],
    'chaser': [(r'^Алмазні відрізні', lambda i, p, n, m: 1.0 if 125 in i['ds'] and not re.search(r'чашков', n, re.I) else None, 1.0, 3)],
    'router': [(r'^Інше', by_model(2), 1.0, 3)],
}
RULES['combo'] = [(r'^Біти і насадки', bits_hex, 1.0, 3), (r'^Набори свердел', lambda i, p, n, m: 1.0 if i['set'] and not (i['sds_plus'] or i['sds_max']) else None, 0.9, 2)]
RULES['hedge'] = [(r'^Мастила', lambda i, p, n, m: 1.0 if re.search(r'кущоріз', n, re.I) else None, 1.0, 1)]
RULES['pump'] = [(r'^Приладдя для насосів', lambda i, p, n, m: (1.0 if mentions(n, m) else (0.6 if re.search(r'всмоктувальн\w* шланг|зворотн\w* клапан|фільтр', n, re.I) else None)), 1.0, 3)]
# згадка саме цієї моделі в назві «іншого» приладдя (пробивач для NIV 18, фільтр для ASR 35)
GENERIC_MODEL_RULE = (r'^(Інше|Приладдя для садової техніки|Пристрої відсмоктування пилу|Напрямні шини, упори і столи)$', by_model(2), 0.8, 2)
# що пропонувати до всіх акумуляторних інструментів
BATTERY_RULE = (r'^Акумулятори і зарядні', batteries, 0.45, 2)

MAX_PER_TOOL = 12


def compute(items, cats, specs):
    """
    items — рядки індексу пошуку [id, name, code, catId, price, old, status, img, slug]
    cats  — {catId: [name, parentId]}
    specs — {toolId: rows} характеристики зі сторінок товарів
    Повертає {артикул інструмента: [id приладдя, ...]} і статистику.
    """
    def path(c):
        p = []
        seen = 0
        while c and str(c) in cats and seen < 10:
            p.append(cats[str(c)][0])
            c = cats[str(c)][1]
            seen += 1
        return p[::-1]

    paths = {}
    for it in items:
        if it[3] not in paths:
            paths[it[3]] = path(it[3])

    # приладдя за назвою категорії (останній рівень)
    acc_by_cat = defaultdict(list)
    for it in items:
        pth = paths[it[3]]
        if not pth or pth[0] != 'Приладдя' or not it[6]:   # тільки те, що можна купити
            continue
        info = acc_info(it[1])
        info['rpm'] = acc_rpm(specs.get(it[0]) or specs.get(str(it[0])) or [])
        acc_by_cat[pth[-1]].append((it, info))

    out, stats = {}, defaultdict(int)
    for it in items:
        pth = paths[it[3]]
        if not pth or pth[0] != 'Інструменти':
            continue
        name = it[1]
        kind = kind_of(pth, name)
        rows = specs.get(it[0]) or specs.get(str(it[0])) or []
        prof = profile_from_rows(rows)
        rpm = tool_rpm(rows)
        cordless = bool(re.search(r'Акумулятор', ' '.join(pth) + ' ' + name, re.I))
        complete_from_name(prof, name, kind, cordless)
        rules = list(RULES.get(kind, []))
        if kind == 'combo' and prof.get('disc'):
            rules += GRINDER[:3]
        rules.append(GENERIC_MODEL_RULE)
        if cordless and prof.get('volt') and kind != 'combo':
            rules.append(BATTERY_RULE)
        mdl = model_of(name)
        groups = []
        for rx, check, weight, cap in rules:
            cand = []
            for cname, lst in acc_by_cat.items():
                if not re.search(rx, cname, re.I):
                    continue
                for a, info in lst:
                    # безпека: допустимі оберти приладдя не менші за оберти інструмента
                    if rpm and info.get('rpm') and info['rpm'] < rpm:
                        stats['rpm_blocked'] += 1
                        continue
                    # щітки, губки, повсть часто мають низький допуск обертів: поки оберти інструмента й приладдя не прочитано — не пропонуємо
                    if (not rpm or not info.get('rpm')) and RISKY_RPM.search(a[1]):
                        stats['rpm_unknown'] += 1
                        continue
                    s = check(info, prof, a[1], mdl)
                    if s is None:
                        continue
                    s = s * weight + (0.15 if a[6] == 1 else 0) + 0.25 * (mentions(a[1], mdl) == 2)
                    cand.append((s, a[4], a))
            cand.sort(key=lambda x: (-x[0], x[1]))
            # без майже однакових товарів: той самий виріб у різних фасуваннях/зернистості — не більше двох
            picked, seen = [], defaultdict(int)
            for s, _, a in cand:
                key = re.sub(r'\d+[.,]?\d*|P\s?\d+|[«»"“”]', '', a[1].lower())[:40]
                if seen[key] >= 2:
                    continue
                seen[key] += 1
                picked.append(a)
                if len(picked) >= cap:
                    break
            if picked:
                start = 0 if weight >= 0.7 else (1 if weight >= 0.5 else 2)
                groups.append((start, picked))
        # по черзі з кожної групи, щоб на початку були різні види приладдя;
        # другорядні групи (акумулятори, кожухи) — з другого-третього кола
        res, rnd = [], 0
        while len(res) < MAX_PER_TOOL and any(rnd - st < len(g) for st, g in groups):
            for st, g in groups:
                j = rnd - st
                if 0 <= j < len(g) and len(res) < MAX_PER_TOOL and g[j][0] not in res:
                    res.append(g[j][0])
            rnd += 1
        stats[kind + (':ok' if res else ':empty')] += 1
        if res:
            out[it[2]] = res
    return out, dict(stats)
