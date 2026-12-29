/*!
 * MetaboUA Smart Search v1.3.1
 * Розумний пошук для сайту на Хорошопі: працює в браузері, без платних сервісів.
 * Вміє: помилки в словах, неправильна розкладка (ьуефищ → metabo), латиниця/кирилиця
 * в моделях (кгс 305 → KGS 305), моделі з пробілами/дефісами чи без (w9125 = W 9-125),
 * артикули, синоніми (болгарка = КШМ = кутова шліфувальна машина), рос./укр. мова.
 *
 * Підключення (Хорошоп → Налаштування → Загальні налаштування → Скрипти → перед </body>):
 *   <script>window.MetaboSearchConfig = { indexUrl: 'https://<ваш-хостинг>/search-index.json' };</script>
 *   <script src="https://<ваш-хостинг>/metabo-search.js" defer></script>
 */
(function (root, factory) {
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MetaboSearch = api;
})(typeof window !== 'undefined' ? window : this, function (root) {
  'use strict';

  /* ===================================================================
   * 1. НОРМАЛІЗАЦІЯ ТЕКСТУ
   * =================================================================== */

  // Зводимо укр/рос написання до одного вигляду: і/ї/ы→и, є/э/ё→е, ґ→г, м'який знак і апострофи прибираємо.
  var FOLD = { 'і': 'и', 'ї': 'и', 'ы': 'и', 'є': 'е', 'э': 'е', 'ё': 'е', 'ґ': 'г', 'ъ': '', 'ь': '', "'": '', '’': '', 'ʼ': '', '`': '', '×': 'x' };

  function normalize(s) {
    s = String(s || '').toLowerCase();
    var out = '';
    for (var i = 0; i < s.length; i++) {
      var c = s[i];
      out += (FOLD[c] !== undefined) ? FOLD[c] : c;
    }
    return out;
  }

  var SPLIT_RE = /[^a-z0-9а-я]+/;
  var HAS_DIGIT = /\d/;
  var HAS_ALPHA = /[a-zа-я]/;

  // Розбиває нормалізований текст на слова; змішані слова (125мм, 18v) додатково ділить на частини.
  function words(norm) {
    var parts = norm.split(SPLIT_RE), out = [];
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      if (!p) continue;
      out.push(p);
      if (HAS_DIGIT.test(p) && HAS_ALPHA.test(p)) {
        var sub = p.match(/[0-9]+|[a-z]+|[а-я]+/g) || [];
        if (sub.length > 1) for (var j = 0; j < sub.length; j++) out.push(sub[j]);
      }
    }
    return out;
  }

  function compact(norm) { return norm.replace(/[^a-z0-9а-я]+/g, ''); }

  // Простий стемер для укр/рос (вже нормалізованих) слів: відкидає типові закінчення.
  var ENDINGS = ['ами', 'ями', 'ови', 'еви', 'ого', 'ому', 'ими', 'ини', 'ая', 'ое', 'ие', 'ий', 'ии', 'ой', 'ей', 'ив', 'ам', 'ям', 'ах', 'ях', 'ом', 'ем', 'ою', 'ею', 'ов', 'а', 'я', 'и', 'у', 'ю', 'о', 'е', 'й'];
  function stem(w) {
    if (w.length < 4 || HAS_DIGIT.test(w) || /[a-z]/.test(w)) return w;
    for (var i = 0; i < ENDINGS.length; i++) {
      var e = ENDINGS[i];
      if (w.length - e.length >= 3 && w.slice(-e.length) === e) return w.slice(0, -e.length);
    }
    return w;
  }

  // Розкладка клавіатури EN ↔ UA/RU (по сирому тексту, до нормалізації).
  var EN = "qwertyuiop[]asdfghjkl;'zxcvbnm,.`";
  var UA = "йцукенгшщзхїфівапролджєячсмитьбю'";
  var RU = "йцукенгшщзхъфывапролджэячсмитьбюё";
  var EN2CY = {}, CY2EN = {};
  for (var k = 0; k < EN.length; k++) {
    EN2CY[EN[k]] = UA[k];
    CY2EN[UA[k]] = EN[k];
    CY2EN[RU[k]] = EN[k];
  }
  function swapLayout(raw) {
    raw = raw.toLowerCase();
    var cy = 0, la = 0, i;
    for (i = 0; i < raw.length; i++) {
      if (/[a-z]/.test(raw[i])) la++; else if (/[а-яіїєґё]/.test(raw[i])) cy++;
    }
    var map = la >= cy ? EN2CY : CY2EN, out = '';
    for (i = 0; i < raw.length; i++) out += map[raw[i]] !== undefined ? map[raw[i]] : raw[i];
    return out;
  }

  // Транслітерація кирилиці в латиницю для моделей (кгс → kgs, вев → wev/vev).
  var TR = { 'а': ['a'], 'б': ['b'], 'в': ['w', 'v'], 'г': ['g', 'h'], 'д': ['d'], 'е': ['e'], 'ж': ['zh'], 'з': ['z'], 'и': ['i', 'y'], 'й': ['y'], 'к': ['k'], 'л': ['l'], 'м': ['m'], 'н': ['n'], 'о': ['o'], 'п': ['p'], 'р': ['r'], 'с': ['s'], 'т': ['t'], 'у': ['u'], 'ф': ['f'], 'х': ['h', 'kh'], 'ц': ['c', 'ts'], 'ч': ['ch'], 'ш': ['sh'], 'щ': ['sch'], 'ю': ['yu'], 'я': ['ya'] };
  function translitVariants(norm) {
    var vars = [''];
    for (var i = 0; i < norm.length; i++) {
      var opts = TR[norm[i]] || [norm[i]], next = [];
      for (var a = 0; a < vars.length; a++) for (var b = 0; b < opts.length; b++) next.push(vars[a] + opts[b]);
      vars = next.slice(0, 8);
    }
    return vars;
  }

  // Відстань Дамерау-Левенштейна з обмеженням (для опечаток).
  function dist(a, b, max) {
    var la = a.length, lb = b.length;
    if (Math.abs(la - lb) > max) return max + 1;
    var prev2 = null, prev = [], cur, i, j;
    for (j = 0; j <= lb; j++) prev[j] = j;
    for (i = 1; i <= la; i++) {
      cur = [i];
      var rowMin = i;
      for (j = 1; j <= lb; j++) {
        var cost = a[i - 1] === b[j - 1] ? 0 : 1;
        var v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
        if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
        cur[j] = v;
        if (v < rowMin) rowMin = v;
      }
      if (rowMin > max) return max + 1;
      prev2 = prev; prev = cur;
    }
    return prev[lb];
  }

  /* ===================================================================
   * 2. СИНОНІМИ ТА СТОП-СЛОВА (редагуйте під себе)
   *    [ [що шукає клієнт...], [як це називається на сайті...] ]
   * =================================================================== */
  var DEFAULT_SYNONYMS = [
    [['болгарка', 'болгарки', 'кшм', 'ушм', 'болгар', 'углошлифовальная', 'кутошліфувальна', 'угловая'], ['кутова шліфувальна', 'болгарка']],
    [['шуруповерт', 'шуруповёрт', 'шурик', 'шуруповертик', 'винтоверт'], ['шуруповерт']],
    [['дрель', 'дрели', 'дрелька'], ['дриль']],
    [['отбойник', 'отбойный', 'відбійник'], ['відбійний']],
    [['циркулярка', 'циркулярная', 'циркулярна', 'дисковая', 'циркуляр'], ['дискова пила', 'циркулярна']],
    [['торцовка', 'торцовочная', 'торцювалка', 'торцовочна'], ['торцювальна']],
    [['пылесос', 'пилосос'], ['пилосос']],
    [['сабельная', 'сабельна', 'шабельна', 'сабелька'], ['шабельна']],
    [['цепная', 'ланцюгова', 'бензопила', 'электропила', 'цепная'], ['ланцюгова пила', 'ланцюгова']],
    [['триммер', 'тример', 'мотокоса', 'електрокоса', 'электрокоса', 'коса'], ['тример', 'коса']],
    [['газонокосилка', 'косилка', 'газонокосарка', 'косарка'], ['газонокосарка']],
    [['воздуходувка', 'повітродувка', 'листодув', 'листодувка'], ['повітродувка']],
    [['кусторез', 'кущоріз', 'кусторіз', 'живоплот'], ['кущоріз', 'живоплоту']],
    [['мойка', 'мийка', 'керхер', 'кершер', 'минимойка', 'мінімийка'], ['мийка']],
    [['краскопульт', 'фарборозпилювач', 'краскораспылитель'], ['фарборозпилювач']],
    [['термофен', 'строительный', 'будівельний', 'фен'], ['фен']],
    [['шлифмашина', 'шлифовальная', 'шліфмашинка', 'шлифмашинка', 'шлифовка'], ['шліфувальна', 'шліфмашина']],
    [['эксцентрик', 'ексцентрик', 'эксцентриковая'], ['ексцентрикова']],
    [['фрезер', 'фрезерный', 'фрезерна'], ['фрезер']],
    [['аккумулятор', 'акум', 'акб', 'батарея', 'аккум', 'батарейка'], ['акумулятор']],
    [['беспроводной', 'беспроводная', 'бездротовий', 'бездротова', 'аккумуляторный', 'аккумуляторная'], ['акумуляторний']],
    [['сетевой', 'сетевая', 'мережевий', 'мережева', 'електричний'], ['мережевий']],
    [['зарядка', 'зарядное', 'зарядник', 'зарядний', 'зарядка', 'зу'], ['зарядний']],
    [['диск', 'диски'], ['диск', 'круг']],
    [['круг', 'круги'], ['круг', 'диск']],
    [['сверло', 'сверла', 'свёрла'], ['свердло']],
    [['бур', 'буры', 'бури'], ['бур', 'sds']],
    [['бита', 'биты', 'біта', 'бітa'], ['біта', 'біт']],
    [['компрессор'], ['компресор']],
    [['миксер'], ['міксер']],
    [['степлер', 'такер', 'скобозабивач'], ['степлер', 'скобозабивач', 'такер']],
    [['чемодан', 'ящик', 'кейс', 'метабокс', 'metabox', 'метабокс'], ['metabox', 'кейс', 'ящик']],
    [['нож', 'ножи', 'ножа'], ['ніж', 'ножі']],
    [['наждачка', 'шкурка', 'наждачная', 'шлифлист'], ['шліфувальний лист', 'шліфувальних', 'шліфувальна стрічка']],
    [['точило', 'наждак', 'заточной', 'заточный'], ['точильний', 'заточувальн']],
    [['ключ', 'ключи'], ['ключ']],
    [['пила', 'пилы'], ['пила', 'пилка']],
    [['полотно', 'полотна', 'пилочка', 'пилки'], ['полотно', 'полотен', 'пилка', 'пилкових']],
    [['цепь', 'ланцюг'], ['ланцюг']],
    [['ач', 'ah', 'ампер', 'амперчас'], ['а год', 'ah']],
    [['метабо', 'metabo', 'метаба'], []]
  ];
  var STOP = { 'для': 1, 'з': 1, 'из': 1, 'зи': 1, 'и': 1, 'та': 1, 'в': 1, 'у': 1, 'на': 1, 'по': 1, 'с': 1, 'со': 1, 'от': 1, 'вид': 1, 'до': 1, 'x': 1, 'х': 1, 'купить': 1, 'купити': 1, 'цена': 1, 'цина': 1 };
  var OPTIONAL = { 'мм': 1, 'mm': 1, 'см': 1, 'шт': 1, 'штук': 1, 'вт': 1 };

  /* ===================================================================
   * 3. ІНДЕКС
   * =================================================================== */
  function Engine(data, opts) {
    opts = opts || {};
    this.data = data;
    this.cats = data.cats || {};
    var items = data.items, n = items.length;
    this.n = n;
    this.compactName = new Array(n);
    this.code = new Array(n);
    this.normName = new Array(n);
    this.avail = new Uint8Array(n);
    var post = Object.create(null); // слово -> {doc: вага}
    var catTokCache = {};
    var self = this;

    // post[слово] = Map(doc -> [вага в назві, вага в категорії])
    function add(tok, doc, w, isCat) {
      var p = post[tok];
      if (!p) p = post[tok] = new Map();
      var v = p.get(doc);
      if (!v) { v = [0, 0]; p.set(doc, v); }
      if (isCat) v[1] += w; else if (v[0] < w) v[0] = w;
    }
    // слова назви категорії з вагами: після «для» — менше («Пилки для лобзика» — це пилки, а не лобзики)
    function weighted(text, w, wAfterFor) {
      var parts = normalize(text).split(SPLIT_RE), afterFor = false, out = [], seen = {};
      for (var i = 0; i < parts.length; i++) {
        if (!parts[i]) continue;
        if (parts[i] === 'для') afterFor = true;
        var ws = words(parts[i]);
        for (var j = 0; j < ws.length; j++) if (!seen[ws[j]]) { seen[ws[j]] = 1; out.push([ws[j], afterFor ? wAfterFor : w]); }
      }
      return out;
    }
    function catTokens(cid) {
      if (catTokCache[cid]) return catTokCache[cid];
      var res = [], c = self.cats[cid], depth = 0;
      if (c) {
        res = weighted(c[0], 1.5, 0.4);
        var p = c[1];
        while (p && self.cats[p] && depth++ < 6) {
          res = res.concat(weighted(self.cats[p][0], 0.6, 0.2));
          p = self.cats[p][1];
        }
      }
      return (catTokCache[cid] = res);
    }

    for (var d = 0; d < n; d++) {
      var it = items[d];
      var nn = normalize(it[1]);
      this.normName[d] = nn;
      this.compactName[d] = compact(nn);
      this.code[d] = String(it[2] || '').replace(/\D+/g, '');
      this.avail[d] = +it[6] || 0;   // 1 — в наявності, 2 — під замовлення, 0 — немає

      // Слова назви: після «для» вага менша (аксесуар «для болгарки» не повинен обганяти саму болгарку)
      var nt = weighted(it[1], 3, 2);
      for (var i = 0; i < nt.length; i++) add(nt[i][0], d, nt[i][1], false);
      var ct = catTokens(it[3]);
      for (i = 0; i < ct.length; i++) add(ct[i][0], d, ct[i][1], true);
    }
    this.post = post;
    this.vocab = Object.keys(post).sort();
    this.stems = Object.create(null);
    for (i = 0; i < this.vocab.length; i++) {
      var s = stem(this.vocab[i]);
      (this.stems[s] || (this.stems[s] = [])).push(this.vocab[i]);
    }

    // синоніми
    this.syn = Object.create(null);
    var groups = DEFAULT_SYNONYMS.concat(opts.synonyms || []);
    for (i = 0; i < groups.length; i++) {
      var keys = groups[i][0], phrases = groups[i][1].map(function (ph) { return words(normalize(ph)); });
      for (var j = 0; j < keys.length; j++) {
        var key = stem(normalize(keys[j]));
        this.syn[key] = (this.syn[key] || []).concat(phrases);
      }
    }
    this.cache = new Map();
  }

  function uniq(a) { var s = {}, o = []; for (var i = 0; i < a.length; i++) if (!s[a[i]]) { s[a[i]] = 1; o.push(a[i]); } return o; }

  // Перший індекс у відсортованому словнику, що >= prefix
  Engine.prototype._lower = function (prefix) {
    var lo = 0, hi = this.vocab.length;
    while (lo < hi) { var mid = (lo + hi) >> 1; if (this.vocab[mid] < prefix) lo = mid + 1; else hi = mid; }
    return lo;
  };

  // Збіги одного слова: Map(doc -> бал)
  Engine.prototype.term = function (t, isLast) {
    var key = t + (isLast ? '|1' : '|0');
    if (this.cache.has(key)) return this.cache.get(key);
    var cand = new Map(), self = this, digit = HAS_DIGIT.test(t);
    function put(tok, q) { if ((cand.get(tok) || 0) < q) cand.set(tok, q); }

    if (this.post[t]) put(t, 1);
    if (!digit) {
      var st = this.stems[stem(t)];
      if (st) for (var i = 0; i < st.length; i++) put(st[i], 0.95);
    }
    var minPrefix = isLast ? 1 : (digit ? 99 : 3);
    if (t.length >= minPrefix) {
      for (var k = this._lower(t); k < this.vocab.length && this.vocab[k].lastIndexOf(t, 0) === 0; k++) {
        put(this.vocab[k], isLast ? 0.9 : 0.75);
      }
    }
    // Опечатки — тільки якщо прямих збігів немає
    if (!cand.size && t.length >= 4 && !digit) {
      var max = t.length >= 7 ? 2 : 1, ts = stem(t);
      for (var sk in this.stems) {
        if (sk.length < 3 || Math.abs(sk.length - ts.length) > 1) continue;
        if (dist(ts, sk, 1) <= 1) for (var si = 0; si < this.stems[sk].length; si++) put(this.stems[sk][si], 0.7);
      }
      for (var v = 0; v < this.vocab.length; v++) {
        var w = this.vocab[v];
        if (HAS_DIGIT.test(w)) continue;
        var dd = dist(t, w, max);
        if (dd <= max) { put(w, dd === 1 ? 0.7 : 0.55); continue; }
        if (isLast && w.length > t.length) { // недописане слово з опечаткою
          if (dist(t, w.slice(0, t.length), 1) <= 1) put(w, 0.6);
        }
      }
    }

    // бал документа = найкращий збіг у назві + найкращий збіг у категорії
    var best = new Map();
    cand.forEach(function (q, tok) {
      self.post[tok].forEach(function (w, d) {
        var b = best.get(d);
        if (!b) { b = [0, 0]; best.set(d, b); }
        if (b[0] < q * w[0]) b[0] = q * w[0];
        if (b[1] < q * w[1]) b[1] = q * w[1];
      });
    });
    var res = new Map();
    best.forEach(function (b, d) { res.set(d, b[0] + b[1]); });
    if (this.cache.size > 500) this.cache.clear();
    this.cache.set(key, res);
    return res;
  };

  // Збіг «склеєного» фрагмента (моделі, артикули): w9125, sb18ltx, 600323
  Engine.prototype.compactMatch = function (c) {
    var res = new Map(), digitsOnly = /^\d+$/.test(c);
    for (var d = 0; d < this.n; d++) {
      var code = this.code[d];
      if (digitsOnly && c.length >= 4 && code) {
        if (code.lastIndexOf(c, 0) === 0) { res.set(d, 3.5); continue; }
        if (c.length >= 6 && code.indexOf(c) >= 0) { res.set(d, 2.5); continue; }
      }
      if (this.compactName[d].indexOf(c) >= 0) res.set(d, digitsOnly ? 2.0 : 2.8);
    }
    return res;
  };

  // Фраза (кілька слів) — документ має містити всі слова; бал = середнє
  Engine.prototype.phrase = function (terms, lastFlags) {
    if (!terms.length) return null;
    var maps = [], i;
    for (i = 0; i < terms.length; i++) maps.push(this.term(terms[i], lastFlags[i]));
    maps.sort(function (a, b) { return a.size - b.size; });
    var res = new Map();
    maps[0].forEach(function (s, d) {
      var sum = s;
      for (var j = 1; j < maps.length; j++) { var v = maps[j].get(d); if (v === undefined) return; sum += v; }
      res.set(d, sum / maps.length);
    });
    return res;
  };

  function mergeMax(into, m, factor) {
    if (!m) return;
    m.forEach(function (s, d) { s *= factor; if ((into.get(d) || 0) < s) into.set(d, s); });
  }

  // Один «слот» запиту (слово клієнта) з усіма варіантами: як є, синоніми, склеєний, розкладка, трансліт
  Engine.prototype.slot = function (rawChunk, isLastChunk) {
    var self = this;
    function variants(raw, factor, into) {
      var norm = normalize(raw), ts = words(norm).filter(function (t) { return !STOP[t]; });
      if (!ts.length) return;
      // основні слова (без дрібних частин змішаних слів, якщо ціле слово є)
      var main = norm.split(SPLIT_RE).filter(function (t) { return t && !STOP[t]; });
      var flags = main.map(function (_, i) { return isLastChunk && i === main.length - 1; });
      mergeMax(into, self.phrase(main, flags), factor);
      // змішане слово як частини: 125мм → 125 + мм
      if (main.length === 1 && ts.length > 1) {
        var subs = ts.slice(1).filter(function (t) { return !OPTIONAL[t]; });
        mergeMax(into, self.phrase(subs, subs.map(function (_, i) { return isLastChunk && i === subs.length - 1; })), factor * 0.9);
      }
      // синоніми
      if (main.length === 1) {
        var syn = self.syn[stem(main[0])] || self.syn[main[0]];
        if (syn) for (var i = 0; i < syn.length; i++) {
          if (!syn[i].length) continue;
          mergeMax(into, self.phrase(syn[i], syn[i].map(function () { return false; })), factor * 0.97);
        }
      }
      // моделі й артикули: літери+цифри або довгий номер
      var c = compact(norm);
      if ((HAS_DIGIT.test(c) && HAS_ALPHA.test(c) && c.length >= 3) || /^\d{4,}$/.test(c)) {
        mergeMax(into, self.compactMatch(c), factor);
      }
    }

    var norm0 = normalize(rawChunk), mainWords = norm0.split(SPLIT_RE).filter(Boolean);
    if (!mainWords.length) return { skip: true };
    if (mainWords.every(function (t) { return STOP[t]; })) return { skip: true };
    var key0 = stem(mainWords[0]);
    if (mainWords.length === 1 && this.syn[key0] && !this.syn[key0].length) return { skip: true }; // «metabo»
    var optional = mainWords.every(function (t) { return OPTIONAL[t]; });

    var res = new Map();
    variants(rawChunk, 1, res);
    if (!res.size) {
      // неправильна розкладка
      variants(swapLayout(rawChunk), 0.95, res);
      // кирилицею набрана латинська модель: кгс → kgs
      if (!res.size && /^[а-я]{1,5}$/.test(norm0)) {
        var tv = translitVariants(norm0);
        for (var i = 0; i < tv.length; i++) variants(tv[i], 0.9, res);
      }
    }
    return { map: res, optional: optional };
  };

  /* ===================================================================
   * 4. ПОШУК
   * =================================================================== */
  Engine.prototype.search = function (query, opts) {
    opts = opts || {};
    var raw = String(query || '').trim();
    var endsWithSpace = /\s$/.test(String(query || ''));
    var chunks = raw.split(/\s+/).filter(Boolean);
    var slots = [];
    for (var i = 0; i < chunks.length; i++) {
      var s = this.slot(chunks[i], i === chunks.length - 1 && !endsWithSpace);
      if (!s.skip) slots.push(s);
    }
    var required = slots.filter(function (s) { return !s.optional; });
    if (!required.length) required = slots;
    if (!slots.length) return { items: [], total: 0, partial: false, cats: [] };

    var total = new Map(), hits = new Map();
    slots.forEach(function (s) {
      s.map.forEach(function (sc, d) {
        total.set(d, (total.get(d) || 0) + sc);
        if (!s.optional) hits.set(d, (hits.get(d) || 0) + 1);
      });
    });

    // Бонус за склеєний запит цілком (наприклад «w 9-125» → w9125 у назві)
    var cq = compact(normalize(raw)), bonus = null;
    if (cq.length >= 4 && HAS_DIGIT.test(cq) && HAS_ALPHA.test(cq)) bonus = this.compactMatch(cq);

    var need = required.length, partial = false, list = [];
    var self = this;
    function collect(minHits) {
      list = [];
      total.forEach(function (sc, d) {
        var h = hits.get(d) || 0;
        if (h < minHits) return;
        var score = sc + h * 2;
        if (bonus && bonus.has(d)) score *= 1.5;
        if (!self.avail[d]) score *= 0.75; else if (self.avail[d] === 2) score *= 0.92;
        score -= self.normName[d].length / 400; // коротші (точніші) назви трохи вище
        list.push({ i: d, s: score, h: h });
      });
    }
    collect(need);
    var exact = list.length;
    if (exact < 8 && need > 1) {
      // мало точних збігів — додаємо товари, де збіглось усе, крім одного слова
      collect(exact ? need - 1 : 1);
      partial = exact === 0;
    }

    // запит-модель («w 9-100», «bs 18»): лишаємо тільки товари, близькі за балом до точних збігів моделі
    if (bonus && bonus.size && /[a-z]/.test(cq)) {
      var topB = 0;
      for (i = 0; i < list.length; i++) if (bonus.has(list[i].i) && list[i].s > topB) topB = list[i].s;
      if (topB > 0) list = list.filter(function (r) { return r.s >= topB * 0.45; });
    }

    if (opts.onlyAvailable) list = list.filter(function (r) { return self.avail[r.i]; });
    list.sort(function (a, b) { return (b.h - a.h) || (b.s - a.s); });

    // Категорії серед результатів
    var cc = {};
    for (i = 0; i < list.length; i++) {
      var cid = this.data.items[list[i].i][3];
      cc[cid] = (cc[cid] || 0) + 1;
    }
    var cats = Object.keys(cc).map(function (id) { return { id: +id, name: (self.cats[id] || ['?'])[0], count: cc[id] }; })
      .sort(function (a, b) { return b.count - a.count; });

    if (opts.onlyAvailable) exact = list.filter(function (r) { return r.h >= need; }).length;
    else exact = Math.min(exact, list.length);
    return { items: list, total: list.length, exact: exact, partial: partial, cats: cats };
  };

  Engine.prototype.item = function (i) {
    var it = this.data.items[i], base = this.data.base || '', img = this.data.img || '';
    return {
      id: it[0], name: it[1], code: it[2], cat: it[3], catName: (this.cats[it[3]] || [''])[0],
      price: it[4], oldPrice: it[5], status: +it[6] || 0, available: !!it[6],
      image: it[7] ? (/^https?:/.test(it[7]) ? it[7] : img + it[7]) : '',
      url: /^https?:/.test(it[8]) ? it[8] : base + it[8]
    };
  };

  /* ===================================================================
   * 5. ВІДЖЕТ ДЛЯ САЙТУ
   * =================================================================== */
  // Тексти інтерфейсу: українська і російська версії сайту (/ru/)
  var I18N = {
    uk: {
      st: { 1: 'В наявності', 2: 'Під замовлення', 0: 'Немає в наявності' }, buy: 'Купити', art: 'Арт.',
      none: function (q) { return 'Нічого не знайдено за запитом «' + q + '». Спробуйте інше слово або артикул.'; },
      similar: 'Точних збігів немає — схожі товари:', showAll: 'Показати всі результати',
      sorts: ['за релевантністю', 'спочатку дешевше', 'спочатку дорожчі', 'за назвою'],
      region: 'Результати пошуку', title: 'Пошук: ', back: '← Повернутися', home: 'Головна', homeUrl: '/',
      h1: 'Результати пошуку', sorry: function (q) { return 'На жаль, за запитом «' + q + '» нічого не знайдено.'; },
      tip: 'Перевірте написання, спробуйте коротший запит або артикул товару.',
      call: function (ph) { return 'Або зателефонуйте нам: <b>' + ph + '</b> — підберемо інструмент.'; },
      similarSub: 'Точних збігів немає — показуємо схожі товари. ', found: 'Знайдено',
      filter: 'Фільтр', price: 'Ціна', from: 'Від', to: 'До', ok: 'ОК', avail: 'Наявність', sort: 'Сортування:', view: 'Відображення',
      grid: 'Відображати у вигляді сітки', list: 'Відображати у вигляді списку', clear: 'Очистити',
      chipPrice: 'Ціна: ', chipFrom: 'від ', chipTo: ' до ', noFilter: 'За обраними фільтрами товарів немає.', reset: 'Скинути фільтри',
      thSku: 'Артикул', thName: 'Назва', thSt: 'Статус наявності', thPrice: 'Ціна', pages: 'Сторінки', prev: 'Назад', next: 'Вперед',
      plural: ['товар', 'товари', 'товарів'], locale: 'uk'
    },
    ru: {
      st: { 1: 'В наличии', 2: 'Под заказ', 0: 'Нет в наличии' }, buy: 'Купить', art: 'Арт.',
      none: function (q) { return 'По запросу «' + q + '» ничего не найдено. Попробуйте другое слово или артикул.'; },
      similar: 'Точных совпадений нет — похожие товары:', showAll: 'Показать все результаты',
      sorts: ['по релевантности', 'сначала дешевле', 'сначала дороже', 'по названию'],
      region: 'Результаты поиска', title: 'Поиск: ', back: '← Вернуться', home: 'Главная', homeUrl: '/ru/',
      h1: 'Результаты поиска', sorry: function (q) { return 'К сожалению, по запросу «' + q + '» ничего не найдено.'; },
      tip: 'Проверьте написание, попробуйте более короткий запрос или артикул товара.',
      call: function (ph) { return 'Или позвоните нам: <b>' + ph + '</b> — подберём инструмент.'; },
      similarSub: 'Точных совпадений нет — показываем похожие товары. ', found: 'Найдено',
      filter: 'Фильтр', price: 'Цена', from: 'От', to: 'До', ok: 'ОК', avail: 'Наличие', sort: 'Сортировка:', view: 'Вид',
      grid: 'Показывать плиткой', list: 'Показывать списком', clear: 'Очистить',
      chipPrice: 'Цена: ', chipFrom: 'от ', chipTo: ' до ', noFilter: 'По выбранным фильтрам товаров нет.', reset: 'Сбросить фильтры',
      thSku: 'Артикул', thName: 'Название', thSt: 'Наличие', thPrice: 'Цена', pages: 'Страницы', prev: 'Назад', next: 'Вперёд',
      plural: ['товар', 'товара', 'товаров'], locale: 'ru'
    }
  };
  function pageLang() {
    var p = (typeof location !== 'undefined' && location.pathname) || '';
    if (/^\/ru(\/|$)/.test(p)) return 'ru';
    var l = (typeof document !== 'undefined' && document.documentElement.lang) || '';
    return /^ru/i.test(l) ? 'ru' : 'uk';
  }

  // Сторінка оформлення замовлення: тут розумний пошук не вмикається зовсім
  function isCheckout() {
    var p = (typeof location !== 'undefined' && location.pathname) || '';
    return /\/checkout(\/|$)/i.test(p);
  }
  // Поле пошуку саме товарів, а не міста чи відділення пошти («Для пошуку введіть мінімум 3 символи»)
  function isProductSearch(el, selector) {
    if (!el || !el.matches || (selector && !el.matches(selector))) return false;
    var ph = el.getAttribute('placeholder') || '';
    return !/м[іи]н[іи]мум|м[іи]ст[аоу]|город|в[іi]дд[іi]лен|отделен/i.test(ph);
  }

  var DEFAULTS = {
    indexUrl: '',
    inputSelector: 'input[name="q"], input[name="search"], input[type="search"], form[action*="search"] input[type="text"], input.search__input, input.search-input, input[placeholder*="пошук"], input[placeholder*="поиск"]',
    resultsContainer: 'main, #main',   // куди вставляти сторінку результатів (між шапкою і футером сайту)
    maxSuggest: 8,
    minChars: 2,
    pageSize: 20,                       // товарів на сторінку, як у каталозі
    currency: 'грн',
    lang: '',                           // '' — визначити з адреси сторінки (/ru/ → російська)
    statusText: null,                   // свої назви статусів; null — стандартні для мови
    buyText: '',
    phone: '(067) 341-90-45',           // показується, якщо нічого не знайдено
    enterOpensResults: true,
    synonyms: [],
    brand: '#0b5a2b',     // зелений сайту (кнопки, заголовки)
    stock: '#2e9b57',     // «В наявності»
    order: '#e08a2e',     // «Під замовлення»
    red: '#c8322f',       // акційна ціна
    sale: '#e94e1b'       // плашка знижки
  };

  var CSS = '' +
    /* підказки під полем */
    '.ms-dd{position:fixed;z-index:2147483000;background:#fff;border:1px solid #e3e3e3;border-radius:6px;box-shadow:0 12px 32px rgba(0,0,0,.14);overflow:hidden;font-family:inherit;font-size:14px;line-height:1.35;color:#222;max-height:75vh;overflow-y:auto;text-align:left}' +
    '.ms-dd[hidden]{display:none!important}' +
    '.ms-row{display:flex;gap:12px;align-items:center;padding:8px 12px;text-decoration:none!important;color:#222!important;border-bottom:1px solid #f2f2f2}' +
    '.ms-row:last-child{border-bottom:0}.ms-row.ms-act,.ms-row:hover{background:#f2f6f3}' +
    '.ms-img{width:48px;height:48px;flex:0 0 48px;object-fit:contain;background:#fff}' +
    '.ms-mid{flex:1;min-width:0}.ms-name{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}' +
    '.ms-meta{font-size:12px;color:#888;margin-top:2px}.ms-meta .ms-av{font-size:12px;margin:0}.ms-meta .ms-av:before{display:none}.ms-price.sale{color:var(--ms-red)}.ms-st0 .ms-img{filter:grayscale(1);opacity:.8}' +
    '.ms-price{white-space:nowrap;font-weight:700;text-align:right}.ms-old{display:block;font-weight:400;font-size:12px;color:#999;text-decoration:line-through}' +
    '.ms-note{padding:10px 12px;color:#666;font-size:13px;background:#fafafa;border-bottom:1px solid #f0f0f0}' +
    '.ms-all{display:block;width:100%;padding:11px 12px;border:0;background:#f2f6f3;color:var(--ms-brand);font:inherit;font-weight:700;cursor:pointer;text-align:center}' +
    '.ms-all:hover{background:#e6efe9}' +
    /* сторінка результатів — копія каталогу сайту */
    '.ms-res{width:100%;margin:0;padding:8px 30px 40px;font-family:inherit;font-size:14px;line-height:1.4;color:#222;box-sizing:border-box;text-align:left}' +
    '.ms-res *{box-sizing:border-box}' +
    '.ms-res button{font:inherit;color:inherit;background:none;border:0;margin:0;padding:0;cursor:pointer;box-shadow:none;text-transform:none;letter-spacing:normal;min-width:0;width:auto;height:auto;border-radius:0;line-height:inherit;outline-offset:2px}' +
    '.ms-res a{text-decoration:none!important}' +
    '.ms-res ul{list-style:none;margin:0;padding:0}' +
    '.ms-bc{display:flex;justify-content:center;align-items:center;flex-wrap:wrap;gap:10px;font-size:11px;color:#555;margin:0 0 12px}' +
    '.ms-bc a{color:#555!important}.ms-bc a:hover{color:var(--ms-brand)!important}.ms-bc svg{width:5px;height:9px;fill:none;stroke:#777;stroke-width:1.5}' +
    '.ms-h1{text-align:center;color:var(--ms-brand);font-size:32px;font-weight:400;line-height:1.2;margin:0 0 6px}' +
    '.ms-sub{text-align:center;color:#888;font-size:14px;margin:0 0 20px}' +
    /* плитки категорій */
    '.ms-tiles{display:flex;gap:12px;overflow-x:auto;padding:2px 2px 6px;margin:0 0 16px;scrollbar-width:thin}' +
    '.ms-tile{flex:0 0 154px;display:flex!important;flex-direction:column;align-items:center;justify-content:center;gap:8px;min-height:116px;padding:12px 8px!important;border:1px solid #e1e1e1!important;border-radius:6px!important;background:#fff!important;text-align:center;font-size:13px;line-height:1.3;color:#222}' +
    '.ms-tile:hover{border-color:#bbb!important}.ms-tile.on{border-color:var(--ms-brand)!important;box-shadow:inset 0 0 0 1px var(--ms-brand)!important}' +
    '.ms-tile img{width:60px;height:40px;object-fit:contain}.ms-tile small{color:#999;font-size:12px}' +
    /* панель фільтрів */
    '.ms-bar{position:relative;display:flex;flex-wrap:wrap;align-items:center;gap:0 26px;background:#eef4f0;padding:0 14px;min-height:44px;margin:0 0 26px}' +
    '.ms-lbl{color:#888;white-space:nowrap}' +
    '.ms-f{position:relative}' +
    '.ms-fb{display:inline-flex!important;align-items:center;gap:9px;height:44px!important;color:#222;white-space:nowrap}' +
    '.ms-fb:after{content:"";width:6px;height:6px;border-right:1.5px solid currentColor;border-bottom:1.5px solid currentColor;transform:translateY(-2px) rotate(45deg)}' +
    '.ms-f.open>.ms-fb,.ms-fb:hover{color:var(--ms-brand)}.ms-f.open>.ms-fb:after{transform:translateY(2px) rotate(225deg)}' +
    '.ms-f.on>.ms-fb{color:var(--ms-brand)}' +
    '.ms-pop{position:absolute;top:100%;left:-14px;z-index:60;background:#fff;box-shadow:0 4px 18px rgba(0,0,0,.15);padding:10px 14px;min-width:190px;display:none}' +
    '.ms-pop.r{left:auto;right:-14px}.ms-f.open>.ms-pop{display:block}' +
    '.ms-right{margin-left:auto;display:flex;align-items:center;gap:10px 12px}.ms-right .ms-f+.ms-lbl{margin-left:14px}' +
    '.ms-opt{display:block!important;width:100%!important;text-align:left;padding:5px 10px!important;white-space:nowrap;color:#555}' +
    '.ms-opt:hover,.ms-opt.on{background:#eef4f0!important;color:var(--ms-brand)}' +
    '.ms-vb svg,.ms-vo svg{width:16px;height:16px;fill:#666;display:block}.ms-f.open .ms-vb svg,.ms-vb:hover svg{fill:var(--ms-brand)}' +
    '.ms-vo{display:block!important;padding:7px 12px!important}.ms-vo.on,.ms-vo:hover{background:#eef4f0!important}.ms-vo.on svg{fill:var(--ms-brand)}' +
    '.ms-pop.ms-vp{min-width:0;padding:6px 0}' +
    '.ms-chk{display:flex!important;align-items:center;gap:9px;padding:5px 0;white-space:nowrap;cursor:pointer;color:#222;margin:0!important;font-size:14px}' +
    '.ms-chk input{-webkit-appearance:none;appearance:none;width:16px;height:16px;border:1px solid #bbb;border-radius:0;margin:0;background:#fff;position:relative;flex:0 0 16px;cursor:pointer;opacity:1;display:inline-block}' +
    '.ms-chk input:checked{background:var(--ms-brand);border-color:var(--ms-brand)}' +
    '.ms-chk input:checked:after{content:"";position:absolute;left:4px;top:1px;width:5px;height:9px;border:solid #fff;border-width:0 2px 2px 0;transform:rotate(45deg)}' +
    '.ms-chk sup{color:#999;font-size:10px;vertical-align:super}' +
    /* фільтр ціни */
    '.ms-pf{display:flex;align-items:center;gap:8px;margin:2px 0 12px}' +
    '.ms-pf input{width:76px;height:32px;border:1px solid #ccc;border-radius:0;padding:0 8px;margin:0;font:inherit;font-size:14px;color:#222;background:#fff;box-shadow:none;-moz-appearance:textfield}' +
    '.ms-pf input::-webkit-outer-spin-button,.ms-pf input::-webkit-inner-spin-button{-webkit-appearance:none;margin:0}' +
    '.ms-pf input:focus{border-color:var(--ms-brand);outline:none}.ms-pf i{color:#bbb;font-style:normal}' +
    '.ms-ok{border:1px solid #ccc!important;height:36px!important;padding:0 12px!important;color:#222;background:#fff!important}.ms-ok:hover{border-color:var(--ms-brand)!important;color:var(--ms-brand)}' +
    '.ms-rg{position:relative;height:16px;margin:0 0 4px}' +
    '.ms-rg .t{position:absolute;left:8px;right:8px;top:7px;height:2px;background:#ddd}.ms-rg .f{position:absolute;top:6px;height:4px;background:var(--ms-brand)}' +
    '.ms-rg input{position:absolute;left:0;top:0;width:100%;height:16px;margin:0;padding:0;background:transparent;-webkit-appearance:none;appearance:none;pointer-events:none;border:0;box-shadow:none}' +
    '.ms-rg input::-webkit-slider-runnable-track{background:transparent;border:0;height:16px}' +
    '.ms-rg input::-moz-range-track{background:transparent;border:0}' +
    '.ms-rg input::-webkit-slider-thumb{-webkit-appearance:none;pointer-events:auto;width:16px;height:16px;background:#fff;border:1px solid #999;border-radius:0;cursor:pointer}' +
    '.ms-rg input::-moz-range-thumb{pointer-events:auto;width:14px;height:14px;background:#fff;border:1px solid #999;border-radius:0;cursor:pointer}' +
    /* активні фільтри */
    '.ms-chips{display:flex;flex-wrap:wrap;gap:8px;width:100%;padding:0 0 10px}' +
    '.ms-chip{display:inline-flex!important;align-items:center;gap:5px;border:1px solid #bbb!important;background:#fff!important;padding:2px 7px!important;font-size:12px;color:#222}' +
    '.ms-chip:before{content:"\\00d7";font-size:15px;line-height:1}.ms-chip:hover{border-color:var(--ms-brand)!important;color:var(--ms-brand)}' +
    /* сітка */
    '.ms-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:34px 0}' +
    '.ms-card{position:relative;display:flex;flex-direction:column;padding:0 12px;text-align:center}' +
    '.ms-pic{display:flex!important;align-items:center;justify-content:center;height:250px;margin-bottom:14px}' +
    '.ms-pic img{max-width:100%;max-height:100%;object-fit:contain}' +
    '.ms-st0 .ms-pic img,.ms-st0 .ms-thumb{filter:grayscale(1);opacity:.8}' +
    '.ms-sale{position:absolute;top:0;left:12px;z-index:1;background:var(--ms-sale);color:#fff;font-size:12px;line-height:1;padding:5px 7px;border-radius:2px}' +
    '.ms-title{display:-webkit-box!important;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;min-height:2.6em;font-size:15px;line-height:1.3;color:#222!important;margin:0 0 8px}' +
    '.ms-title:hover{color:var(--ms-brand)!important}' +
    '.ms-pr{font-size:16px;font-weight:700;color:#222;margin:0 0 6px;white-space:nowrap}.ms-pr.sale{color:var(--ms-red)}' +
    '.ms-pr s{font-weight:400;font-size:14px;color:#888;margin-left:8px}' +
    '.ms-av{font-size:13px;margin:0 0 10px}.ms-av:before{content:"";display:inline-block;width:7px;height:7px;border-radius:50%;background:currentColor;margin-right:8px;vertical-align:1px}' +
    '.ms-st1 .ms-av,.ms-av.ms-st1{color:var(--ms-stock)}.ms-st2 .ms-av,.ms-av.ms-st2{color:var(--ms-order)}.ms-st0 .ms-av,.ms-av.ms-st0{color:#999}' +
    '.ms-buy{display:block!important;margin-top:auto;background:var(--ms-brand)!important;color:#fff!important;font-weight:700;font-size:15px;line-height:26px;text-align:center}' +
    '.ms-buy:hover{filter:brightness(1.25)}' +
    /* список (таблиця) */
    '.ms-tbl{width:100%;border-collapse:collapse;font-size:14px}' +
    '.ms-tbl th{font-weight:400;color:#888;font-size:12px;text-align:left;padding:10px 6px;border-bottom:1px solid #e3e3e3;white-space:nowrap}' +
    '.ms-tbl td{padding:8px 6px;border-bottom:1px solid #eee;vertical-align:middle}' +
    '.ms-tbl .sku{white-space:nowrap;width:110px}.ms-tbl .ph{width:56px}.ms-thumb{width:44px;height:32px;object-fit:contain;display:block}' +
    '.ms-tbl .nm a{color:#222!important}.ms-tbl .nm a:hover{color:var(--ms-brand)!important}' +
    '.ms-tbl .st{white-space:nowrap;width:150px}.ms-tbl .st .ms-av{margin:0}.ms-tbl .st .ms-av:before{display:none}' +
    '.ms-tbl .pr{white-space:nowrap;text-align:right;width:170px}.ms-tbl .pr s{color:#888;margin-right:8px}.ms-tbl .pr .sale{color:var(--ms-red)}' +
    '.ms-tbl .bt{width:96px;text-align:right}.ms-tbl .bt a{display:inline-block;background:var(--ms-brand);color:#fff!important;padding:0 14px;line-height:28px;font-weight:700;font-size:13px}' +
    /* сторінки */
    '.ms-pg{display:flex;justify-content:center;margin:36px 0 0}' +
    '.ms-pg nav{display:inline-flex;align-items:center;flex-wrap:wrap;justify-content:center;gap:2px;background:#eef4f0;padding:6px 10px;font-size:14px}' +
    '.ms-pg button{min-width:28px;padding:4px 6px!important;color:#222}.ms-pg button:hover{color:var(--ms-brand)}' +
    '.ms-pg button.on{font-weight:700;color:var(--ms-brand);cursor:default}.ms-pg button[disabled]{color:#aaa;cursor:default}' +
    '.ms-pg .nx{display:inline-flex!important;align-items:center;gap:8px;padding:4px 10px!important}.ms-pg .nx svg{width:7px;height:11px;fill:none;stroke:currentColor;stroke-width:2}' +
    '.ms-pg .dt{padding:0 4px;color:#666}' +
    '.ms-empty{text-align:center;color:#555;padding:30px 0 10px;font-size:15px}.ms-empty p{margin:0 0 10px}' +
    '.ms-empty button{color:var(--ms-brand);border-bottom:1px solid currentColor!important}' +
    '.ms-fixed{position:fixed;inset:0;z-index:2147483001;background:#fff;overflow-y:auto}' +
    '.ms-back{display:inline-block;margin:10px 0;color:var(--ms-brand)!important;font-size:14px}' +
    /* захист від загальних стилів шаблону */
    '.ms-res .ms-chk input{-webkit-appearance:none!important;appearance:none!important;display:inline-block!important;position:relative!important;opacity:1!important;visibility:visible!important;width:16px!important;height:16px!important;margin:0!important;padding:0!important;clip:auto!important;pointer-events:auto!important}' +
    '.ms-res .ms-pf input{height:32px!important;width:76px!important;padding:0 8px!important;margin:0!important;line-height:normal!important;border-radius:0!important;box-shadow:none!important}' +
    '.ms-res .ms-rg input{display:block!important;opacity:1!important;visibility:visible!important;border:0!important;box-shadow:none!important;background:transparent!important}' +
    '.ms-res .ms-tbl,.ms-res .ms-tbl th,.ms-res .ms-tbl td{background:none!important;border-left:0!important;border-right:0!important;border-top:0!important;box-shadow:none!important}' +
    '.ms-res .ms-chk:before,.ms-res .ms-chk:after,.ms-res .ms-chk span:before{display:none!important}' +
    '.ms-res img{border:0;box-shadow:none}' +
    '@media (max-width:767px){' +
      '.ms-dd{left:6px!important;right:6px!important;width:auto!important}' +
      '.ms-res{padding:0 12px 30px}.ms-h1{font-size:24px}.ms-sub{margin-bottom:14px}' +
      '.ms-tile{flex-basis:120px;min-height:100px}' +
      '.ms-bar{gap:0 18px;padding:0 10px}.ms-hm{display:none}' +
      '.ms-right{margin-left:0;width:100%;border-top:1px solid #dde7e0;justify-content:space-between}.ms-right .ms-f+.ms-lbl{margin-left:0}' +
      '.ms-pop{left:-10px}.ms-pop.r{right:-10px}' +
      '.ms-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:26px 0}.ms-card{padding:0 6px}' +
      '.ms-pic{height:150px}.ms-title{font-size:14px}.ms-pr{font-size:15px;white-space:normal}.ms-pr s{display:block;margin:2px 0 0}' +
      '.ms-tbl .sku,.ms-tbl .ph,.ms-tbl th.sku,.ms-tbl th.ph{display:none}.ms-tbl .st{width:auto;font-size:12px}.ms-tbl .pr{width:auto}' +
      '.ms-tbl .bt{display:none}' +
    '}';

  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function num(v) { return String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0'); }
  function money(v, cur) { return String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' ' + cur; }

  function Widget(cfg) {
    this.cfg = Object.assign({}, DEFAULTS, cfg || {});
    this.lang = I18N[this.cfg.lang] ? this.cfg.lang : pageLang();
    this.T = I18N[this.lang];
    this.cfg.statusText = Object.assign({}, this.T.st, (cfg && cfg.statusText) || {});
    if (!this.cfg.buyText) this.cfg.buyText = this.T.buy;
    this.engine = null;
    this.loading = null;
    this.input = null;
    this.active = -1;
    this.last = null;
    this.timer = 0;
  }

  // товар у мовній версії сторінки: на /ru/ — посилання на /ru/…
  Widget.prototype.item = function (i) {
    var it = this.engine.item(i);
    if (this.lang === 'ru') {
      var b = this.engine.data.base || '';
      if (b && it.url.indexOf(b) === 0 && it.url.slice(b.length, b.length + 3) !== 'ru/') it.url = b + 'ru/' + it.url.slice(b.length);
    }
    return it;
  };

  Widget.prototype.load = function () {
    var self = this;
    if (this.engine) return Promise.resolve(this.engine);
    if (this.loading) return this.loading;
    var src = root.MetaboSearchIndex
      ? Promise.resolve(root.MetaboSearchIndex)
      : fetch(this.cfg.indexUrl, { cache: 'default' }).then(function (r) { if (!r.ok) throw new Error('index ' + r.status); return r.json(); });
    this.loading = src.then(function (data) {
      self.engine = new Engine(data, { synonyms: self.cfg.synonyms });
      return self.engine;
    }).catch(function (e) { self.loading = null; console.warn('[MetaboSearch]', e); throw e; });
    return this.loading;
  };

  Widget.prototype.init = function () {
    var self = this, doc = document;
    var st = doc.createElement('style'); st.textContent = CSS; doc.head.appendChild(st);
    var rs = doc.documentElement.style;
    rs.setProperty('--ms-brand', this.cfg.brand);
    rs.setProperty('--ms-stock', this.cfg.stock);
    rs.setProperty('--ms-sale', this.cfg.sale);
    rs.setProperty('--ms-order', this.cfg.order);
    rs.setProperty('--ms-red', this.cfg.red);

    this.dd = doc.createElement('div'); this.dd.className = 'ms-dd'; this.dd.hidden = true;
    this.dd.setAttribute('role', 'listbox');
    doc.body.appendChild(this.dd);

    function isOurs(el) { return isProductSearch(el, self.cfg.inputSelector) && !el.closest('.ms-ov'); }

    // Перехоплюємо події поля пошуку раніше за скрипти Хорошопа, щоб їхні підказки не з'являлись
    doc.addEventListener('focusin', function (e) {
      if (!isOurs(e.target)) return;
      self.input = e.target;
      e.target.setAttribute('autocomplete', 'off');
      self.load().then(function () { if (self.input === e.target && e.target.value.trim().length >= self.cfg.minChars) self.suggest(); }).catch(function () {});
    }, true);

    ['input', 'keyup', 'keypress', 'paste', 'change'].forEach(function (type) {
      root.addEventListener(type, function (e) {
        if (!isOurs(e.target) || !self.engine) return;
        e.stopPropagation();
        if (type === 'input' || type === 'paste') {
          self.input = e.target;
          clearTimeout(self.timer);
          self.timer = setTimeout(function () { self.suggest(); }, 60);
        }
      }, true);
    });

    root.addEventListener('keydown', function (e) {
      if (self.passKeys || !isOurs(e.target) || !self.engine) return;
      e.stopPropagation();
      var rows = self.dd.querySelectorAll('.ms-row');
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (self.dd.hidden || !rows.length) return;
        e.preventDefault();
        self.active += e.key === 'ArrowDown' ? 1 : -1;
        if (self.active >= rows.length) self.active = -1;
        if (self.active < -1) self.active = rows.length - 1;
        rows.forEach(function (r, i) { r.classList.toggle('ms-act', i === self.active); });
        if (self.active >= 0) rows[self.active].scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'Enter') {
        if (self.active >= 0 && rows[self.active]) { e.preventDefault(); location.href = rows[self.active].href; return; }
        if (self.cfg.enterOpensResults && e.target.value.trim()) { e.preventDefault(); self.openResults(e.target.value); }
      } else if (e.key === 'Escape') {
        self.hide();
      }
    }, true);

    root.addEventListener('submit', function (e) {
      var inp = e.target.querySelectorAll && Array.prototype.filter.call(
        e.target.querySelectorAll(self.cfg.inputSelector), isOurs)[0];
      if (!inp || !self.engine || !self.cfg.enterOpensResults || !inp.value.trim()) return;
      e.preventDefault(); e.stopPropagation();
      self.openResults(inp.value);
    }, true);

    doc.addEventListener('mousedown', function (e) {
      if (self.dd.hidden) return;
      if (self.dd.contains(e.target) || e.target === self.input) return;
      self.hide();
    }, true);
    root.addEventListener('resize', function () { self.place(); });
    root.addEventListener('scroll', function () { self.place(); }, true);

    root.addEventListener('hashchange', function () { self.onHash(); });
    if (hashQuery() !== null) self.onHash();

    // Попередньо завантажити індекс, коли браузер вільний
    (root.requestIdleCallback || function (f) { setTimeout(f, 2500); })(function () { self.load().catch(function () {}); });
  };

  Widget.prototype.place = function () {
    if (this.dd.hidden || !this.input) return;
    var r = this.input.getBoundingClientRect();
    if (!r.width) { this.hide(); return; }
    var w = Math.max(r.width, Math.min(520, innerWidth - 16));
    var left = Math.min(r.left, innerWidth - w - 8);
    this.dd.style.top = (r.bottom + 6) + 'px';
    this.dd.style.left = Math.max(8, left) + 'px';
    this.dd.style.width = w + 'px';
  };

  Widget.prototype.hide = function () { this.dd.hidden = true; this.active = -1; };

  Widget.prototype.suggest = function () {
    var self = this, q = this.input ? this.input.value : '';
    if (!this.engine || q.trim().length < this.cfg.minChars) { this.hide(); return; }
    var res = this.engine.search(q);
    this.last = { q: q, res: res };
    this.active = -1;
    var html = '';
    if (!res.total) {
      html = '<div class="ms-note">' + this.T.none(esc(q.trim())) + '</div>';
    } else {
      if (res.partial) html += '<div class="ms-note">' + this.T.similar + '</div>';
      var top = res.items.slice(0, this.cfg.maxSuggest);
      for (var i = 0; i < top.length; i++) html += this.rowHtml(this.item(top[i].i));
      html += '<button type="button" class="ms-all">' + this.T.showAll + ' (' + res.total + ')</button>';
    }
    this.dd.innerHTML = html;
    var all = this.dd.querySelector('.ms-all');
    if (all) all.addEventListener('click', function () { self.openResults(q); });
    this.dd.hidden = false;
    this.place();
  };

  Widget.prototype.rowHtml = function (it) {
    var c = this.cfg;
    return '<a class="ms-row ms-st' + it.status + '" role="option" href="' + esc(it.url) + '">' +
      (it.image ? '<img class="ms-img" loading="lazy" alt="" onerror="this.style.visibility=\'hidden\'" src="' + esc(it.image) + '">' : '<span class="ms-img"></span>') +
      '<span class="ms-mid"><span class="ms-name">' + esc(it.name) + '</span>' +
      '<span class="ms-meta">' + this.T.art + ' ' + esc(it.code) + ' · <span class="ms-av ms-st' + it.status + '">' + esc(c.statusText[it.status]) + '</span></span></span>' +
      '<span class="ms-price' + (it.oldPrice > it.price ? ' sale' : '') + '">' + (it.oldPrice > it.price ? '<span class="ms-old">' + money(it.oldPrice, c.currency) + '</span>' : '') + money(it.price, c.currency) + '</span></a>';
  };

  var ICON_GRID = '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="0" y="0" width="4" height="4"/><rect x="6" y="0" width="4" height="4"/><rect x="12" y="0" width="4" height="4"/><rect x="0" y="6" width="4" height="4"/><rect x="6" y="6" width="4" height="4"/><rect x="12" y="6" width="4" height="4"/><rect x="0" y="12" width="4" height="4"/><rect x="6" y="12" width="4" height="4"/><rect x="12" y="12" width="4" height="4"/></svg>';
  var ICON_LIST = '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="0" y="1" width="16" height="1.6"/><rect x="0" y="4.5" width="16" height="1.6"/><rect x="0" y="8" width="16" height="1.6"/><rect x="0" y="11.5" width="16" height="1.6"/><rect x="0" y="15" width="16" height="1"/></svg>';
  var CHEV_R = '<svg viewBox="0 0 7 11" aria-hidden="true"><path d="M1 1l4.5 4.5L1 10"/></svg>';
  var CHEV_L = '<svg viewBox="0 0 7 11" aria-hidden="true"><path d="M6 1L1.5 5.5 6 10"/></svg>';
  var SORT_KEYS = ['rel', 'asc', 'desc', 'name'];

  function priceHtml(it, c) {
    if (it.oldPrice > it.price) return '<div class="ms-pr sale">' + money(it.price, c.currency) + '<s>' + money(it.oldPrice, c.currency) + '</s></div>';
    return '<div class="ms-pr">' + money(it.price, c.currency) + '</div>';
  }

  Widget.prototype.cardHtml = function (it) {
    var c = this.cfg, st = it.status, sale = it.oldPrice > it.price ? Math.round((1 - it.price / it.oldPrice) * 100) : 0;
    return '<li class="ms-card ms-st' + st + '">' +
      (sale >= 1 ? '<span class="ms-sale">−' + sale + '%</span>' : '') +
      '<a class="ms-pic" href="' + esc(it.url) + '">' + (it.image ? '<img loading="lazy" alt="' + esc(it.name) + '" onerror="this.style.visibility=\'hidden\'" src="' + esc(it.image) + '">' : '') + '</a>' +
      '<a class="ms-title" href="' + esc(it.url) + '" title="' + esc(it.name) + '">' + esc(it.name) + '</a>' +
      priceHtml(it, c) +
      '<div class="ms-av">' + esc(c.statusText[st]) + '</div>' +
      (st ? '<a class="ms-buy" href="' + esc(it.url) + '">' + esc(c.buyText) + '</a>' : '') +
      '</li>';
  };

  Widget.prototype.rowHtmlList = function (it) {
    var c = this.cfg, st = it.status;
    return '<tr class="ms-st' + st + '">' +
      '<td class="sku">' + esc(it.code) + '</td>' +
      '<td class="ph"><a href="' + esc(it.url) + '">' + (it.image ? '<img class="ms-thumb" loading="lazy" alt="" onerror="this.style.visibility=\'hidden\'" src="' + esc(it.image) + '">' : '') + '</a></td>' +
      '<td class="nm"><a href="' + esc(it.url) + '">' + esc(it.name) + '</a></td>' +
      '<td class="st"><span class="ms-av ms-st' + st + '">' + esc(c.statusText[st]) + '</span></td>' +
      '<td class="pr">' + (it.oldPrice > it.price ? '<s>' + money(it.oldPrice, c.currency) + '</s><span class="sale">' + money(it.price, c.currency) + '</span>' : money(it.price, c.currency)) + '</td>' +
      '<td class="bt">' + (st ? '<a href="' + esc(it.url) + '">' + esc(c.buyText) + '</a>' : '') + '</td></tr>';
  };

  // ---- стан сторінки результатів живе в адресі: #search=запит&page=2&st=1,2&pmin=..&pmax=..&cat=..&sort=..
  function readHash() {
    var h = location.hash || '';
    if (h.indexOf('#search=') !== 0) return null;
    var p;
    try { p = new URLSearchParams(h.slice(1)); } catch (e) { return null; }
    var num = function (k) { var v = p.get(k); return v === null || v === '' || isNaN(+v) ? null : +v; };
    return {
      q: p.get('search') || '',
      page: Math.max(1, num('page') || 1),
      cat: num('cat') || 0,
      st: (p.get('st') || '').split(',').filter(function (x) { return x !== '' && !isNaN(+x); }).map(Number),
      pmin: num('pmin'), pmax: num('pmax'),
      sort: p.get('sort') || 'rel'
    };
  }
  function hashOf(s) {
    var p = new URLSearchParams();
    p.set('search', s.q);
    if (s.page > 1) p.set('page', s.page);
    if (s.cat) p.set('cat', s.cat);
    if (s.st.length) p.set('st', s.st.join(','));
    if (s.pmin !== null) p.set('pmin', s.pmin);
    if (s.pmax !== null) p.set('pmax', s.pmax);
    if (s.sort !== 'rel') p.set('sort', s.sort);
    return '#' + p.toString();
  }
  function hashQuery() { var s = readHash(); return s ? s.q : null; }

  Widget.prototype.openResults = function (q) {
    q = String(q || '').trim();
    if (!q) return;
    clearTimeout(this.timer);
    this.hide();
    if (this.input) this.input.blur();
    var h = hashOf({ q: q, page: 1, cat: 0, st: [], pmin: null, pmax: null, sort: 'rel' });
    var inp = this.input;
    if (location.hash === h) this.onHash(); else location.hash = h;
    var self = this;
    setTimeout(function () { self.closeSiteSearch(inp); }, 60);
  };

  // Мобільна версія Хорошопа відкриває пошук у шторці на весь екран, і після Enter вона лишалась поверх результатів.
  // Закриваємо її рідною кнопкою «×» (з порожнім полем вона закриває шторку).
  function shown(el) { return !!(el && el.getClientRects && el.getClientRects().length); }
  // справжнє «натискання»: частина скриптів слухає mousedown/pointerup, а не лише click
  function press(el) {
    var opt = { bubbles: true, cancelable: true, view: root };
    ['pointerdown', 'mousedown', 'pointerup', 'mouseup'].forEach(function (t) {
      try {
        var E = t.indexOf('pointer') === 0 && root.PointerEvent ? root.PointerEvent : root.MouseEvent;
        el.dispatchEvent(new E(t, opt));
      } catch (e) {}
    });
    el.click();
  }
  // кнопка «×» біля поля: спершу сусіди поля праворуч, потім за назвою/класом поруч
  function clearButton(inp) {
    var sel = '[aria-label*="Очист"],[title*="Очист"],[aria-label*="Закри"],[aria-label*="Закры"],[class*="clear"],[class*="close"],[class*="reset"]';
    var isBtn = function (el) {
      return shown(el) && el.type !== 'submit' && (el.matches('button,[role=button],a,span,i,svg,div') ) &&
        (el.matches(sel) || el.matches('button,[role=button]') || !!el.querySelector('svg'));
    };
    for (var el = inp.nextElementSibling; el; el = el.nextElementSibling) if (isBtn(el)) return el;
    var box = inp.parentNode;
    for (var k = 0; k < 4 && box && box.querySelectorAll; k++, box = box.parentNode) {
      var list = box.querySelectorAll(sel);
      for (var j = 0; j < list.length; j++) if (shown(list[j]) && list[j] !== inp && !list[j].contains(inp)) return list[j];
    }
    return null;
  }
  Widget.prototype.closeSiteSearch = function (inp) {
    if (!inp || !shown(inp) || root.innerWidth > 1024) return;
    var btn = clearButton(inp), self = this, tries = 0;
    if (!btn) return;
    (function step() {
      if (!shown(inp) || !shown(btn) || tries >= 3) {
        var st = readHash();
        if (st) inp.value = st.q;   // щоб при наступному відкритті пошуку було видно запит
        return;
      }
      tries++;
      inp.value = '';
      self.passKeys = true;
      try { if (tries === 3) inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true })); else press(btn); }
      finally { self.passKeys = false; }
      setTimeout(step, 90);
    })();
  };

  Widget.prototype.onHash = function () {
    var s = readHash(), self = this;
    if (!s) { this.closeResults(); return; }
    this.load().then(function () { self.showResults(s); }).catch(function () {});
  };

  // зміна фільтрів: оновлюємо адресу без нового запису в історії і перемальовуємо
  Widget.prototype.update = function () {
    var h = hashOf(this.state);
    try { history.replaceState(history.state, '', h); } catch (e) {}
    this.renderResults();
  };

  Widget.prototype.mountResults = function () {
    var self = this, doc = document;
    if (!this.res) {
      this.res = doc.createElement('section');
      this.res.className = 'ms-res';
      this.res.setAttribute('aria-label', this.T.region);
      this.res.addEventListener('click', function (e) { self.onResClick(e); });
      this.res.addEventListener('change', function (e) { self.onResChange(e); });
      this.res.addEventListener('input', function (e) { self.onResInput(e); });
      this.res.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && e.target.closest('.ms-pf')) { e.preventDefault(); self.applyPrice(); }
        if (e.key === 'Escape') { self.openF = null; self.syncOpen(); }
      });
      doc.addEventListener('click', function (e) {
        if (self.openF && self.res && !e.target.closest('.ms-res .ms-f')) { self.openF = null; self.syncOpen(); }
      });
    }
    if (this.res.parentNode) return;
    var box = doc.querySelector(this.cfg.resultsContainer);
    this.hiddenEls = [];
    if (box) {
      for (var i = 0; i < box.children.length; i++) {
        var el = box.children[i];
        this.hiddenEls.push([el, el.style.display]);
        el.style.display = 'none';
      }
      box.appendChild(this.res);
      this.res.classList.remove('ms-fixed');
    } else {
      this.res.classList.add('ms-fixed');   // на сторінках без <main> — поверх сайту
      doc.body.appendChild(this.res);
    }
    this.origTitle = doc.title;
  };

  Widget.prototype.showResults = function (s) {
    var doc = document, prevQ = this.state && this.state.q, prevPage = this.state && this.state.page;
    var mounted = this.res && this.res.parentNode;
    this.mountResults();
    clearTimeout(this.timer);
    this.hide();
    this.state = s;
    this.openF = null;
    if (!this.view) { try { this.view = localStorage.getItem('msView'); } catch (e) {} }
    if (this.view !== 'list') this.view = 'grid';
    doc.title = this.T.title + s.q;
    doc.querySelectorAll(this.cfg.inputSelector).forEach(function (inp) { if (isProductSearch(inp) && !inp.closest('.ms-res')) inp.value = s.q; });
    this.renderResults();
    if (!mounted || prevQ !== s.q) {
      root.scrollTo(0, 0);
      if (typeof root.gtag === 'function') root.gtag('event', 'search', { search_term: s.q });
    } else if (prevPage !== s.page) {
      var bar = this.res.querySelector('.ms-bar') || this.res;
      var top = bar.getBoundingClientRect().top + root.scrollY - 80;
      if (root.scrollY > top) root.scrollTo(0, Math.max(0, top));
    }
  };

  Widget.prototype.leave = function () {
    if (history.length > 1) history.back(); else { location.hash = ''; this.closeResults(); }
  };

  Widget.prototype.closeResults = function () {
    if (!this.res || !this.res.parentNode) return;
    this.res.parentNode.removeChild(this.res);
    (this.hiddenEls || []).forEach(function (p) { p[0].style.display = p[1]; });
    this.hiddenEls = [];
    this.state = null;
    if (this.origTitle) document.title = this.origTitle;
  };

  Widget.prototype.syncOpen = function () {
    var self = this;
    if (!this.res) return;
    this.res.querySelectorAll('.ms-f').forEach(function (f) {
      var on = f.getAttribute('data-f') === self.openF;
      f.classList.toggle('open', on);
      var b = f.querySelector('.ms-fb'); if (b) b.setAttribute('aria-expanded', on ? 'true' : 'false');
    });
  };

  Widget.prototype.onResClick = function (e) {
    var t = e.target, s = this.state, el;
    if ((el = t.closest('.ms-fb'))) {
      var key = el.parentNode.getAttribute('data-f');
      this.openF = this.openF === key ? null : key;
      this.syncOpen();
      return;
    }
    if ((el = t.closest('.ms-ok'))) { this.applyPrice(); return; }
    if ((el = t.closest('[data-sort]'))) { s.sort = el.getAttribute('data-sort'); s.page = 1; this.openF = null; this.update(); return; }
    if ((el = t.closest('[data-view]'))) {
      this.view = el.getAttribute('data-view');
      try { localStorage.setItem('msView', this.view); } catch (err) {}
      this.openF = null; this.renderResults(); return;
    }
    if ((el = t.closest('[data-cat]'))) { var id = +el.getAttribute('data-cat'); s.cat = s.cat === id ? 0 : id; s.page = 1; this.update(); return; }
    if ((el = t.closest('[data-clear]'))) {
      var what = el.getAttribute('data-clear');
      if (what === 'all') { s.cat = 0; s.st = []; s.pmin = s.pmax = null; }
      else if (what === 'price') { s.pmin = s.pmax = null; }
      else if (what === 'cat') { s.cat = 0; }
      else if (what.indexOf('st') === 0) { var v = +what.slice(2); s.st = s.st.filter(function (x) { return x !== v; }); }
      s.page = 1; this.update(); return;
    }
    if ((el = t.closest('[data-page]'))) {
      if (el.disabled || el.classList.contains('on')) return;
      location.hash = hashOf(Object.assign({}, s, { page: +el.getAttribute('data-page') })); return;
    }
    if ((el = t.closest('.ms-back'))) { e.preventDefault(); this.leave(); }
  };

  Widget.prototype.onResChange = function (e) {
    var t = e.target, s = this.state;
    if (t.name === 'ms-st') {
      var v = +t.value;
      s.st = t.checked ? s.st.concat([v]).filter(function (x, i, a) { return a.indexOf(x) === i; }) : s.st.filter(function (x) { return x !== v; });
      s.page = 1; this.openF = 'st'; this.update();
    } else if (t.name === 'ms-rmin' || t.name === 'ms-rmax') {
      this.applyPrice();
    }
  };

  // рух повзунка: оновлюємо поля й зелену смужку без перемальовування сторінки
  Widget.prototype.onResInput = function (e) {
    var t = e.target;
    if (t.name !== 'ms-rmin' && t.name !== 'ms-rmax') return;
    var box = t.closest('.ms-pop'), a = box.querySelector('[name=ms-rmin]'), b = box.querySelector('[name=ms-rmax]');
    if (+a.value > +b.value) { if (t === a) a.value = b.value; else b.value = a.value; }
    box.querySelector('[name=ms-pmin]').value = a.value;
    box.querySelector('[name=ms-pmax]').value = b.value;
    this.paintRange(box);
  };

  Widget.prototype.paintRange = function (box) {
    var a = box.querySelector('[name=ms-rmin]'), b = box.querySelector('[name=ms-rmax]'), f = box.querySelector('.ms-rg .f');
    if (!a || !f) return;
    var lo = +a.min, hi = +a.max, span = hi - lo || 1;
    var l = (a.value - lo) / span, r = (b.value - lo) / span;
    f.style.left = 'calc(8px + (100% - 16px) * ' + l + ')';
    f.style.width = 'calc((100% - 16px) * ' + Math.max(0, r - l) + ')';
  };

  Widget.prototype.applyPrice = function () {
    var box = this.res.querySelector('[data-f=price] .ms-pop'), s = this.state;
    if (!box) return;
    var lo = +box.getAttribute('data-lo'), hi = +box.getAttribute('data-hi');
    var a = parseInt(box.querySelector('[name=ms-pmin]').value, 10), b = parseInt(box.querySelector('[name=ms-pmax]').value, 10);
    if (isNaN(a)) a = lo; if (isNaN(b)) b = hi;
    if (a > b) { var x = a; a = b; b = x; }
    s.pmin = a > lo ? a : null;
    s.pmax = b < hi ? b : null;
    s.page = 1; this.openF = null; this.update();
  };

  Widget.prototype.renderResults = function () {
    var self = this, s = this.state, c = this.cfg, eng = this.engine;
    if (!eng || !s) return;
    var D = eng.data.items;
    var res = eng.search(s.q);
    var all = res.items.map(function (r) { return r.i; });
    var stOf = function (i) { return +D[i][6] || 0; };
    var inPrice = function (i) { var p = D[i][4]; return (s.pmin === null || p >= s.pmin) && (s.pmax === null || p <= s.pmax); };
    var inSt = function (i) { return !s.st.length || s.st.indexOf(stOf(i)) >= 0; };
    var inCat = function (i) { return !s.cat || D[i][3] === s.cat; };

    var list = all.filter(function (i) { return inPrice(i) && inSt(i) && inCat(i); });
    var stCount = { 1: 0, 2: 0, 0: 0 };
    all.forEach(function (i) { if (inPrice(i) && inCat(i)) stCount[stOf(i)]++; });
    var catCount = {}, catImg = {}, catRank = {}, rank = 0;
    all.forEach(function (i) {
      if (!inPrice(i) || !inSt(i)) return;
      var k = D[i][3]; catCount[k] = (catCount[k] || 0) + 1;
      if (catRank[k] === undefined) catRank[k] = rank++;
      if (catImg[k] === undefined && D[i][7]) catImg[k] = i;
    });
    var priceBase = all.filter(function (i) { return inSt(i) && inCat(i); }).map(function (i) { return D[i][4]; });
    var lo = priceBase.length ? Math.floor(Math.min.apply(null, priceBase)) : 0;
    var hi = priceBase.length ? Math.ceil(Math.max.apply(null, priceBase)) : 0;

    if (s.sort === 'asc') list.sort(function (a, b) { return D[a][4] - D[b][4]; });
    else if (s.sort === 'desc') list.sort(function (a, b) { return D[b][4] - D[a][4]; });
    else if (s.sort === 'name') list.sort(function (a, b) { return String(D[a][1]).localeCompare(String(D[b][1]), self.T.locale); });

    var per = c.pageSize, pages = Math.max(1, Math.ceil(list.length / per));
    if (s.page > pages) s.page = pages;
    var shown = list.slice((s.page - 1) * per, s.page * per);
    var hasFilters = s.cat || s.st.length || s.pmin !== null || s.pmax !== null;

    var T = this.T, h = '';
    if (this.res.classList.contains('ms-fixed')) h += '<a href="#" class="ms-back">' + T.back + '</a>';
    h += '<nav class="ms-bc" aria-label="breadcrumbs"><a href="' + T.homeUrl + '">' + T.home + '</a>' + CHEV_R + '<span>' + T.h1 + '</span></nav>';
    h += '<h1 class="ms-h1">' + T.h1 + ' «' + esc(s.q) + '»</h1>';

    if (!all.length) {
      h += '<div class="ms-empty"><p>' + T.sorry(esc(s.q)) + '</p>' +
        '<p>' + T.tip + '</p>' +
        (c.phone ? '<p>' + T.call(esc(c.phone)) + '</p>' : '') + '</div>';
      this.res.innerHTML = h;
      return;
    }

    h += '<p class="ms-sub">' + (res.partial ? T.similarSub : '') +
      T.found + ' ' + list.length + ' ' + plural(list.length, T.plural) + '</p>';

    // плитки категорій (як підкатегорії в каталозі)
    var cats = Object.keys(catCount).map(function (k) { return { id: +k, n: catCount[k] }; }).sort(function (a, b) {
      // найрелевантніші категорії першими; дрібні (1–2 товари) — у кінець, якщо категорій багато
      var many = Object.keys(catCount).length > 3, sa = many && a.n < 3, sb = many && b.n < 3;
      return (sa - sb) || (catRank[a.id] - catRank[b.id]);
    });
    if (cats.length > 1 || s.cat) {
      if (s.cat && !catCount[s.cat]) cats.unshift({ id: s.cat, n: 0 });
      h += '<div class="ms-tiles">' + cats.slice(0, 12).map(function (k) {
        var im = catImg[k.id] !== undefined ? self.item(catImg[k.id]).image : '';
        return '<button type="button" class="ms-tile' + (s.cat === k.id ? ' on' : '') + '" data-cat="' + k.id + '">' +
          (im ? '<img loading="lazy" alt="" onerror="this.style.visibility=\'hidden\'" src="' + esc(im) + '">' : '') +
          '<span>' + esc((eng.cats[k.id] || ['?'])[0]) + '</span><small>' + k.n + '</small></button>';
      }).join('') + '</div>';
    }

    // панель: фільтр ціни, наявність, сортування, відображення
    var vmin = s.pmin !== null ? Math.max(lo, Math.min(hi, s.pmin)) : lo;
    var vmax = s.pmax !== null ? Math.max(lo, Math.min(hi, s.pmax)) : hi;
    var sortName = T.sorts[Math.max(0, SORT_KEYS.indexOf(s.sort))];
    h += '<div class="ms-bar">' +
      '<span class="ms-lbl ms-hm">' + T.filter + '</span>' +
      '<div class="ms-f' + (s.pmin !== null || s.pmax !== null ? ' on' : '') + '" data-f="price"><button type="button" class="ms-fb" aria-haspopup="true">' + T.price + ', ' + esc(c.currency) + '</button>' +
        '<div class="ms-pop" data-lo="' + lo + '" data-hi="' + hi + '">' +
          '<div class="ms-pf"><input type="number" inputmode="numeric" name="ms-pmin" aria-label="' + T.from + '" value="' + vmin + '" min="' + lo + '" max="' + hi + '"><i>—</i>' +
          '<input type="number" inputmode="numeric" name="ms-pmax" aria-label="' + T.to + '" value="' + vmax + '" min="' + lo + '" max="' + hi + '"><button type="button" class="ms-ok">' + T.ok + '</button></div>' +
          '<div class="ms-rg"><div class="t"></div><div class="f"></div>' +
          '<input type="range" name="ms-rmin" aria-label="' + T.from + '" min="' + lo + '" max="' + hi + '" step="1" value="' + vmin + '">' +
          '<input type="range" name="ms-rmax" aria-label="' + T.to + '" min="' + lo + '" max="' + hi + '" step="1" value="' + vmax + '"></div>' +
        '</div></div>' +
      '<div class="ms-f' + (s.st.length ? ' on' : '') + '" data-f="st"><button type="button" class="ms-fb" aria-haspopup="true">' + T.avail + '</button><div class="ms-pop">' +
        [1, 2, 0].map(function (k) {
          var on = s.st.indexOf(k) >= 0;
          if (!stCount[k] && !on) return '';
          return '<label class="ms-chk"><input type="checkbox" name="ms-st" value="' + k + '"' + (on ? ' checked' : '') + '>' + esc(c.statusText[k]) + ' <sup>' + stCount[k] + '</sup></label>';
        }).join('') +
      '</div></div>' +
      '<div class="ms-right">' +
        '<span class="ms-lbl">' + T.sort + '</span>' +
        '<div class="ms-f" data-f="sort"><button type="button" class="ms-fb" aria-haspopup="true">' + sortName + '</button><div class="ms-pop r">' +
          SORT_KEYS.map(function (k, j) { return '<button type="button" class="ms-opt' + (k === s.sort ? ' on' : '') + '" data-sort="' + k + '">' + T.sorts[j] + '</button>'; }).join('') +
        '</div></div>' +
        '<span class="ms-lbl ms-hm">' + T.view + ':</span>' +
        '<div class="ms-f" data-f="view"><button type="button" class="ms-fb ms-vb" aria-haspopup="true" aria-label="' + T.view + '">' + (this.view === 'list' ? ICON_LIST : ICON_GRID) + '</button><div class="ms-pop r ms-vp">' +
          '<button type="button" class="ms-vo' + (this.view === 'grid' ? ' on' : '') + '" data-view="grid" title="' + T.grid + '" aria-label="' + T.grid + '">' + ICON_GRID + '</button>' +
          '<button type="button" class="ms-vo' + (this.view === 'list' ? ' on' : '') + '" data-view="list" title="' + T.list + '" aria-label="' + T.list + '">' + ICON_LIST + '</button>' +
        '</div></div>' +
      '</div>';
    if (hasFilters) {
      h += '<div class="ms-chips"><button type="button" class="ms-chip" data-clear="all">' + T.clear + '</button>' +
        (s.pmin !== null || s.pmax !== null ? '<button type="button" class="ms-chip" data-clear="price">' +
          T.chipPrice + (s.pmin !== null ? T.chipFrom + num(s.pmin) : '') + (s.pmax !== null ? T.chipTo + num(s.pmax) : '') + ' ' + esc(c.currency) + '</button>' : '') +
        s.st.map(function (k) { return '<button type="button" class="ms-chip" data-clear="st' + k + '">' + esc(c.statusText[k]) + '</button>'; }).join('') +
        (s.cat ? '<button type="button" class="ms-chip" data-clear="cat">' + esc((eng.cats[s.cat] || [''])[0]) + '</button>' : '') +
        '</div>';
    }
    h += '</div>';

    // товари
    if (!list.length) {
      h += '<div class="ms-empty"><p>' + T.noFilter + '</p><button type="button" data-clear="all">' + T.reset + '</button></div>';
    } else if (this.view === 'list') {
      h += '<table class="ms-tbl"><thead><tr><th class="sku">' + T.thSku + '</th><th class="ph"></th><th>' + T.thName + '</th><th class="st">' + T.thSt + '</th><th class="pr">' + T.thPrice + '</th><th class="bt"></th></tr></thead><tbody>' +
        shown.map(function (i) { return self.rowHtmlList(self.item(i)); }).join('') + '</tbody></table>';
    } else {
      h += '<ul class="ms-grid">' + shown.map(function (i) { return self.cardHtml(self.item(i)); }).join('') + '</ul>';
    }

    // нумерація сторінок
    if (pages > 1) {
      var p = s.page, nums = [], from = Math.max(1, Math.min(p - 2, pages - 5)), to = Math.min(pages, Math.max(p + 2, 6));
      if (from > 1) { nums.push(1); if (from > 2) nums.push('…'); }
      for (var n = from; n <= to; n++) nums.push(n);
      if (to < pages) { if (to < pages - 1) nums.push('…'); nums.push(pages); }
      h += '<div class="ms-pg"><nav aria-label="' + T.pages + '">' +
        '<button type="button" class="nx" data-page="' + (p - 1) + '"' + (p === 1 ? ' disabled' : '') + '>' + CHEV_L + T.prev + '</button>' +
        nums.map(function (x) {
          return x === '…' ? '<span class="dt">…</span>' : '<button type="button" data-page="' + x + '"' + (x === p ? ' class="on" aria-current="page"' : '') + '>' + x + '</button>';
        }).join('') +
        '<button type="button" class="nx" data-page="' + (p + 1) + '"' + (p === pages ? ' disabled' : '') + '>' + T.next + CHEV_R + '</button>' +
        '</nav></div>';
    }

    this.res.innerHTML = h;
    var pop = this.res.querySelector('[data-f=price] .ms-pop');
    if (pop) this.paintRange(pop);
    this.syncOpen();
  };

  function plural(n, f) {
    var a = n % 10, b = n % 100;
    if (a === 1 && b !== 11) return f[0];
    if (a >= 2 && a <= 4 && (b < 12 || b > 14)) return f[1];
    return f[2];
  }

  // Автозапуск у браузері
  if (typeof document !== 'undefined' && root.MetaboSearchConfig !== false && !isCheckout()) {
    var start = function () {
      var w = new Widget(root.MetaboSearchConfig || {});
      root.MetaboSearchWidget = w;
      w.init();
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  }

  return { Engine: Engine, Widget: Widget, normalize: normalize, stem: stem, swapLayout: swapLayout };
});
