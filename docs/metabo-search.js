/*!
 * MetaboUA Smart Search v1.0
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
      this.avail[d] = it[6] ? 1 : 0;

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
        if (!self.avail[d]) score *= 0.75;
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
      price: it[4], oldPrice: it[5], available: !!it[6],
      image: it[7] ? (/^https?:/.test(it[7]) ? it[7] : img + it[7]) : '',
      url: /^https?:/.test(it[8]) ? it[8] : base + it[8]
    };
  };

  /* ===================================================================
   * 5. ВІДЖЕТ ДЛЯ САЙТУ
   * =================================================================== */
  var DEFAULTS = {
    indexUrl: '',
    inputSelector: 'input[name="q"], input[name="search"], input[type="search"], form[action*="search"] input[type="text"], input.search__input, input.search-input, input[placeholder*="пошук"], input[placeholder*="поиск"]',
    resultsContainer: 'main, #main',   // куди вставляти сторінку результатів (між шапкою і футером сайту)
    maxSuggest: 8,
    minChars: 2,
    pageSize: 24,
    currency: 'грн',
    inStockText: 'В наявності',
    outOfStockText: 'Під замовлення',
    buyText: 'Купити',
    enterOpensResults: true,
    synonyms: [],
    brand: '#0b5a2b',     // зелений сайту (кнопки, заголовки)
    stock: '#2e8b57',     // колір «В наявності»
    sale: '#e8471b'       // плашка знижки
  };

  var CSS = '' +
    /* підказки під полем */
    '.ms-dd{position:fixed;z-index:2147483000;background:#fff;border:1px solid #e3e3e3;border-radius:6px;box-shadow:0 12px 32px rgba(0,0,0,.14);overflow:hidden;font-family:inherit;font-size:14px;line-height:1.35;color:#222;max-height:75vh;overflow-y:auto;text-align:left}' +
    '.ms-dd[hidden]{display:none!important}' +
    '.ms-row{display:flex;gap:12px;align-items:center;padding:8px 12px;text-decoration:none!important;color:#222!important;border-bottom:1px solid #f2f2f2}' +
    '.ms-row:last-child{border-bottom:0}.ms-row.ms-act,.ms-row:hover{background:#f2f6f3}' +
    '.ms-img{width:48px;height:48px;flex:0 0 48px;object-fit:contain;background:#fff}' +
    '.ms-mid{flex:1;min-width:0}.ms-name{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}' +
    '.ms-meta{font-size:12px;color:#888;margin-top:2px}.ms-out{color:#888}.ms-in{color:var(--ms-stock)}' +
    '.ms-price{white-space:nowrap;font-weight:700;text-align:right}.ms-old{display:block;font-weight:400;font-size:12px;color:#999;text-decoration:line-through}' +
    '.ms-note{padding:10px 12px;color:#666;font-size:13px;background:#fafafa;border-bottom:1px solid #f0f0f0}' +
    '.ms-all{display:block;width:100%;padding:11px 12px;border:0;background:#f2f6f3;color:var(--ms-brand);font:inherit;font-weight:700;cursor:pointer;text-align:center}' +
    '.ms-all:hover{background:#e6efe9}' +
    /* сторінка результатів — у стилі каталогу сайту */
    '.ms-res{max-width:1240px;margin:0 auto;padding:30px 20px 40px;font-family:inherit;color:#222;box-sizing:border-box}' +
    '.ms-res *{box-sizing:border-box}' +
    '.ms-bc{text-align:center;font-size:12px;color:#777;margin-bottom:12px}.ms-bc a{color:#777;text-decoration:none}.ms-bc a:hover{color:var(--ms-brand)}.ms-bc span{margin:0 8px}' +
    '.ms-h1{text-align:center;color:var(--ms-brand);font-size:32px;font-weight:400;line-height:1.2;margin:0 0 6px}' +
    '.ms-sub{text-align:center;color:#777;font-size:14px;margin:0 0 22px}' +
    '.ms-bar{display:flex;flex-wrap:wrap;gap:10px 24px;align-items:center;background:#eef3f0;padding:10px 15px;margin-bottom:24px;font-size:14px}' +
    '.ms-bar select{-webkit-appearance:auto;appearance:auto;font:inherit;font-size:14px;color:#222;background:transparent;border:0;padding:4px 2px;margin:0;cursor:pointer;max-width:100%;height:auto;width:auto;box-shadow:none}' +
    '.ms-bar label{display:inline-flex!important;align-items:center;gap:6px;cursor:pointer;margin:0;white-space:nowrap;font-size:14px;color:#222}' +
    '.ms-bar input[type=checkbox]{-webkit-appearance:auto;appearance:auto;width:16px;height:16px;margin:0;position:static;opacity:1;accent-color:var(--ms-brand);display:inline-block}' +
    '.ms-bar .ms-sort{margin-left:auto}' +
    '.ms-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));margin:0;padding:0;list-style:none}' +
    '.ms-card{position:relative;display:flex;flex-direction:column;padding:15px 15px 25px;border-right:1px solid #eee;border-bottom:1px solid #eee;background:#fff;text-align:center}' +
    '.ms-card:nth-child(4n){border-right:0}' +
    '.ms-pic{display:flex;align-items:center;justify-content:center;height:220px;margin-bottom:15px}.ms-pic img{max-width:100%;max-height:220px;object-fit:contain}' +
    '.ms-sale{position:absolute;top:15px;left:15px;background:var(--ms-sale);color:#fff;font-size:13px;line-height:1;padding:5px 8px;border-radius:3px;z-index:1}' +
    '.ms-title{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;min-height:2.7em;font-size:15px;line-height:1.35;color:#222!important;text-decoration:none!important;margin-bottom:8px}' +
    '.ms-title:hover{color:var(--ms-brand)!important}' +
    '.ms-pr{font-size:16px;font-weight:700;margin-bottom:6px}.ms-pr s{font-weight:400;font-size:13px;color:#999;margin-right:8px}' +
    '.ms-av{font-size:13px;margin-bottom:10px}.ms-av:before{content:"";display:inline-block;width:7px;height:7px;border-radius:50%;background:currentColor;margin-right:7px;vertical-align:1px}' +
    '.ms-av.ms-in{color:var(--ms-stock)}.ms-av.ms-out{color:#999}' +
    '.ms-buy{display:block;margin-top:auto;background:var(--ms-brand);color:#fff!important;font-weight:700;font-size:15px;line-height:28px;text-decoration:none!important;text-align:center}' +
    '.ms-buy:hover{filter:brightness(1.15)}' +
    '.ms-more{display:block;margin:30px auto 0;padding:12px 36px;border:1px solid var(--ms-brand);color:var(--ms-brand);background:#fff;font:inherit;font-weight:700;cursor:pointer}' +
    '.ms-more:hover{background:var(--ms-brand);color:#fff}' +
    '.ms-empty{text-align:center;color:#666;padding:30px 0}' +
    '.ms-fixed{position:fixed;inset:0;z-index:2147483001;background:#fff;overflow-y:auto}' +
    '.ms-back{display:inline-block;margin-bottom:10px;color:var(--ms-brand);text-decoration:none;font-size:14px}' +
    '@media (max-width:900px){.ms-grid{grid-template-columns:repeat(3,minmax(0,1fr))}.ms-card:nth-child(4n){border-right:1px solid #eee}.ms-card:nth-child(3n){border-right:0}}' +
    '@media (max-width:600px){.ms-dd{left:6px!important;right:6px!important;width:auto!important}.ms-res{padding:16px 10px 30px}.ms-h1{font-size:24px}' +
    '.ms-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.ms-card,.ms-card:nth-child(3n),.ms-card:nth-child(4n){border-right:1px solid #eee;padding:10px 8px 16px}.ms-card:nth-child(2n){border-right:0}' +
    '.ms-pic{height:140px}.ms-pic img{max-height:140px}.ms-title{font-size:14px}.ms-bar .ms-sort{margin-left:0}}';

  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function money(v, cur) { return String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' ' + cur; }

  function Widget(cfg) {
    this.cfg = Object.assign({}, DEFAULTS, cfg || {});
    this.engine = null;
    this.loading = null;
    this.input = null;
    this.active = -1;
    this.last = null;
    this.timer = 0;
  }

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

    this.dd = doc.createElement('div'); this.dd.className = 'ms-dd'; this.dd.hidden = true;
    this.dd.setAttribute('role', 'listbox');
    doc.body.appendChild(this.dd);

    function isOurs(el) { return el && el.matches && el.matches(self.cfg.inputSelector) && !el.closest('.ms-ov'); }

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
      if (!isOurs(e.target) || !self.engine) return;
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
      var inp = e.target.querySelector && e.target.querySelector(self.cfg.inputSelector);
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
      html = '<div class="ms-note">Нічого не знайдено за запитом «' + esc(q.trim()) + '». Спробуйте інше слово або артикул.</div>';
    } else {
      if (res.partial) html += '<div class="ms-note">Точних збігів немає — схожі товари:</div>';
      var top = res.items.slice(0, this.cfg.maxSuggest);
      for (var i = 0; i < top.length; i++) html += this.rowHtml(this.engine.item(top[i].i));
      html += '<button type="button" class="ms-all">Показати всі результати (' + res.total + ')</button>';
    }
    this.dd.innerHTML = html;
    var all = this.dd.querySelector('.ms-all');
    if (all) all.addEventListener('click', function () { self.openResults(q); });
    this.dd.hidden = false;
    this.place();
  };

  Widget.prototype.rowHtml = function (it) {
    var c = this.cfg;
    return '<a class="ms-row" role="option" href="' + esc(it.url) + '">' +
      (it.image ? '<img class="ms-img" loading="lazy" alt="" onerror="this.style.visibility=\'hidden\'" src="' + esc(it.image) + '">' : '<span class="ms-img"></span>') +
      '<span class="ms-mid"><span class="ms-name">' + esc(it.name) + '</span>' +
      '<span class="ms-meta">Арт. ' + esc(it.code) + ' · <span class="' + (it.available ? 'ms-in">' + c.inStockText : 'ms-out">' + c.outOfStockText) + '</span></span></span>' +
      '<span class="ms-price">' + (it.oldPrice > it.price ? '<span class="ms-old">' + money(it.oldPrice, c.currency) + '</span>' : '') + money(it.price, c.currency) + '</span></a>';
  };

  Widget.prototype.cardHtml = function (it) {
    var c = this.cfg, sale = it.oldPrice > it.price ? Math.round((1 - it.price / it.oldPrice) * 100) : 0;
    return '<li class="ms-card">' +
      (sale >= 1 ? '<span class="ms-sale">−' + sale + '%</span>' : '') +
      '<a class="ms-pic" href="' + esc(it.url) + '">' + (it.image ? '<img loading="lazy" alt="' + esc(it.name) + '" onerror="this.style.visibility=\'hidden\'" src="' + esc(it.image) + '">' : '') + '</a>' +
      '<a class="ms-title" href="' + esc(it.url) + '" title="' + esc(it.name) + '">' + esc(it.name) + '</a>' +
      '<div class="ms-pr">' + (sale >= 1 ? '<s>' + money(it.oldPrice, c.currency) + '</s>' : '') + money(it.price, c.currency) + '</div>' +
      '<div class="ms-av ' + (it.available ? 'ms-in">' + esc(c.inStockText) : 'ms-out">' + esc(c.outOfStockText)) + '</div>' +
      '<a class="ms-buy" href="' + esc(it.url) + '">' + esc(c.buyText) + '</a></li>';
  };

  // Сторінка результатів живе в адресі як #search=запит: працює кнопка «Назад», а з товару можна повернутись до результатів
  function hashQuery() {
    var m = /^#search=(.*)$/.exec(location.hash || '');
    if (!m) return null;
    try { return decodeURIComponent(m[1].replace(/\+/g, ' ')); } catch (e) { return m[1]; }
  }

  Widget.prototype.openResults = function (q) {
    q = String(q || '').trim();
    if (!q) return;
    this.hide();
    if (this.input) this.input.blur();
    var h = '#search=' + encodeURIComponent(q);
    if (location.hash === h) this.showResults(q); else location.hash = h;
  };

  Widget.prototype.onHash = function () {
    var q = hashQuery(), self = this;
    if (q === null) { this.closeResults(); return; }
    this.load().then(function () { self.showResults(q); }).catch(function () {});
  };

  Widget.prototype.showResults = function (q) {
    var self = this, doc = document;
    if (!this.res) {
      this.res = doc.createElement('section');
      this.res.className = 'ms-res';
      this.res.addEventListener('change', function (e) {
        if (e.target.name === 'ms-cat') self.state.cat = +e.target.value;
        else if (e.target.name === 'ms-only') self.state.only = e.target.checked;
        else if (e.target.name === 'ms-sort') self.state.sort = e.target.value;
        else return;
        self.state.page = 1; self.renderResults();
      });
      this.res.addEventListener('click', function (e) {
        if (e.target.closest('.ms-more')) { self.state.page++; self.renderResults(true); }
        if (e.target.closest('.ms-back')) { e.preventDefault(); self.leave(); }
      });
    }
    if (!this.res.parentNode) {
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
        // на сторінках без <main> — поверх сайту
        this.res.classList.add('ms-fixed');
        doc.body.appendChild(this.res);
      }
      this.origTitle = doc.title;
    }
    this.state = { q: q, cat: 0, only: false, sort: 'rel', page: 1 };
    doc.title = 'Пошук: ' + q;
    doc.querySelectorAll(this.cfg.inputSelector).forEach(function (inp) { if (!inp.closest('.ms-res')) inp.value = q; });
    this.renderResults();
    root.scrollTo(0, 0);
    if (typeof root.gtag === 'function') root.gtag('event', 'search', { search_term: q });
  };

  Widget.prototype.leave = function () {
    if (history.length > 1) history.back(); else { location.hash = ''; this.closeResults(); }
  };

  Widget.prototype.closeResults = function () {
    if (!this.res || !this.res.parentNode) return;
    this.res.parentNode.removeChild(this.res);
    (this.hiddenEls || []).forEach(function (p) { p[0].style.display = p[1]; });
    this.hiddenEls = [];
    if (this.origTitle) document.title = this.origTitle;
  };

  Widget.prototype.renderResults = function (append) {
    var self = this, s = this.state, c = this.cfg, eng = this.engine;
    if (!eng) return;
    var res = eng.search(s.q, { onlyAvailable: s.only });
    var items = s.cat ? res.items.filter(function (r) { return eng.data.items[r.i][3] === s.cat; }) : res.items.slice();
    if (s.sort !== 'rel') {
      var dir = s.sort === 'asc' ? 1 : -1;
      items.sort(function (a, b) { return dir * (eng.data.items[a.i][4] - eng.data.items[b.i][4]); });
    }
    var shown = items.slice(0, s.page * c.pageSize);

    var html = '';
    html += '<nav class="ms-bc"><a href="/">Головна</a><span>›</span>Результати пошуку</nav>';
    if (this.res.classList.contains('ms-fixed')) html = '<a href="#" class="ms-back">← Повернутися</a>' + html;
    html += '<h1 class="ms-h1">Результати пошуку</h1>';
    html += '<p class="ms-sub">«' + esc(s.q) + '» — ' + (res.partial ? 'точних збігів немає, схожі товари: ' : 'знайдено ') + items.length + ' ' + plural(items.length) + '</p>';
    if (res.total) {
      html += '<div class="ms-bar"><select name="ms-cat" aria-label="Категорія"><option value="0">Усі категорії (' + res.total + ')</option>' +
        res.cats.slice(0, 30).map(function (k) { return '<option value="' + k.id + '"' + (s.cat === k.id ? ' selected' : '') + '>' + esc(k.name) + ' (' + k.count + ')</option>'; }).join('') +
        '</select><label><input type="checkbox" name="ms-only"' + (s.only ? ' checked' : '') + '> Тільки в наявності</label>' +
        '<select name="ms-sort" class="ms-sort" aria-label="Сортування">' +
        [['rel', 'за релевантністю'], ['asc', 'від дешевих'], ['desc', 'від дорогих']].map(function (o) { return '<option value="' + o[0] + '"' + (s.sort === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') +
        '</select></div>';
    }
    if (!items.length) html += '<p class="ms-empty">Нічого не знайдено. Перевірте написання або спробуйте артикул.</p>';
    html += '<ul class="ms-grid">' + shown.map(function (r) { return self.cardHtml(eng.item(r.i)); }).join('') + '</ul>';
    if (items.length > shown.length) html += '<button type="button" class="ms-more">Показати ще ' + Math.min(c.pageSize, items.length - shown.length) + '</button>';
    var y = root.scrollY;
    this.res.innerHTML = html;
    if (append) root.scrollTo(0, y);
  };

  function plural(n) {
    var a = n % 10, b = n % 100;
    if (a === 1 && b !== 11) return 'товар';
    if (a >= 2 && a <= 4 && (b < 12 || b > 14)) return 'товари';
    return 'товарів';
  }

  // Автозапуск у браузері
  if (typeof document !== 'undefined' && root.MetaboSearchConfig !== false) {
    var start = function () {
      var w = new Widget(root.MetaboSearchConfig || {});
      root.MetaboSearchWidget = w;
      w.init();
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  }

  return { Engine: Engine, Widget: Widget, normalize: normalize, stem: stem, swapLayout: swapLayout };
});
