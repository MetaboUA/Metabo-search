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
    inputSelector: 'input[name="q"], input[name="search"], input[type="search"], form[action*="search"] input[type="text"], input.search__input, input.search-input',
    maxSuggest: 8,
    minChars: 2,
    pageSize: 48,
    currency: '₴',
    inStockText: 'В наявності',
    outOfStockText: 'Немає в наявності',
    enterOpensResults: true,
    synonyms: [],
    accent: '#1a1a1a',
    brand: '#00843d'
  };

  var CSS = '' +
    '.ms-dd{position:fixed;z-index:2147483000;background:#fff;border:1px solid #e3e3e3;border-radius:10px;box-shadow:0 12px 32px rgba(0,0,0,.14);overflow:hidden;font:14px/1.35 system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;color:#1a1a1a;max-height:75vh;overflow-y:auto}' +
    '.ms-dd[hidden],.ms-ov[hidden]{display:none!important}' +
    '.ms-row{display:flex;gap:12px;align-items:center;padding:8px 12px;text-decoration:none;color:inherit;border-bottom:1px solid #f2f2f2}' +
    '.ms-row:last-child{border-bottom:0}.ms-row.ms-act,.ms-row:hover{background:#f5f7f6}' +
    '.ms-img{width:48px;height:48px;flex:0 0 48px;object-fit:contain;background:#fff}' +
    '.ms-mid{flex:1;min-width:0}.ms-name{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}' +
    '.ms-meta{font-size:12px;color:#777;margin-top:2px}.ms-out{color:#b3261e}.ms-in{color:var(--ms-brand)}' +
    '.ms-price{white-space:nowrap;font-weight:600;text-align:right}.ms-old{display:block;font-weight:400;font-size:12px;color:#999;text-decoration:line-through}' +
    '.ms-note{padding:10px 12px;color:#666;font-size:13px;background:#fafafa;border-bottom:1px solid #f0f0f0}' +
    '.ms-all{display:block;width:100%;padding:11px 12px;border:0;background:#f5f7f6;color:var(--ms-brand);font:600 14px system-ui,sans-serif;cursor:pointer;text-align:center}' +
    '.ms-all:hover{background:#ebf2ee}' +
    '.ms-ov{position:fixed;inset:0;z-index:2147483001;background:#fff;overflow-y:auto;font:14px/1.4 system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;color:#1a1a1a}' +
    '.ms-ovh{position:sticky;top:0;background:#fff;border-bottom:1px solid #eee;padding:12px 16px;display:flex;gap:10px;align-items:center;z-index:2}' +
    '.ms-ovh input{flex:1;font-size:16px;padding:10px 14px;border:1px solid #ccc;border-radius:8px;outline:none}.ms-ovh input:focus{border-color:var(--ms-brand)}' +
    '.ms-x{border:0;background:#f2f2f2;width:40px;height:40px;border-radius:8px;font-size:22px;cursor:pointer}' +
    '.ms-body{max-width:1240px;margin:0 auto;padding:16px}' +
    '.ms-bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:14px}' +
    '.ms-chip{border:1px solid #ddd;background:#fff;border-radius:999px;padding:6px 12px;cursor:pointer;font-size:13px}.ms-chip.on{background:var(--ms-brand);border-color:var(--ms-brand);color:#fff}' +
    '.ms-chk{margin-left:auto;display:flex;gap:6px;align-items:center;font-size:13px;cursor:pointer}' +
    '.ms-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:14px}' +
    '.ms-card{display:flex;flex-direction:column;border:1px solid #eee;border-radius:10px;padding:12px;text-decoration:none;color:inherit;background:#fff}.ms-card:hover{box-shadow:0 6px 18px rgba(0,0,0,.08)}' +
    '.ms-card img{width:100%;height:170px;object-fit:contain;margin-bottom:10px}.ms-card .ms-name{-webkit-line-clamp:3;margin-bottom:6px;flex:1}' +
    '.ms-card .ms-price{text-align:left;font-size:16px;margin-top:6px}' +
    '.ms-more{display:block;margin:20px auto;padding:12px 28px;border:1px solid var(--ms-brand);color:var(--ms-brand);background:#fff;border-radius:8px;font-weight:600;cursor:pointer}' +
    '.ms-cnt{color:#666;margin-bottom:12px}' +
    '@media (max-width:600px){.ms-dd{left:6px!important;right:6px!important;width:auto!important}.ms-grid{grid-template-columns:repeat(2,1fr);gap:8px}.ms-card img{height:120px}}';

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
    doc.documentElement.style.setProperty('--ms-brand', this.cfg.brand);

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
    var c = this.cfg;
    return '<a class="ms-card" href="' + esc(it.url) + '">' +
      (it.image ? '<img loading="lazy" alt="" onerror="this.style.visibility=\'hidden\'" src="' + esc(it.image) + '">' : '') +
      '<span class="ms-name">' + esc(it.name) + '</span>' +
      '<span class="ms-meta">Арт. ' + esc(it.code) + '</span>' +
      '<span class="ms-meta ' + (it.available ? 'ms-in">' + c.inStockText : 'ms-out">' + c.outOfStockText) + '</span>' +
      '<span class="ms-price">' + (it.oldPrice > it.price ? '<span class="ms-old">' + money(it.oldPrice, c.currency) + '</span>' : '') + money(it.price, c.currency) + '</span></a>';
  };

  Widget.prototype.openResults = function (q) {
    var self = this, doc = document;
    this.hide();
    if (!this.ov) {
      this.ov = doc.createElement('div'); this.ov.className = 'ms-ov'; this.ov.hidden = true;
      this.ov.innerHTML = '<div class="ms-ovh"><input type="search" placeholder="Пошук товарів" aria-label="Пошук"><button type="button" class="ms-x" aria-label="Закрити">×</button></div><div class="ms-body"></div>';
      doc.body.appendChild(this.ov);
      this.ovInput = this.ov.querySelector('input');
      this.ovBody = this.ov.querySelector('.ms-body');
      this.ov.querySelector('.ms-x').addEventListener('click', function () { self.closeResults(); });
      var t = 0;
      this.ovInput.addEventListener('input', function () { clearTimeout(t); t = setTimeout(function () { self.state.cat = 0; self.state.page = 1; self.renderResults(); }, 120); });
      this.ovInput.addEventListener('keydown', function (e) { if (e.key === 'Escape') self.closeResults(); });
      this.ovBody.addEventListener('click', function (e) {
        var chip = e.target.closest('.ms-chip');
        if (chip) { self.state.cat = +chip.dataset.cat; self.state.page = 1; self.renderResults(); return; }
        if (e.target.closest('.ms-more')) { self.state.page++; self.renderResults(); }
      });
      this.ovBody.addEventListener('change', function (e) {
        if (e.target.matches('.ms-chk input')) { self.state.only = e.target.checked; self.state.page = 1; self.renderResults(); }
      });
    }
    this.state = { cat: 0, page: 1, only: false };
    this.ovInput.value = q.trim();
    this.ov.hidden = false;
    doc.documentElement.style.overflow = 'hidden';
    this.renderResults();
    if (typeof root.gtag === 'function') root.gtag('event', 'search', { search_term: q.trim() });
    if (this.input) this.input.blur();
    setTimeout(function () { self.ovInput.focus(); }, 30);
  };

  Widget.prototype.closeResults = function () {
    if (this.ov) this.ov.hidden = true;
    document.documentElement.style.overflow = '';
  };

  Widget.prototype.renderResults = function () {
    var self = this, s = this.state, q = this.ovInput.value;
    if (!this.engine) return;
    var res = this.engine.search(q, { onlyAvailable: s.only });
    var items = s.cat ? res.items.filter(function (r) { return self.engine.data.items[r.i][3] === s.cat; }) : res.items;
    var html = '';
    if (!q.trim()) { this.ovBody.innerHTML = '<div class="ms-cnt">Введіть назву, модель або артикул.</div>'; return; }
    html += '<div class="ms-cnt">' + (res.partial ? 'Точних збігів немає — схожі товари. ' : '') + 'Знайдено: ' + items.length + '</div>';
    if (res.cats.length > 1 || s.only) {
      html += '<div class="ms-bar"><button type="button" class="ms-chip' + (s.cat ? '' : ' on') + '" data-cat="0">Усі (' + res.total + ')</button>';
      res.cats.slice(0, 10).forEach(function (c) {
        html += '<button type="button" class="ms-chip' + (s.cat === c.id ? ' on' : '') + '" data-cat="' + c.id + '">' + esc(c.name) + ' (' + c.count + ')</button>';
      });
      html += '<label class="ms-chk"><input type="checkbox"' + (s.only ? ' checked' : '') + '> Тільки в наявності</label></div>';
    }
    var shown = items.slice(0, s.page * this.cfg.pageSize);
    html += '<div class="ms-grid">' + shown.map(function (r) { return self.cardHtml(self.engine.item(r.i)); }).join('') + '</div>';
    if (items.length > shown.length) html += '<button type="button" class="ms-more">Показати ще</button>';
    if (!items.length) html += '<p>Нічого не знайдено. Перевірте написання або спробуйте артикул.</p>';
    this.ovBody.innerHTML = html;
  };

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
