/*!
 * MetaboUA Cart Widgets v1.0.1
 * Віджети для сайту на Хорошопі, окремо від розумного пошуку:
 *  - смужка «До безкоштовної доставки залишилось …» у кошику і плашка в кутку сторінки;
 *  - приладдя, сумісне з інструментами в кошику (за розміром, посадкою, моделлю й обертами);
 *  - на сторінці інструмента блок «Аксесуари» Хорошопа замінюється на справді сумісне приладдя.
 * Дані: accessories.json поруч із цим файлом (оновлюється щогодини на GitHub).
 * Автор: Юрій П'яніков, грудень 2026. Код: github.com/MetaboUA/Metabo-search
 */
(function (root) {
  'use strict';
  if (typeof document === 'undefined' || root.MetaboCartConfig === false || root.MetaboCart) return;

  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function money(v, cur) { return String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' ' + cur; }
  function pageLang() {
    var p = location.pathname || '';
    if (/^\/ru(\/|$)/.test(p)) return 'ru';
    return /^ru/i.test(document.documentElement.lang || '') ? 'ru' : 'uk';
  }

  // Налаштування; будь-яке можна змінити через window.MetaboCartConfig = {...} у Хорошопі
  var me = document.currentScript && document.currentScript.src;
  var DEFAULTS = {
    freeShipping: 15000,        // поріг безкоштовної доставки, грн (0 — вимкнути смужку й плашку)
    shippingCorner: true,       // плашка в лівому нижньому куті
    cartAccessories: true,      // приладдя в кошику
    productAccessories: true,   // «Сумісне приладдя» на сторінці інструмента
    accessoriesUrl: me ? me.replace(/[^\/?#]*([?#].*)?$/, 'accessories.json') : '',
    currency: 'грн',
    brand: '#0b5a2b', order: '#e08a2e', red: '#c8322f'
  };

  /* ===================================================================
   * 6. КОШИК: ПРИЛАДДЯ ДО ІНСТРУМЕНТІВ І БЕЗКОШТОВНА ДОСТАВКА
   * Працює з кошиком Хорошопа (AjaxCart): читає суму і товари, додає приладдя
   * тією ж функцією, що й кнопки «До кошика» самого Хорошопа.
   * =================================================================== */
  var CART_T = {
    uk: {
      fitsTo: 'Підійде до', fitsMany: 'Приладдя до ваших інструментів', compatible: 'Сумісне приладдя',
      toCart: 'До кошика', added: 'Додано', underOrder: 'Під замовлення',
      left: function (s) { return 'До безкоштовної доставки Новою поштою залишилось <b>' + s + '</b>'; },
      leftShort: function (s) { return 'До безкоштовної доставки <b>' + s + '</b>'; },
      free: '<b>Безкоштовна доставка</b> Новою поштою',
      freeShort: '<b>Доставка безкоштовна</b>', close: 'Сховати', prev: 'Назад', next: 'Далі'
    },
    ru: {
      fitsTo: 'Подойдёт к', fitsMany: 'Принадлежности к вашим инструментам', compatible: 'Совместимые принадлежности',
      toCart: 'В корзину', added: 'Добавлено', underOrder: 'Под заказ',
      left: function (s) { return 'До бесплатной доставки Новой почтой осталось <b>' + s + '</b>'; },
      leftShort: function (s) { return 'До бесплатной доставки <b>' + s + '</b>'; },
      free: '<b>Бесплатная доставка</b> Новой почтой',
      freeShort: '<b>Доставка бесплатная</b>', close: 'Скрыть', prev: 'Назад', next: 'Далее'
    }
  };

  var CART_CSS = '' +
    '.ms-ship{margin:12px 0 4px;padding:10px 12px;background:#f2f6f3;border-radius:6px;font-size:14px;line-height:1.35;color:#222;text-align:left}' +
    '.ms-ship b{font-weight:700;color:var(--ms-brand)}' +
    '.ms-ship-bar{height:6px;margin-top:8px;background:#dbe6de;border-radius:3px;overflow:hidden}' +
    '.ms-ship-bar i{display:block;height:100%;background:var(--ms-brand);border-radius:3px;transition:width .4s}' +
    '.ms-ship.done{background:#e6f3ea}' +
    '.ms-pill{position:fixed;left:16px;bottom:16px;z-index:9990;display:flex;align-items:center;gap:10px;max-width:calc(100vw - 32px);padding:9px 34px 9px 12px;background:#fff;border:1px solid #dfe7e1;border-radius:24px;box-shadow:0 6px 20px rgba(0,0,0,.14);font-size:13px;line-height:1.3;font-family:inherit;color:#222;cursor:pointer}' +
    '.ms-pill[hidden]{display:none!important}' +
    '.ms-pill svg{flex:0 0 26px;width:26px;height:26px;fill:none;stroke:var(--ms-brand);stroke-width:1.6}' +
    '.ms-pill b{color:var(--ms-brand)}.ms-pill .ms-ship-bar{width:150px;margin-top:5px;height:4px}' +
    '.ms-pill .x{position:absolute;right:6px;top:50%;transform:translateY(-50%);width:24px;height:24px;border:0;background:none;color:#999;font-size:18px;line-height:24px;cursor:pointer;padding:0}' +
    '.ms-pill .x:hover{color:#333}' +
    '@media(max-width:767px){.ms-pill{left:8px;bottom:8px;font-size:12px;padding:7px 30px 7px 10px}.ms-pill .ms-ship-bar{width:120px}}' +
    /* приладдя */
    '.ms-acc{margin:18px 0 6px;text-align:left;font-family:inherit;color:#222}' +
    '.ms-acc-h{font-size:18px;font-weight:700;color:var(--ms-brand);margin:0 0 10px}' +
    '.ms-acc-w{position:relative}' +
    '.ms-acc-row{display:flex;gap:12px;overflow-x:auto;scroll-snap-type:x mandatory;scrollbar-width:thin;padding:2px 2px 8px;margin:0;list-style:none}' +
    '.ms-acc-c{flex:0 0 150px;scroll-snap-align:start;display:flex;flex-direction:column;border:1px solid #eee;border-radius:6px;padding:8px;background:#fff;box-sizing:border-box}' +
    '.ms-acc-c a.p{display:block;text-decoration:none!important;color:#222!important}' +
    '.ms-acc-c img{display:block;width:100%;height:92px;object-fit:contain;margin:0 0 6px}' +
    '.ms-acc-c .n{font-size:12.5px;line-height:1.3;height:4.2em;overflow:hidden;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical}' +
    '.ms-acc-c .pr{margin:6px 0 2px;font-weight:700;font-size:14px;white-space:nowrap}' +
    '.ms-acc-c .pr.sale{color:var(--ms-red)}.ms-acc-c .pr s{color:#999;font-weight:400;font-size:12px;margin-left:5px}' +
    '.ms-acc-c .st{font-size:11.5px;color:var(--ms-order);min-height:15px}' +
    '.ms-acc-c button{margin-top:auto;width:100%;padding:7px 6px;border:0;border-radius:0;background:var(--ms-brand);color:#fff;font:inherit;font-size:13px;font-weight:700;cursor:pointer}' +
    '.ms-acc-c button:hover{filter:brightness(1.2)}.ms-acc-c button[disabled]{background:#8fb39b;cursor:default}' +
    '.ms-acc-nav{position:absolute;top:40px;width:30px;height:30px;border-radius:50%;border:1px solid #ddd;background:#fff;box-shadow:0 2px 8px rgba(0,0,0,.12);cursor:pointer;font-size:18px;line-height:26px;color:#333;padding:0;z-index:2}' +
    '.ms-acc-nav.l{left:-8px}.ms-acc-nav.r{right:-8px}.ms-acc-nav[hidden]{display:none}' +
    '@media(max-width:767px){.ms-acc-nav{display:none!important}.ms-acc-c{flex-basis:136px}}' +
    '.ms-acc.ms-acc--page .ms-acc-c{flex-basis:170px}.ms-acc.ms-acc--page img{height:110px}';

  var TRUCK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M1.5 6h12v10h-12zM13.5 9.5h4.2l3 3.2V16h-7.2"/><circle cx="5.5" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/></svg>';

  function CartPlus(widget) {
    this.w = widget;
    this.cfg = widget.cfg;
    this.lang = widget.lang;
    this.T = CART_T[widget.lang] || CART_T.uk;
    this.data = null;
    this.loading = null;
    this.cart = null;
    this.busy = false;
  }

  CartPlus.prototype.url = function () {
    if (this.cfg.accessoriesUrl) return this.cfg.accessoriesUrl;
    return String(this.cfg.indexUrl || '').replace(/[^\/]*$/, 'accessories.json');
  };

  CartPlus.prototype.load = function () {
    var self = this;
    if (this.data) return Promise.resolve(this.data);
    if (this.loading) return this.loading;
    this.loading = fetch(this.url(), { cache: 'default' }).then(function (r) {
      if (!r.ok) throw new Error('accessories ' + r.status);
      return r.json();
    }).then(function (d) { self.data = d; return d; })
      .catch(function (e) { self.loading = null; console.warn('[MetaboCart]', e); throw e; });
    return this.loading;
  };

  CartPlus.prototype.init = function () {
    var self = this, doc = document;
    var st = doc.createElement('style'); st.textContent = CART_CSS; doc.head.appendChild(st);
    var tries = 0;
    (function wait() {
      var C = null;
      try { C = root.AjaxCart && root.AjaxCart.getInstance && root.AjaxCart.getInstance().Cart; } catch (e) {}
      if (!C) { if (++tries < 60) setTimeout(wait, 300); return; }
      self.cart = C;
      ['onInit', 'onChange', 'onReload', 'onReloadHtml', 'onProductAdd', 'onProductRemove'].forEach(function (ev) {
        try { C.attachEventHandler(ev, function () { self.schedule(); }); } catch (e) {}
      });
      self.schedule();
    })();
    // Хорошоп перемальовує кошик — повертаємо наші блоки
    if (root.MutationObserver) {
      new MutationObserver(function () { self.schedule(); }).observe(doc.body, { childList: true, subtree: true });
    }
    if (this.cfg.productAccessories !== false) this.productPage();
  };

  CartPlus.prototype.schedule = function () {
    var self = this;
    if (this.pending) return;
    this.pending = true;
    (root.requestAnimationFrame || setTimeout)(function () { self.pending = false; self.render(); });
  };

  CartPlus.prototype.total = function () {
    var t = this.cart && this.cart.total;
    if (!t) return 0;
    var v = t.complete_price != null ? t.complete_price : t.sum;
    return +v || 0;
  };

  CartPlus.prototype.products = function () {
    var p = (this.cart && this.cart.products) || {}, out = [];
    for (var k in p) if (Object.prototype.hasOwnProperty.call(p, k) && p[k] && p[k].type === 'product') out.push(p[k]);
    return out;
  };

  CartPlus.prototype.shipHtml = function (short) {
    var lim = +this.cfg.freeShipping || 0, sum = this.total();
    if (!lim) return '';
    var left = lim - sum, pct = Math.max(4, Math.min(100, Math.round(sum / lim * 100)));
    var txt = left > 0 ? (short ? this.T.leftShort : this.T.left)(money(left, this.cfg.currency)) : (short ? this.T.freeShort : this.T.free);
    return '<div class="ms-ship-t">' + txt + '</div><div class="ms-ship-bar"><i style="width:' + pct + '%"></i></div>';
  };

  CartPlus.prototype.render = function () {
    if (this.busy) return;
    this.busy = true;
    try {
      var doc = document, self = this, lim = +this.cfg.freeShipping || 0;
      var sum = this.total(), items = this.products();
      // 1) смужка в кошику під сумою
      if (lim && this.cart) {
        doc.querySelectorAll('#cart .j-total-sum').forEach(function (tot) {
          var host = tot.closest('.cart-summary, .cart__summary') || tot.parentNode;
          var bar = host.nextElementSibling && host.nextElementSibling.classList.contains('ms-ship') ? host.nextElementSibling : null;
          if (!items.length) { if (bar) bar.remove(); return; }
          var html = self.shipHtml(false);
          if (!bar) { bar = doc.createElement('div'); bar.className = 'ms-ship'; host.parentNode.insertBefore(bar, host.nextSibling); }
          if (bar.innerHTML !== html) bar.innerHTML = html;
          bar.classList.toggle('done', sum >= lim);
        });
      }
      // 2) кружечок у кутку сторінки
      if (lim && this.cart && this.cfg.shippingCorner !== false) this.pill(sum, items.length);
      // 3) приладдя в кошику
      if (!items.length) doc.querySelectorAll('.ms-acc-cart').forEach(function (n) { n.remove(); });
      if (this.cfg.cartAccessories !== false && items.length) {
        var boxes = doc.querySelectorAll('#cart');
        if (boxes.length) {
          if (!this.data) { this.load().then(function () { self.schedule(); }).catch(function () {}); }
          else boxes.forEach(function (box) { self.cartBlock(box, items); });
        }
      }
    } finally { this.busy = false; }
  };

  CartPlus.prototype.pill = function (sum, count) {
    var doc = document, lim = +this.cfg.freeShipping, self = this;
    var hide = !count || /\/checkout\//.test(location.pathname);
    try { if (sessionStorage.getItem('msPillOff') === '1') hide = true; } catch (e) {}
    var el = this.pillEl;
    if (!el) {
      if (hide) return;
      el = this.pillEl = doc.createElement('div');
      el.className = 'ms-pill'; el.setAttribute('role', 'button'); el.tabIndex = 0;
      doc.body.appendChild(el);
      el.addEventListener('click', function (e) {
        if (e.target.closest('.x')) {
          e.stopPropagation(); el.hidden = true;
          try { sessionStorage.setItem('msPillOff', '1'); } catch (er) {}
          return;
        }
        var link = doc.querySelector('.j-basket-link, .j-cart-panel-link, a[href="#cart-drawer"]');
        if (link) link.click(); else location.href = '/checkout/';
      });
    }
    el.hidden = hide;
    if (hide) return;
    var html = TRUCK + '<div>' + this.shipHtml(true) + '</div><button type="button" class="x" aria-label="' + this.T.close + '">×</button>';
    if (el.getAttribute('data-sum') !== String(sum)) { el.innerHTML = html; el.setAttribute('data-sum', String(sum)); }
    el.classList.toggle('done', sum >= lim);
  };

  CartPlus.prototype.itemData = function (id) {
    var a = this.data && this.data.acc && this.data.acc[id];
    if (!a) return null;
    var base = this.data.base || '', url = /^https?:/.test(a[6]) ? a[6] : base + (this.lang === 'ru' ? 'ru/' : '') + a[6];
    return { id: +id, name: a[0], code: a[1], price: a[2], old: a[3], status: a[4], image: a[5] ? (/^https?:/.test(a[5]) ? a[5] : (this.data.img || '') + a[5]) : '', url: url };
  };

  CartPlus.prototype.cardsHtml = function (ids, exclude) {
    var self = this, T = this.T, c = this.cfg, html = '';
    ids.forEach(function (id) {
      if (exclude && exclude[id]) return;
      var it = self.itemData(id);
      if (!it) return;
      var sale = it.old > it.price;
      html += '<li class="ms-acc-c">' +
        '<a class="p" href="' + esc(it.url) + '">' + (it.image ? '<img loading="lazy" alt="" onerror="this.style.visibility=\'hidden\'" src="' + esc(it.image) + '">' : '') +
        '<div class="n" title="' + esc(it.name) + '">' + esc(it.name) + '</div></a>' +
        '<div class="pr' + (sale ? ' sale' : '') + '">' + money(it.price, c.currency) + (sale ? '<s>' + money(it.old, c.currency) + '</s>' : '') + '</div>' +
        '<div class="st">' + (it.status === 2 ? T.underOrder : '') + '</div>' +
        '<button type="button" data-ms-add="' + it.id + '">' + T.toCart + '</button></li>';
    });
    return html;
  };

  CartPlus.prototype.sectionHtml = function (title, cards, cls) {
    return '<div class="ms-acc' + (cls ? ' ' + cls : '') + '"><div class="ms-acc-h">' + esc(title) + '</div><div class="ms-acc-w">' +
      '<button type="button" class="ms-acc-nav l" aria-label="' + this.T.prev + '" hidden>‹</button>' +
      '<ul class="ms-acc-row">' + cards + '</ul>' +
      '<button type="button" class="ms-acc-nav r" aria-label="' + this.T.next + '">›</button></div></div>';
  };

  CartPlus.prototype.bind = function (el) {
    var self = this;
    if (el.__msBound) return;
    el.__msBound = true;
    el.addEventListener('click', function (e) {
      var b = e.target.closest('[data-ms-add]');
      if (b) {
        e.preventDefault();
        if (b.disabled) return;
        b.disabled = true; b.textContent = self.T.added;
        try { root.AjaxCart.getInstance().appendProduct({ type: 'product', id: +b.getAttribute('data-ms-add') }, undefined, true); }
        catch (er) { b.disabled = false; b.textContent = self.T.toCart; }
        if (typeof root.gtag === 'function') root.gtag('event', 'add_to_cart', { items: [{ item_id: b.getAttribute('data-ms-add') }], source: 'ms-accessories' });
        return;
      }
      var n = e.target.closest('.ms-acc-nav');
      if (n) {
        var row = n.parentNode.querySelector('.ms-acc-row');
        row.scrollBy({ left: (n.classList.contains('l') ? -1 : 1) * Math.max(160, row.clientWidth - 60), behavior: 'smooth' });
      }
    });
    el.querySelectorAll('.ms-acc-row').forEach(function (row) {
      var upd = function () {
        var w = row.parentNode, l = w.querySelector('.l'), r = w.querySelector('.r');
        if (l) l.hidden = row.scrollLeft < 5;
        if (r) r.hidden = row.scrollLeft + row.clientWidth >= row.scrollWidth - 5;
      };
      row.addEventListener('scroll', upd, { passive: true });
      setTimeout(upd, 50);
    });
  };

  CartPlus.prototype.cartBlock = function (box, items) {
    var self = this, tools = (this.data && this.data.tools) || {};
    var inCart = {}, list = [];
    items.forEach(function (p) { inCart[p.id] = 1; if (tools[p.article]) list.push(p); });
    var key = list.map(function (p) { return p.article; }).join(',') + '|' + Object.keys(inCart).sort().join(',');
    var old = (box.closest('#cart-drawer, .popup, .mm-panel') || box).querySelector('.ms-acc-cart');
    if (old && old.getAttribute('data-key') === key) return;
    if (old) old.remove();
    if (!list.length) return;
    var html = '';
    list.slice(0, 2).forEach(function (p) {
      var cards = self.cardsHtml(tools[p.article], inCart);
      if (cards) html += self.sectionHtml(self.T.fitsTo + ' ' + (modelOf(p.title) || p.title), cards);
    });
    if (!html) return;
    var wrap = document.createElement('div');
    wrap.className = 'ms-acc-cart';
    wrap.setAttribute('data-key', key);
    wrap.innerHTML = html;
    // перед блоком «Рекомендуємо придбати» Хорошопа; на телефоні він поза #cart, у висувній панелі
    var scope = box.closest('#cart-drawer, .popup, .mm-panel') || box;
    var before = scope.querySelector('.j-cart-additional');
    if (before) before.parentNode.insertBefore(wrap, before);
    else box.appendChild(wrap);
    this.bind(wrap);
  };

  // Сторінка товару: замість блоку «Аксесуари» Хорошопа — справді сумісне приладдя
  CartPlus.prototype.productPage = function () {
    var self = this, doc = document;
    var sku = doc.querySelector('meta[itemprop="sku"]');
    if (!sku || !sku.content) return;
    this.load().then(function (d) {
      var ids = d.tools && d.tools[sku.content];
      if (!ids || !ids.length) return;
      var cards = self.cardsHtml(ids, null);
      if (!cards) return;
      var title = self.T.compatible;
      var sect = doc.createElement('div');
      sect.innerHTML = self.sectionHtml(title, cards, 'ms-acc--page');
      var node = sect.firstChild;
      self.bind(node);

      function blockBy(re) {
        var found = null;
        doc.querySelectorAll('.j-product-block').forEach(function (b) {
          var t = b.querySelector('.j-product-block-title');
          if (t && re.test(t.textContent.trim())) found = b;
        });
        return found;
      }
      // блок «Аксесуари» Хорошопа: замінюємо його вміст нашим
      function intoTheirs() {
        var theirs = blockBy(/^(Аксесуари|Аксессуары|Сумісне приладдя|Совместимые принадлежности)$/i);
        if (!theirs) return false;
        var body = theirs.querySelector('[data-view-block]') || theirs;
        if (body.contains(node) && body.children.length === 1) return true;
        var t = theirs.querySelector('.j-product-block-title');
        if (t) t.textContent = title;
        var h = node.querySelector('.ms-acc-h'); if (h) h.remove();
        body.innerHTML = '';
        body.appendChild(node);
        return true;
      }
      if (!intoTheirs()) {
        // поки блоку Хорошопа немає (на частині сторінок він підвантажується пізніше) — ставимо свій
        // перед «Переглянуті товари» або після останнього блоку товару
        var viewed = blockBy(/^(Переглянуті товари|Просмотренные товары)$/i);
        var blocks = doc.querySelectorAll('.j-product-block');
        var anchor = viewed || (blocks.length ? blocks[blocks.length - 1] : doc.querySelector('.product-features'));
        if (anchor && viewed) anchor.parentNode.insertBefore(node, anchor);
        else if (anchor) anchor.parentNode.insertBefore(node, anchor.nextSibling);
      }
      // ще 20 секунд стежимо: щойно Хорошоп домалює «Аксесуари» (або перемалює їх) — переносимо наш блок туди
      if (root.MutationObserver) {
        var busy = false;
        var mo = new MutationObserver(function () {
          if (busy) return;
          busy = true;
          try { intoTheirs(); } finally { busy = false; }
        });
        mo.observe(doc.body, { childList: true, subtree: true });
        setTimeout(function () { mo.disconnect(); }, 20000);
      }
    }).catch(function () {});
  };

  function modelOf(name) {
    var m = String(name || '').match(/^\s*((?:[A-Za-z0-9][\w.\/+-]*\s*)+)/);
    return m ? m[1].trim() : '';
  }

  function start() {
    var user = root.MetaboCartConfig || {}, cfg = {};
    for (var k in DEFAULTS) cfg[k] = DEFAULTS[k];
    for (var k2 in user) cfg[k2] = user[k2];
    var rs = document.documentElement.style;
    if (!rs.getPropertyValue('--ms-brand')) rs.setProperty('--ms-brand', cfg.brand);
    if (!rs.getPropertyValue('--ms-order')) rs.setProperty('--ms-order', cfg.order);
    if (!rs.getPropertyValue('--ms-red')) rs.setProperty('--ms-red', cfg.red);
    try { var cp = new CartPlus({ cfg: cfg, lang: pageLang() }); root.MetaboCart = cp; cp.init(); }
    catch (e) { console.warn('[MetaboCart]', e); }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})(window);
