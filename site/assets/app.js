/* Reader app: one page per chapter, contents, search, settings, highlights and notes.
 * Everything personal (settings, progress, highlights, notes) is stored in localStorage on this device only. */
(function () {
  'use strict';
  var d = document, root = d.documentElement, LS = 'becbook:';
  function $(s, c) { return (c || d).querySelector(s); }
  function $$(s, c) { return Array.prototype.slice.call((c || d).querySelectorAll(s)); }
  function load(k, def) { try { var v = localStorage.getItem(LS + k); return v ? JSON.parse(v) : def; } catch (e) { return def; } }
  function save(k, v) { try { localStorage.setItem(LS + k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
  function escHtml(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

  var topbar = $('#topbar'), titleEl = $('#topbar-title span'), bar = $('#progress-bar');
  var chapters = $$('article.chapter');
  var views = [$('#top'), $('#contents')].concat(chapters);
  var defaultTitle = titleEl.textContent;
  var current = null;            // the view on screen
  var viewScroll = {};           // last scroll position per view (for Back)

  /* ================= Settings ================= */
  var settings = load('settings', {});
  var SIZES = [15, 16, 17, 18, 19, 20, 22, 24, 26];
  function themeColor() { $('#meta-theme').setAttribute('content', getComputedStyle(d.body).backgroundColor); }
  function applySettings() {
    root.setAttribute('data-theme', settings.theme || 'auto');
    root.setAttribute('data-face', settings.face || 'serif');
    root.setAttribute('data-lh', settings.lh || 'normal');
    var size = settings.size || 18;
    root.style.setProperty('--fs', size + 'px');
    $('#size-val').textContent = size + ' px';
    $('#size-down').disabled = size <= SIZES[0];
    $('#size-up').disabled = size >= SIZES[SIZES.length - 1];
    $$('[data-theme-set]').forEach(function (b) { b.setAttribute('aria-checked', String(b.dataset.themeSet === (settings.theme || 'auto'))); });
    $$('[data-face-set]').forEach(function (b) { b.setAttribute('aria-checked', String(b.dataset.faceSet === (settings.face || 'serif'))); });
    $$('[data-lh-set]').forEach(function (b) { b.setAttribute('aria-checked', String(b.dataset.lhSet === (settings.lh || 'normal'))); });
    themeColor();
  }
  function changeSetting(k, v) {
    var anchor = captureAnchor();
    settings[k] = v; save('settings', settings); applySettings();
    requestAnimationFrame(function () { measure(); restoreAnchor(anchor); }); // keep the reader's place when text reflows
  }
  $$('[data-theme-set]').forEach(function (b) { b.addEventListener('click', function () { changeSetting('theme', b.dataset.themeSet); }); });
  $$('[data-face-set]').forEach(function (b) { b.addEventListener('click', function () { changeSetting('face', b.dataset.faceSet); }); });
  $$('[data-lh-set]').forEach(function (b) { b.addEventListener('click', function () { changeSetting('lh', b.dataset.lhSet); }); });
  $('#size-down').addEventListener('click', function () { var i = SIZES.indexOf(settings.size || 18); changeSetting('size', SIZES[Math.max(0, (i < 0 ? 3 : i) - 1)]); });
  $('#size-up').addEventListener('click', function () { var i = SIZES.indexOf(settings.size || 18); changeSetting('size', SIZES[Math.min(SIZES.length - 1, (i < 0 ? 3 : i) + 1)]); });
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', themeColor);
  var resetBtn = $('#reset-progress'), resetArmed = null; // two-tap confirmation, no confirm()
  resetBtn.addEventListener('click', function () {
    if (!resetArmed) {
      resetBtn.textContent = 'Tap again to clear progress and your saved place';
      resetArmed = setTimeout(function () { resetArmed = null; resetBtn.textContent = 'Clear my reading progress'; }, 4000);
      return;
    }
    clearTimeout(resetArmed); resetArmed = null;
    progress = {}; save('progress', progress); save('resume', null); paintProgress(); updateResumeButton();
    resetBtn.textContent = 'Progress cleared (highlights and notes kept)';
    setTimeout(function () { resetBtn.textContent = 'Clear my reading progress'; }, 2500);
  });
  applySettings();

  /* ================= Overlays (drawer, sheets, panels, search) ================= */
  var scrim = $('#scrim'), openPanel = null, lastFocus = null;
  function focusables(el) { return $$('a[href], button:not([disabled]), input, textarea, [tabindex]:not([tabindex="-1"])', el).filter(function (x) { return x.offsetParent !== null; }); }
  function open(panel, btn) {
    if (openPanel) close(true);
    hideHlBar();
    lastFocus = d.activeElement;
    openPanel = { el: panel, btn: btn };
    panel.hidden = false;
    if (panel.id !== 'search') scrim.hidden = false;
    d.body.classList.add('locked');
    if (btn) btn.setAttribute('aria-expanded', 'true');
    requestAnimationFrame(function () { requestAnimationFrame(function () { panel.classList.add('on'); scrim.classList.add('on'); }); });
    showBar(true);
  }
  function close(instant) {
    if (!openPanel) return;
    var p = openPanel.el, btn = openPanel.btn;
    openPanel = null;
    p.classList.remove('on'); scrim.classList.remove('on');
    if (btn) btn.setAttribute('aria-expanded', 'false');
    d.body.classList.remove('locked');
    var done = function () { if (openPanel && openPanel.el === p) return; p.hidden = true; if (!openPanel) scrim.hidden = true; };
    if (instant || reduceMotion || p.id === 'search') done(); else setTimeout(done, 280);
    if (lastFocus && lastFocus.focus && !instant) lastFocus.focus({ preventScroll: true });
  }
  scrim.addEventListener('click', function () { close(); });
  $$('[data-close]').forEach(function (b) { b.addEventListener('click', function () { close(); }); });
  d.addEventListener('keydown', function (e) {
    var typing = /input|textarea/i.test(d.activeElement.tagName);
    if (!openPanel) {
      if (typing) return;
      if (e.key === '/') { e.preventDefault(); openSearch(); }
      else if (e.key === 'ArrowRight' && e.altKey) { var n = nextOf(current); if (n) navigate(n.id); }
      else if (e.key === 'ArrowLeft' && e.altKey) { var p = prevOf(current); if (p) navigate(p.id); }
      return;
    }
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    if (e.key === 'Tab') { // focus trap
      var f = focusables(openPanel.el); if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (e.shiftKey && d.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && d.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });
  function nextOf(v) { var i = views.indexOf(v); return i >= 0 ? views[i + 1] : null; }
  function prevOf(v) { var i = views.indexOf(v); return i > 0 ? views[i - 1] : null; }

  // Drawer (table of contents)
  var drawer = $('#toc'), btnToc = $('#btn-toc');
  btnToc.addEventListener('click', function () {
    open(drawer, btnToc);
    var cur = isChapter(current) && $('.toc-ch[data-ch="' + current.id + '"]');
    if (cur) {
      setSub(cur, true);
      var target = $('.toc-sub a.current', cur) || cur;
      setTimeout(function () { target.scrollIntoView({ block: 'center' }); }, 30);
    }
    setTimeout(function () { var f = $('.drawer-head [data-close]'); if (f) f.focus({ preventScroll: true }); }, 60);
  });
  function setSub(li, on) {
    var t = $('.toc-toggle', li), sub = $('.toc-sub', li);
    if (!t || !sub) return;
    t.setAttribute('aria-expanded', String(on)); sub.hidden = !on;
  }
  $$('.toc-toggle').forEach(function (t) {
    t.addEventListener('click', function () { setSub(t.closest('.toc-ch'), t.getAttribute('aria-expanded') !== 'true'); });
  });

  // Settings sheet
  var sheet = $('#settings'), btnSet = $('#btn-settings');
  btnSet.addEventListener('click', function () { open(sheet, btnSet); setTimeout(function () { var b = $('[aria-checked="true"]', sheet); if (b) b.focus({ preventScroll: true }); }, 60); });
  function swipeDownToClose(el) {
    var y0 = null;
    el.addEventListener('touchstart', function (e) { if (el.scrollTop <= 0 && !e.target.closest('textarea')) y0 = e.touches[0].clientY; }, { passive: true });
    el.addEventListener('touchmove', function (e) { if (y0 !== null) { var dy = e.touches[0].clientY - y0; if (dy > 0) el.style.transform = 'translateY(' + dy + 'px)'; } }, { passive: true });
    el.addEventListener('touchend', function (e) {
      if (y0 === null) return;
      var dy = e.changedTouches[0].clientY - y0; y0 = null; el.style.transform = '';
      if (dy > 80) close();
    });
  }
  swipeDownToClose(sheet);
  (function () { // swipe left to close drawer
    var x0 = null, y0 = 0;
    drawer.addEventListener('touchstart', function (e) { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
    drawer.addEventListener('touchend', function (e) {
      if (x0 === null) return;
      var dx = e.changedTouches[0].clientX - x0, dy = Math.abs(e.changedTouches[0].clientY - y0); x0 = null;
      if (dx < -70 && dy < 50) close();
    });
  })();

  /* ================= Views and routing ================= */
  function isChapter(v) { return !!v && v.tagName === 'ARTICLE'; }
  function viewOf(el) { return el ? el.closest('.view, article.chapter') : null; }
  function showView(v) {
    if (current === v) return false;
    if (current) viewScroll[current.id] = window.scrollY;
    views.forEach(function (x) { var on = x === v; x.classList.toggle('active', on); });
    current = v;
    d.body.setAttribute('data-view', v.id === 'top' ? 'cover' : v.id === 'contents' ? 'contents' : 'chapter');
    titleEl.textContent = isChapter(v) ? v.dataset.title : v.id === 'contents' ? 'Contents' : defaultTitle;
    $$('.toc-ch.current').forEach(function (x) { x.classList.remove('current'); });
    if (isChapter(v)) { var li = $('.toc-ch[data-ch="' + v.id + '"]'); if (li) li.classList.add('current'); }
    curMark = null;
    hideHlBar(); backPill.hidden = true;
    if (v.id === 'top') updateResumeButton();
    if (v.id === 'contents') paintProgress();
    return true;
  }
  // Route to an element id: show its page, then scroll to it (or restore/keep position).
  function route(id, opts) {
    opts = opts || {};
    var el = id ? d.getElementById(id) : null;
    var v = viewOf(el);
    if (!v) { el = v = $('#top'); }
    showView(v);
    revealTarget(el);
    measure();
    holdBarUntil = Date.now() + 700; showBar(true);
    var top = 0;
    if (opts.restoreY != null) top = opts.restoreY;
    else if (el !== v) top = el.getBoundingClientRect().top + window.scrollY - barH - 10;
    window.scrollTo({ top: Math.max(0, top), behavior: 'instant' });
    lastY = window.scrollY;
    onScroll();
    if (opts.focus !== false) {
      var h = el === v ? ($('h1, h2', v)) : el;
      if (h) { if (!h.hasAttribute('tabindex')) h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); }
    }
  }
  // Navigate with a browser-history entry when the page changes (so the phone's Back button works).
  function navigate(id, opts) {
    var el = d.getElementById(id); if (!el) return;
    var samePage = viewOf(el) === current;
    var url = id === 'top' ? location.pathname + location.search : '#' + id;
    if (samePage) history.replaceState(null, '', url); else history.pushState(null, '', url);
    route(id, opts);
  }
  function onHistory() {
    var id = decodeURIComponent(location.hash.slice(1)) || 'top';
    var el = d.getElementById(id), v = viewOf(el);
    // Going back to a page you were reading returns you to where you were on it.
    if (v && el === v && viewScroll[v.id] != null && v !== current) route(id, { restoreY: viewScroll[v.id], focus: false });
    else route(id, { focus: false });
  }
  window.addEventListener('popstate', onHistory);

  function revealTarget(el) {
    if (!el) return;
    var det = el.closest('details'); if (det && !det.open) det.open = true;
    if (el.tagName === 'DETAILS') el.open = true;
  }

  // In-page links
  var backPill = $('#backpill'), backTo = null, backT;
  d.addEventListener('click', function (e) {
    var a = e.target.closest('a[href^="#"]');
    if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey) return;
    if (a.id === 'cta-resume') return;
    var id = decodeURIComponent(a.getAttribute('href').slice(1)) || 'top';
    if (!d.getElementById(id)) return;
    e.preventDefault();
    var from = { view: current.id, y: window.scrollY };
    var inText = a.classList.contains('xref');
    if (openPanel) close(true);
    navigate(id);
    if (inText) {
      backTo = from; backPill.hidden = false; clearTimeout(backT);
      backT = setTimeout(function () { backPill.hidden = true; }, 15000);
    } else backPill.hidden = true;
  });
  backPill.addEventListener('click', function () {
    backPill.hidden = true;
    if (!backTo) return;
    var b = backTo; backTo = null;
    if (b.view === current.id) { holdBarUntil = Date.now() + 700; window.scrollTo({ top: b.y, behavior: 'instant' }); }
    else { history.pushState(null, '', '#' + b.view); route(b.view, { restoreY: b.y, focus: false }); }
  });
  // tapping the text brings the hidden top bar back (like an e-reader)
  $('#book').addEventListener('click', function (e) {
    if (e.target.closest('a, button, input, textarea, summary, .eq, .calc, .tbl-wrap, mark.hl')) return;
    var sel = window.getSelection && String(window.getSelection());
    if (!sel && topbar.classList.contains('hide')) showBar(true);
  });

  /* ================= Measurement & scroll tracking ================= */
  var marks = [], barH = 52, curMark = null, lastY = 0, ticking = false, holdBarUntil = 0;
  var progress = load('progress', {});
  function fitEquations(scope) {
    // stacked version if the one-line version does not fit; then shrink slightly (to 75%); then scroll sideways
    $$('.eq', scope).forEach(function (e) {
      e.style.removeProperty('--eqs');
      e.classList.remove('narrow');
      var w = $('.eq-wide', e);
      if (e.classList.contains('has-narrow') && w.scrollWidth > w.clientWidth + 1) e.classList.add('narrow');
      var v = $(e.classList.contains('narrow') ? '.eq-narrow' : '.eq-wide', e);
      var scale = 1;
      for (var k = 0; k < 3 && v.scrollWidth > v.clientWidth + 1 && scale > 0.75; k++) {
        scale = Math.max(0.75, scale * (v.clientWidth - 2) / v.scrollWidth);
        e.style.setProperty('--eqs', scale.toFixed(3));
      }
    });
  }
  var fittedWidth = {};
  function measure() {
    barH = topbar.offsetHeight;
    marks = [];
    if (!isChapter(current)) return;
    var w = current.clientWidth + ':' + (settings.size || 18) + ':' + (settings.face || 'serif');
    if (fittedWidth[current.id] !== w) { fitEquations(current); fittedWidth[current.id] = w; }
    var sy = window.scrollY;
    marks.push({ el: current, id: current.id, top: current.getBoundingClientRect().top + sy });
    $$('h3[id], details.sources', current).forEach(function (h) { marks.push({ el: h, id: h.id, top: h.getBoundingClientRect().top + sy }); });
    var end = $('.ch-end', current);
    current._end = end ? end.getBoundingClientRect().top + sy : current.getBoundingClientRect().bottom + sy;
    current._top = marks[0].top;
  }
  function markAt(y) {
    var probe = y + barH + 24, m = null;
    for (var i = 0; i < marks.length; i++) { if (marks[i].top <= probe) m = marks[i]; else break; }
    return m;
  }
  function showBar(on) { topbar.classList.toggle('hide', !on); }
  function onScroll() {
    ticking = false;
    var y = window.scrollY, vh = window.innerHeight;
    var dy = y - lastY;
    if (Date.now() < holdBarUntil || openPanel) showBar(true);
    else if (y < 80 || dy < -8) showBar(true);
    else if (dy > 8) showBar(false);
    lastY = y;
    if (!isChapter(current)) { bar.style.transform = 'scaleX(0)'; return; }
    // progress through this chapter: from its title to the end-of-chapter panel
    var f = clamp((y + vh - current._top) / Math.max(1, current._end - current._top), 0, 1);
    bar.style.transform = 'scaleX(' + f + ')';
    var old = progress[current.id] || 0;
    if (f > old + 0.004) { progress[current.id] = f > 0.97 ? 1 : +f.toFixed(3); paintProgress(); saveProgressSoon(); }
    var m = markAt(y);
    if (m !== curMark) {
      curMark = m;
      $$('.toc-sub a.current').forEach(function (x) { x.classList.remove('current'); x.removeAttribute('aria-current'); });
      if (m && m.el.tagName !== 'ARTICLE') { var a = $('.toc-sub a[data-sec="' + m.id + '"]'); if (a) { a.classList.add('current'); a.setAttribute('aria-current', 'location'); } }
    }
    saveResumeSoon();
  }
  window.addEventListener('scroll', function () { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }, { passive: true });
  var resizeT;
  function remeasure() { clearTimeout(resizeT); resizeT = setTimeout(function () { fittedWidth = {}; measure(); onScroll(); }, 120); }
  window.addEventListener('resize', remeasure);
  if ('ResizeObserver' in window) { var bookRO = new ResizeObserver(function () { clearTimeout(resizeT); resizeT = setTimeout(function () { measure(); onScroll(); }, 120); }); bookRO.observe($('#book')); }
  $$('details.sources').forEach(function (dt) { dt.addEventListener('toggle', function () { measure(); }); });

  var progT, resT;
  function saveProgressSoon() { clearTimeout(progT); progT = setTimeout(function () { save('progress', progress); }, 400); }
  function paintProgress() {
    chapters.forEach(function (c) {
      var f = progress[c.id] || 0;
      $$('[data-ch="' + c.id + '"] .toc-bar i, .card[data-ch="' + c.id + '"] .card-bar i').forEach(function (i) { i.style.width = (f * 100) + '%'; });
      var card = $('.card[data-ch="' + c.id + '"]'); if (card) card.classList.toggle('done', f >= 1);
    });
  }

  /* ---- reading position (resume) ---- */
  function captureAnchor() {
    if (!isChapter(current)) return null;
    var m = markAt(window.scrollY);
    if (!m) return null;
    var i = marks.indexOf(m), next = marks[i + 1];
    var span = (next ? next.top : current._end) - m.top;
    return { ch: current.id, id: m.id, f: span > 0 ? clamp((window.scrollY + barH + 24 - m.top) / span, 0, 1) : 0 };
  }
  function restoreAnchor(a) {
    if (!a) return;
    var m = marks.filter(function (x) { return x.id === a.id; })[0]; if (!m) return;
    var i = marks.indexOf(m), next = marks[i + 1];
    var span = (next ? next.top : current._end) - m.top;
    window.scrollTo({ top: Math.max(0, m.top + a.f * span - barH - 24), behavior: 'instant' });
  }
  function saveResumeSoon() { clearTimeout(resT); resT = setTimeout(function () { var a = captureAnchor(); if (a) save('resume', a); }, 600); }
  function labelFor(id) {
    var el = d.getElementById(id); if (!el) return '';
    var ch = el.closest('article.chapter'); if (!ch) return '';
    var short = ch.dataset.title.split(' · ')[0];
    if (el.tagName === 'H3') return short + ' · ' + el.textContent.replace('#', '').trim();
    if (el.tagName === 'DETAILS') return short + ' · Sources';
    return ch.dataset.title;
  }
  function updateResumeButton() {
    var r = load('resume', null), btn = $('#cta-resume');
    if (r && d.getElementById(r.id)) {
      btn.hidden = false;
      btn.innerHTML = 'Continue reading <small>' + escHtml(labelFor(r.id).split(' · ')[0]) + '</small>';
    } else btn.hidden = true;
  }
  $('#cta-resume').addEventListener('click', function (e) {
    e.preventDefault();
    var r = load('resume', null); if (!r) return;
    var el = d.getElementById(r.id), v = viewOf(el); if (!v) return;
    history.pushState(null, '', '#' + v.id);
    route(v.id, { focus: false });
    if (el.tagName === 'DETAILS') el.open = true;
    measure(); holdBarUntil = Date.now() + 700; restoreAnchor(r); onScroll();
  });

  /* ================= Toast ================= */
  var toast = $('#toast'), toastT;
  function showToast(text, act, fn, ms) {
    $('#toast-text').textContent = text;
    var b = $('#toast-act'); b.hidden = !act; b.textContent = act || ''; b.onclick = function () { if (fn) fn(); hideToast(); };
    toast.hidden = false; backPill.hidden = true; clearTimeout(toastT); toastT = setTimeout(hideToast, ms || 3000);
  }
  function hideToast() { toast.hidden = true; }
  $('#toast-x').addEventListener('click', hideToast);

  /* ================= Figures lightbox ================= */
  var lb = $('#lightbox'), lbImg = $('#lb-img'), lbScroll = $('#lb-scroll');
  $$('.fig-zoom').forEach(function (b) {
    b.addEventListener('click', function () {
      var img = $('img', b);
      lbImg.src = img.currentSrc || img.src; lbImg.alt = img.alt;
      $('#lb-cap').textContent = b.closest('figure').querySelector('figcaption strong').textContent;
      lbScroll.classList.remove('zoomed');
      if (lb.showModal) lb.showModal(); else window.open(lbImg.src, '_blank');
    });
  });
  $('#lb-close').addEventListener('click', function () { lb.close(); });
  var lastTap = 0;
  lbImg.addEventListener('click', function () {
    var now = Date.now();
    if (now - lastTap < 350 || !('ontouchstart' in window)) lbScroll.classList.toggle('zoomed');
    lastTap = now;
  });
  lb.addEventListener('click', function (e) { if (e.target === lb) lb.close(); });

  /* ================= Search ================= */
  var searchEl = $('#search'), input = $('#search-input'), results = $('#search-results'), status = $('#search-status');
  var index = null;
  function norm(s) { return s.toLowerCase().replace(/[–—]/g, '-').replace(/[’‘]/g, "'").replace(/[“”]/g, '"'); }
  function textOf(node) {
    var out = '';
    (function walk(n) {
      for (var c = n.firstChild; c; c = c.nextSibling) {
        if (c.nodeType === 3) out += c.nodeValue;
        else if (c.nodeType === 1) {
          if (c.classList.contains('katex')) { out += ' '; continue; }
          if (c.classList.contains('anchor') || c.classList.contains('fig-hint') || c.classList.contains('calc') || c.classList.contains('ch-end')) continue;
          walk(c);
          if (/^(P|LI|H3|TD|TH|FIGCAPTION|SUMMARY|DIV)$/.test(c.tagName)) out += ' ';
        }
      }
    })(node);
    return out.replace(/\s+/g, ' ').trim();
  }
  function buildIndex() {
    index = [];
    chapters.forEach(function (ch) {
      var body = $('.ch-body', ch), where = ch.dataset.title.split(' · ')[0];
      var seg = { id: ch.id, title: $('h2', ch).textContent, where: where, nodes: [$('.ch-head', ch)] };
      var segs = [seg];
      Array.prototype.forEach.call(body.children, function (el) {
        if (el.tagName === 'H3' || el.tagName === 'DETAILS') {
          seg = { id: el.id, title: el.tagName === 'H3' ? el.textContent.replace('#', '').trim() : 'Sources', where: where, nodes: [] };
          segs.push(seg);
          if (el.tagName === 'DETAILS') seg.nodes.push(el);
        } else seg.nodes.push(el);
      });
      segs.forEach(function (s) {
        s.text = s.nodes.map(textOf).join(' '); s.lc = norm(s.text); s.tlc = norm(s.title); delete s.nodes;
        index.push(s);
      });
    });
  }
  function openSearch() {
    open(searchEl, $('#btn-search'));
    if (!index) buildIndex();
    setTimeout(function () { input.focus(); input.select(); }, 30);
  }
  $('#btn-search').addEventListener('click', openSearch);
  var qT;
  input.addEventListener('input', function () { clearTimeout(qT); qT = setTimeout(runSearch, 110); });
  input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { var a = $('a', results); if (a) a.click(); } });
  function count(hay, needle) { var n = 0, i = 0; while ((i = hay.indexOf(needle, i)) >= 0) { n++; i += needle.length; } return n; }
  function highlightTerms(text, terms) {
    var lc = norm(text), ms = [];
    terms.forEach(function (t) { var i = 0; while ((i = lc.indexOf(t, i)) >= 0) { ms.push([i, i + t.length]); i += t.length; } });
    ms.sort(function (a, b) { return a[0] - b[0]; });
    var out = '', p = 0;
    ms.forEach(function (m) { if (m[0] < p) return; out += escHtml(text.slice(p, m[0])) + '<mark>' + escHtml(text.slice(m[0], m[1])) + '</mark>'; p = m[1]; });
    return out + escHtml(text.slice(p));
  }
  function runSearch() {
    var q = norm(input.value.trim());
    results.innerHTML = '';
    if (q.length < 2) { status.textContent = q ? 'Type at least two letters.' : ''; return; }
    var terms = q.split(/\s+/).filter(function (t) { return t.length >= 2; });
    var phrase = terms.length > 1 ? q : null;
    var hits = [];
    index.forEach(function (s) {
      var score = 0;
      for (var i = 0; i < terms.length; i++) {
        var n = count(s.lc, terms[i]); if (!n && s.tlc.indexOf(terms[i]) < 0) return;
        score += n + (s.tlc.indexOf(terms[i]) >= 0 ? 8 : 0);
      }
      if (phrase && s.lc.indexOf(phrase) >= 0) score += 10;
      hits.push({ s: s, score: score });
    });
    hits.sort(function (a, b) { return b.score - a.score; });
    status.textContent = hits.length ? hits.length + (hits.length === 1 ? ' place' : ' places') + ' found' + (hits.length > 60 ? ', showing the best 60' : '') : 'No matches. Try a shorter or different word.';
    var frag = d.createDocumentFragment();
    hits.slice(0, 60).forEach(function (h) {
      var s = h.s, pos = s.lc.indexOf(phrase || terms[0]);
      if (pos < 0) pos = 0;
      var a0 = Math.max(0, pos - 70), a1 = Math.min(s.text.length, pos + 130);
      var snip = (a0 > 0 ? '…' : '') + s.text.slice(a0, a1) + (a1 < s.text.length ? '…' : '');
      var li = d.createElement('li');
      li.innerHTML = '<a href="#' + s.id + '" data-q="' + escHtml(phrase || terms[0]) + '"><span class="sr-where">' + escHtml(s.where) + '</span><span class="sr-title">' + highlightTerms(s.title, terms) + '</span><span class="sr-snip">' + highlightTerms(snip, terms) + '</span></a>';
      frag.appendChild(li);
    });
    results.appendChild(frag);
  }
  results.addEventListener('click', function (e) {
    var a = e.target.closest('a'); if (!a) return;
    e.preventDefault(); e.stopPropagation();
    var id = a.getAttribute('href').slice(1), q = a.dataset.q;
    close(true);
    navigate(id, { focus: false });
    setTimeout(function () { flashHit(id, q); }, 30);
  });
  function sectionScope(start) {
    var scope = [];
    if (start.tagName === 'ARTICLE') { scope.push($('.ch-head', start)); var b = $('.ch-body', start); for (var c = b.firstElementChild; c && c.tagName !== 'H3' && c.tagName !== 'DETAILS'; c = c.nextElementSibling) scope.push(c); }
    else if (start.tagName === 'DETAILS') scope.push(start);
    else { scope.push(start); for (var e2 = start.nextElementSibling; e2 && e2.tagName !== 'H3' && e2.tagName !== 'DETAILS'; e2 = e2.nextElementSibling) scope.push(e2); }
    return scope;
  }
  function flashHit(id, q) {
    var start = d.getElementById(id); if (!start) return;
    var scope = sectionScope(start);
    for (var i = 0; i < scope.length; i++) {
      var w = d.createTreeWalker(scope[i], NodeFilter.SHOW_TEXT, { acceptNode: function (n) { return n.parentNode.closest('.katex') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT; } });
      var n;
      while ((n = w.nextNode())) {
        var k = norm(n.nodeValue).indexOf(q);
        if (k >= 0) {
          var r = d.createRange(); r.setStart(n, k); r.setEnd(n, k + q.length);
          var m = d.createElement('mark'); m.className = 'flash';
          try { r.surroundContents(m); } catch (err) { return; }
          var rect = m.getBoundingClientRect();
          holdBarUntil = Date.now() + 700;
          window.scrollTo({ top: Math.max(0, rect.top + window.scrollY - window.innerHeight * 0.35), behavior: 'instant' });
          setTimeout(function () { unwrap(m); }, 2600);
          return;
        }
      }
    }
  }
  function unwrap(m) { var p = m.parentNode; if (!p) return; while (m.firstChild) p.insertBefore(m.firstChild, m); p.removeChild(m); p.normalize(); }

  /* ================= Highlights =================
   * A highlight is stored as character offsets into the chapter's readable text (equations, buttons
   * and the notes box excluded), plus the quoted text so it can be re-found if the book changes. */
  var COLORS = ['yellow', 'green', 'blue', 'pink'];
  var highlights = load('highlights', []);
  if (!Array.isArray(highlights)) highlights = [];
  highlights = highlights.filter(function (h) { return h && typeof h.id === 'string' && typeof h.ch === 'string' && typeof h.text === 'string' && h.text.length > 0 && isFinite(h.s) && isFinite(h.e); });
  var chNotes = load('chnotes', {});
  if (!chNotes || typeof chNotes !== 'object' || Array.isArray(chNotes)) chNotes = {};
  function saveHL() { if (!save('highlights', highlights)) showToast('Could not save: storage is full or blocked in this browser.'); updateBadge(); }
  function skipNode(el) {
    return el.closest('.katex, .anchor, .fig-hint, .calc, .ch-end, button, .eq');
  }
  function textNodes(body) {
    var list = [], pos = 0;
    var w = d.createTreeWalker(body, NodeFilter.SHOW_TEXT, { acceptNode: function (n) { return skipNode(n.parentNode) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT; } });
    var n;
    while ((n = w.nextNode())) { list.push({ n: n, s: pos, e: pos + n.nodeValue.length }); pos += n.nodeValue.length; }
    return { list: list, text: list.map(function (x) { return x.n.nodeValue; }).join('') };
  }
  function bodyOf(chId) { var c = d.getElementById(chId); return c && $('.ch-body', c); }
  function pointToOffset(tn, container, offset, isStart) {
    for (var i = 0; i < tn.list.length; i++) if (tn.list[i].n === container) return tn.list[i].s + offset;
    var b = d.createRange(); b.setStart(container, offset);
    if (isStart) {
      for (var j = 0; j < tn.list.length; j++) if (b.comparePoint(tn.list[j].n, 0) >= 0) return tn.list[j].s;
      return tn.list.length ? tn.list[tn.list.length - 1].e : 0;
    }
    for (var k = tn.list.length - 1; k >= 0; k--) if (b.comparePoint(tn.list[k].n, tn.list[k].n.nodeValue.length) <= 0) return tn.list[k].e;
    return 0;
  }
  function selectionInfo() {
    var sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount || !isChapter(current)) return null;
    var r = sel.getRangeAt(0), body = $('.ch-body', current);
    if (!body.contains(r.commonAncestorContainer) && r.commonAncestorContainer !== body) return null;
    var anc = r.commonAncestorContainer.nodeType === 1 ? r.commonAncestorContainer : r.commonAncestorContainer.parentNode;
    if (anc.closest('textarea, input, .calc, .ch-end')) return null;
    var tn = textNodes(body);
    var s = pointToOffset(tn, r.startContainer, r.startOffset, true), e = pointToOffset(tn, r.endContainer, r.endOffset, false);
    var W = /[\p{L}\p{N}]/u; // snap to whole words so a slightly-off finger selection doesn't cut words
    while (s > 0 && W.test(tn.text[s - 1]) && W.test(tn.text[s])) s--;
    while (e < tn.text.length && W.test(tn.text[e]) && e > 0 && W.test(tn.text[e - 1])) e++;
    while (s < e && /\s/.test(tn.text[s])) s++;
    while (e > s && /\s/.test(tn.text[e - 1])) e--;
    if (e - s < 1) return null;
    return { ch: current.id, s: s, e: e, text: tn.text.slice(s, e) };
  }
  function locate(h, tn) { // returns [s, e] in current text, or null if the passage is gone
    if (!h.text || typeof h.text !== 'string') return null; // corrupted entry: never match
    if (tn.text.slice(h.s, h.e) === h.text) return [h.s, h.e];
    var best = -1, i = tn.text.indexOf(h.text);
    while (i >= 0) { if (best < 0 || Math.abs(i - h.s) < Math.abs(best - h.s)) best = i; i = tn.text.indexOf(h.text, i + 1); }
    return best >= 0 ? [best, best + h.text.length] : null;
  }
  function paintChapter(chId) {
    var body = bodyOf(chId); if (!body) return;
    $$('mark.hl', body).forEach(unwrap);
    var hs = highlights.filter(function (h) { return h.ch === chId; }).sort(function (a, b) { return a.s - b.s; });
    hs.forEach(function (h) {
      var tn = textNodes(body), loc = locate(h, tn);
      h.orphan = !loc; if (!loc) return;
      h.s = loc[0]; h.e = loc[1];
      var segs = [];
      tn.list.forEach(function (x) {
        var a = Math.max(h.s, x.s), b = Math.min(h.e, x.e);
        if (a < b && x.n.nodeValue.slice(a - x.s, b - x.s).trim()) segs.push({ n: x.n, a: a - x.s, b: b - x.s });
      });
      segs.forEach(function (sg, i) {
        var r = d.createRange(); r.setStart(sg.n, sg.a); r.setEnd(sg.n, sg.b);
        var m = d.createElement('mark');
        m.className = 'hl hl-' + (h.color || 'yellow') + (h.note && i === segs.length - 1 ? ' has-note' : '');
        m.dataset.hl = h.id;
        if (i === 0) { m.setAttribute('tabindex', '0'); m.setAttribute('role', 'button'); m.setAttribute('aria-label', 'Highlight' + (h.note ? ' with note' : '') + '. Tap to edit.'); }
        try { r.surroundContents(m); } catch (err) {}
      });
    });
  }
  function addHighlight(info, color) {
    // merge with any highlights it overlaps
    var overl = highlights.filter(function (h) { return h.ch === info.ch && !h.orphan && h.s < info.e && h.e > info.s; });
    var s = info.s, e = info.e, notes = [];
    overl.forEach(function (h) { s = Math.min(s, h.s); e = Math.max(e, h.e); if (h.note) notes.push(h.note); });
    highlights = highlights.filter(function (h) { return overl.indexOf(h) < 0; });
    var tn = textNodes(bodyOf(info.ch));
    var h = { id: 'h' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), ch: info.ch, s: s, e: e, text: tn.text.slice(s, e), color: color, note: notes.join('\n\n'), t: Date.now() };
    highlights.push(h);
    saveHL(); paintChapter(info.ch);
    return h;
  }
  function findHL(id) { return highlights.filter(function (h) { return h.id === id; })[0]; }
  function removeHL(id) {
    var h = findHL(id); if (!h) return;
    highlights = highlights.filter(function (x) { return x.id !== id; });
    saveHL(); paintChapter(h.ch); renderNotes();
    showToast('Highlight removed', 'Undo', function () { highlights.push(h); saveHL(); paintChapter(h.ch); renderNotes(); }, 5000);
  }

  // Highlight toolbar
  var hlbar = $('#hlbar'), pending = null, editing = null, selT, barPress = false;
  hlbar.addEventListener('mousedown', function (e) { e.preventDefault(); }); // keep the text selection alive
  hlbar.addEventListener('pointerdown', function () { barPress = true; });
  ['pointerup', 'pointercancel'].forEach(function (t) { hlbar.addEventListener(t, function () { setTimeout(function () { barPress = false; }, 400); }); });
  function showHlBar(mode) {
    hlbar.classList.toggle('edit', mode === 'edit');
    $('#hl-delete').hidden = mode !== 'edit';
    $('#hl-note span').textContent = mode === 'edit' && editing && editing.note ? 'Edit note' : 'Note';
    $$('.hl-dot', hlbar).forEach(function (b) { b.setAttribute('aria-pressed', String(mode === 'edit' && editing && editing.color === b.dataset.color)); });
    hlbar.hidden = false; backPill.hidden = true; toast.hidden = true;
  }
  function hideHlBar() { hlbar.hidden = true; pending = null; editing = null; }
  d.addEventListener('selectionchange', function () {
    clearTimeout(selT);
    selT = setTimeout(function () {
      if (openPanel || barPress) return;
      var info = selectionInfo();
      if (info) { pending = info; editing = null; showHlBar('new'); }
      else if (!editing) hideHlBar();
    }, 160);
  });
  $$('.hl-dot', hlbar).forEach(function (b) {
    b.addEventListener('click', function () {
      var c = b.dataset.color;
      if (editing) { editing.color = c; saveHL(); paintChapter(editing.ch); renderNotes(); hideHlBar(); return; }
      var info = pending || selectionInfo(); if (!info) return hideHlBar();
      addHighlight(info, c);
      clearSelection(); hideHlBar();
    });
  });
  $('#hl-note').addEventListener('click', function () {
    var h = editing;
    if (!h) { var info = pending || selectionInfo(); if (!info) return hideHlBar(); h = addHighlight(info, 'yellow'); clearSelection(); }
    hideHlBar(); openNoteEditor(h);
  });
  $('#hl-copy').addEventListener('click', function () {
    var t = editing ? editing.text : (pending ? pending.text : String(window.getSelection()));
    copyText(t, 'Copied'); clearSelection(); hideHlBar();
  });
  $('#hl-delete').addEventListener('click', function () { if (editing) { var id = editing.id; hideHlBar(); removeHL(id); } });
  function clearSelection() { var s = window.getSelection(); if (s) s.removeAllRanges(); }
  // tap a highlight to edit it
  $('#book').addEventListener('click', function (e) {
    var m = e.target.closest('mark.hl'); if (!m || e.target.closest('a')) return;
    var sel = window.getSelection(); if (sel && !sel.isCollapsed) return;
    editing = findHL(m.dataset.hl); pending = null;
    if (editing) showHlBar('edit');
  });
  $('#book').addEventListener('keydown', function (e) {
    var m = e.target.closest && e.target.closest('mark.hl');
    if (m && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); editing = findHL(m.dataset.hl); if (editing) showHlBar('edit'); }
  });
  d.addEventListener('pointerdown', function (e) {
    if (!hlbar.hidden && editing && !e.target.closest('#hlbar, mark.hl')) hideHlBar();
  });

  // Note editor
  var noteSheet = $('#noteedit'), neText = $('#ne-text'), neFor = null;
  swipeDownToClose(noteSheet);
  function openNoteEditor(h) {
    neFor = h;
    $('#ne-quote').textContent = h.text.length > 280 ? h.text.slice(0, 280) + '…' : h.text;
    $('#ne-quote').className = 'ne-quote q-' + (h.color || 'yellow');
    neText.value = h.note || '';
    open(noteSheet, null);
    setTimeout(function () { neText.focus(); }, 300);
  }
  $('#ne-save').addEventListener('click', function () {
    if (neFor) { neFor.note = neText.value.trim(); neFor.t = Date.now(); saveHL(); paintChapter(neFor.ch); renderNotes(); showToast(neFor.note ? 'Note saved' : 'Highlight saved'); }
    neFor = null; close();
  });
  $('#ne-delete').addEventListener('click', function () { var h = neFor; neFor = null; close(true); if (h) removeHL(h.id); });

  // Chapter notes boxes
  $$('.ch-notes-text').forEach(function (ta) {
    var ch = ta.dataset.ch, st = $('.ch-notes-status', ta.parentNode), t;
    ta.value = chNotes[ch] || '';
    autosize(ta);
    ta.addEventListener('input', function () {
      autosize(ta); st.textContent = 'Saving…'; clearTimeout(t);
      t = setTimeout(function () {
        if (ta.value.trim()) chNotes[ch] = ta.value; else delete chNotes[ch];
        st.textContent = save('chnotes', chNotes) ? 'Saved on this device' : 'Could not save in this browser';
        updateBadge();
      }, 400);
    });
  });
  function autosize(ta) { ta.style.height = 'auto'; ta.style.height = Math.max(110, ta.scrollHeight + 2) + 'px'; }

  /* ================= Notes panel ================= */
  var notesPanel = $('#notes'), notesList = $('#notes-list'), nfilter = 'all';
  function updateBadge() {
    var n = highlights.length + Object.keys(chNotes).length, b = $('#notes-badge');
    b.hidden = !n; b.textContent = n > 99 ? '99+' : String(n);
  }
  $('#btn-notes').addEventListener('click', function () { renderNotes(); open(notesPanel, $('#btn-notes')); setTimeout(function () { var f = $('.panel-head [data-close]', notesPanel); if (f) f.focus({ preventScroll: true }); }, 60); });
  $$('[data-nfilter]').forEach(function (b) { b.addEventListener('click', function () { nfilter = b.dataset.nfilter; $$('[data-nfilter]').forEach(function (x) { x.setAttribute('aria-checked', String(x === b)); }); renderNotes(); }); });
  function chTitle(chId) { var c = d.getElementById(chId); return c ? c.dataset.title : chId; }
  function renderNotes() {
    var out = '', total = 0;
    chapters.forEach(function (c) {
      if (nfilter === 'here' && c !== current) return;
      var hs = highlights.filter(function (h) { return h.ch === c.id && (nfilter !== 'notes' || h.note); }).sort(function (a, b) { return a.s - b.s; });
      var cn = chNotes[c.id];
      if (!hs.length && !cn) return;
      out += '<section class="nl-ch"><h3>' + escHtml(c.dataset.title) + '</h3>';
      if (cn) { total++; out += '<div class="nl-item nl-own"><p class="nl-label">My chapter notes</p><p class="nl-note">' + escHtml(cn) + '</p><div class="nl-btns"><button type="button" class="chip" data-go-notes="' + c.id + '">Open</button></div></div>'; }
      hs.forEach(function (h) {
        total++;
        out += '<div class="nl-item"><blockquote class="nl-quote q-' + (h.color || 'yellow') + '">' + escHtml(h.text.length > 320 ? h.text.slice(0, 320) + '…' : h.text) + '</blockquote>' +
          (h.orphan ? '<p class="nl-orphan">This passage changed in a newer version of the book.</p>' : '') +
          (h.note ? '<p class="nl-note">' + escHtml(h.note) + '</p>' : '') +
          '<div class="nl-btns">' + (h.orphan ? '' : '<button type="button" class="chip" data-go-hl="' + h.id + '">Go to</button>') +
          '<button type="button" class="chip" data-edit-hl="' + h.id + '">' + (h.note ? 'Edit note' : 'Add note') + '</button>' +
          '<button type="button" class="chip" data-del-hl="' + h.id + '">Remove</button></div></div>';
      });
      out += '</section>';
    });
    notesList.innerHTML = total ? out : '<div class="nl-empty"><p><strong>No ' + (nfilter === 'notes' ? 'notes' : 'highlights or notes') + (nfilter === 'here' ? ' in this chapter' : '') + ' yet.</strong></p><p>Select any text in a chapter and choose a colour or <em>Note</em> in the bar that appears at the bottom. Each chapter also ends with a box for your own notes.</p></div>';
  }
  notesList.addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    if (b.dataset.goHl) {
      var h = findHL(b.dataset.goHl); if (!h) return;
      close(true); navigate(h.ch, { focus: false });
      var m = $('mark.hl[data-hl="' + h.id + '"]');
      if (m) { holdBarUntil = Date.now() + 700; window.scrollTo({ top: Math.max(0, m.getBoundingClientRect().top + window.scrollY - window.innerHeight * 0.3), behavior: 'instant' }); $$('mark.hl[data-hl="' + h.id + '"]').forEach(function (x) { x.classList.add('pulse'); setTimeout(function () { x.classList.remove('pulse'); }, 1800); }); }
    } else if (b.dataset.editHl) { var h2 = findHL(b.dataset.editHl); if (h2) { close(true); openNoteEditor(h2); } }
    else if (b.dataset.delHl) removeHL(b.dataset.delHl);
    else if (b.dataset.goNotes) {
      close(true); navigate(b.dataset.goNotes, { focus: false });
      var ta = $('#note-' + b.dataset.goNotes);
      if (ta) { holdBarUntil = Date.now() + 700; window.scrollTo({ top: ta.getBoundingClientRect().top + window.scrollY - barH - 60, behavior: 'instant' }); ta.focus({ preventScroll: true }); }
    }
  });
  function notesMarkdown() {
    var md = '# My notes: ' + $('#cover-h').textContent + '\n\n';
    chapters.forEach(function (c) {
      var hs = highlights.filter(function (h) { return h.ch === c.id; }).sort(function (a, b) { return a.s - b.s; });
      if (!hs.length && !chNotes[c.id]) return;
      md += '## ' + chTitle(c.id) + '\n\n';
      if (chNotes[c.id]) md += '**My chapter notes**\n\n' + chNotes[c.id].trim() + '\n\n';
      hs.forEach(function (h) { md += '> ' + h.text.replace(/\n/g, ' ') + '\n\n' + (h.note ? h.note.trim() + '\n\n' : ''); });
    });
    return md;
  }
  function copyText(t, msg) {
    function fallback() {
      var ta = d.createElement('textarea'); ta.value = t; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
      d.body.appendChild(ta); ta.select();
      var ok = false; try { ok = d.execCommand('copy'); } catch (e) {}
      d.body.removeChild(ta); showToast(ok ? msg : 'Copy is blocked here; select and copy the text manually.');
    }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(function () { showToast(msg); }, fallback);
    else fallback();
  }
  $('#notes-copy').addEventListener('click', function () {
    if (!highlights.length && !Object.keys(chNotes).length) return showToast('Nothing to copy yet');
    copyText(notesMarkdown(), 'All highlights and notes copied');
  });
  $('#notes-download').addEventListener('click', function () {
    if (!highlights.length && !Object.keys(chNotes).length) return showToast('Nothing to download yet');
    try {
      var blob = new Blob([notesMarkdown()], { type: 'text/markdown' }), a = d.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = 'bec-rb87-notes.md'; d.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    } catch (e) { copyText(notesMarkdown(), 'Downloads are blocked here, so the notes were copied instead'); }
  });

  /* ================= Start-up ================= */
  function init() {
    chapters.forEach(function (c) { paintChapter(c.id); });
    paintProgress(); updateBadge(); updateResumeButton();
    root.classList.add('booted');
    var h = decodeURIComponent(location.hash.slice(1));
    route(h && d.getElementById(h) ? h : 'top', { focus: false });
  }
  if (d.fonts && d.fonts.ready) d.fonts.ready.then(init); else window.addEventListener('load', init);
  window.addEventListener('load', function () { fittedWidth = {}; measure(); onScroll(); });
  function persist() { var a = captureAnchor(); if (a) save('resume', a); save('progress', progress); }
  window.addEventListener('pagehide', persist);
  d.addEventListener('visibilitychange', function () { if (d.visibilityState === 'hidden') persist(); });

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () {}); });
  }
})();
