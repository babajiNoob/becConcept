(function () {
  'use strict';
  var d = document, root = d.documentElement, LS = 'becbook:';
  function $(s, c) { return (c || d).querySelector(s); }
  function $$(s, c) { return Array.prototype.slice.call((c || d).querySelectorAll(s)); }
  function load(k, def) { try { var v = localStorage.getItem(LS + k); return v ? JSON.parse(v) : def; } catch (e) { return def; } }
  function save(k, v) { try { localStorage.setItem(LS + k, JSON.stringify(v)); } catch (e) {} }
  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
  function escHtml(s) { return s.replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var topbar = $('#topbar'), titleEl = $('#topbar-title span'), bar = $('#progress-bar');
  var chapters = $$('article.chapter');
  var defaultTitle = titleEl.textContent;

  /* ================= Settings ================= */
  var settings = load('settings', {});
  var SIZES = [15, 16, 17, 18, 19, 20, 22, 24, 26];
  function themeColor() {
    var bg = getComputedStyle(d.body).backgroundColor;
    $('#meta-theme').setAttribute('content', bg);
  }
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
    // keep the reader's place when the text reflows
    requestAnimationFrame(function () { measure(); restoreAnchor(anchor); });
  }
  $$('[data-theme-set]').forEach(function (b) { b.addEventListener('click', function () { changeSetting('theme', b.dataset.themeSet); }); });
  $$('[data-face-set]').forEach(function (b) { b.addEventListener('click', function () { changeSetting('face', b.dataset.faceSet); }); });
  $$('[data-lh-set]').forEach(function (b) { b.addEventListener('click', function () { changeSetting('lh', b.dataset.lhSet); }); });
  $('#size-down').addEventListener('click', function () { var i = SIZES.indexOf(settings.size || 18); changeSetting('size', SIZES[Math.max(0, (i < 0 ? 3 : i) - 1)]); });
  $('#size-up').addEventListener('click', function () { var i = SIZES.indexOf(settings.size || 18); changeSetting('size', SIZES[Math.min(SIZES.length - 1, (i < 0 ? 3 : i) + 1)]); });
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', themeColor);
  // two-tap confirmation (no browser confirm(), which embedded viewers may block)
  var resetBtn = $('#reset-progress'), resetArmed = null;
  resetBtn.addEventListener('click', function () {
    if (!resetArmed) {
      resetBtn.textContent = 'Tap again to clear progress and your saved place';
      resetArmed = setTimeout(function () { resetArmed = null; resetBtn.textContent = 'Clear my reading progress'; }, 4000);
      return;
    }
    clearTimeout(resetArmed); resetArmed = null;
    progress = {}; save('progress', progress); save('resume', null); paintProgress(); updateResumeButton();
    resetBtn.textContent = 'Progress cleared';
    setTimeout(function () { resetBtn.textContent = 'Clear my reading progress'; }, 2500);
  });
  applySettings();

  /* ================= Overlays (drawer, sheets, search) ================= */
  var scrim = $('#scrim'), openPanel = null, lastFocus = null;
  function focusables(el) { return $$('a[href], button:not([disabled]), input, [tabindex]:not([tabindex="-1"])', el).filter(function (x) { return x.offsetParent !== null; }); }
  function open(panel, btn) {
    if (openPanel) close(true);
    lastFocus = d.activeElement;
    openPanel = { el: panel, btn: btn };
    panel.hidden = false;
    if (panel.id !== 'search') { scrim.hidden = false; }
    d.body.classList.add('locked');
    btn && btn.setAttribute('aria-expanded', 'true');
    requestAnimationFrame(function () { requestAnimationFrame(function () { panel.classList.add('on'); scrim.classList.add('on'); }); });
    showBar(true);
  }
  function close(instant) {
    if (!openPanel) return;
    var p = openPanel.el, btn = openPanel.btn;
    openPanel = null;
    p.classList.remove('on'); scrim.classList.remove('on');
    btn && btn.setAttribute('aria-expanded', 'false');
    d.body.classList.remove('locked');
    var done = function () { p.hidden = true; scrim.hidden = true; };
    if (instant || reduceMotion || p.id === 'search') done(); else setTimeout(done, 280);
    if (lastFocus && lastFocus.focus && !instant) lastFocus.focus({ preventScroll: true });
  }
  scrim.addEventListener('click', function () { close(); });
  $$('[data-close]').forEach(function (b) { b.addEventListener('click', function () { close(); }); });
  d.addEventListener('keydown', function (e) {
    if (!openPanel) {
      if (e.key === '/' && !/input|textarea/i.test(d.activeElement.tagName)) { e.preventDefault(); openSearch(); }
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

  // Drawer
  var drawer = $('#toc'), btnToc = $('#btn-toc');
  btnToc.addEventListener('click', function () {
    open(drawer, btnToc);
    var cur = curChapter && $('.toc-ch[data-ch="' + curChapter.id + '"]');
    if (cur) {
      setSub(cur, true);
      var target = $('.toc-sub a.current', cur) || cur;
      setTimeout(function () { target.scrollIntoView({ block: 'center' }); }, 30);
    }
    setTimeout(function () { var f = $('.drawer-head [data-close]'); f && f.focus({ preventScroll: true }); }, 60);
  });
  function setSub(li, on) {
    var t = $('.toc-toggle', li), sub = $('.toc-sub', li);
    if (!t || !sub) return;
    t.setAttribute('aria-expanded', String(on)); sub.hidden = !on;
  }
  $$('.toc-toggle').forEach(function (t) {
    t.addEventListener('click', function () { setSub(t.closest('.toc-ch'), t.getAttribute('aria-expanded') !== 'true'); });
  });
  drawer.addEventListener('click', function (e) { var a = e.target.closest('a[href^="#"]'); if (a) close(true); });

  // Settings
  var sheet = $('#settings'), btnSet = $('#btn-settings');
  btnSet.addEventListener('click', function () { open(sheet, btnSet); setTimeout(function () { var b = $('[aria-checked="true"]', sheet); b && b.focus({ preventScroll: true }); }, 60); });
  // swipe down to dismiss bottom sheet
  (function () {
    var y0 = null;
    sheet.addEventListener('touchstart', function (e) { if (sheet.scrollTop <= 0) y0 = e.touches[0].clientY; }, { passive: true });
    sheet.addEventListener('touchmove', function (e) { if (y0 !== null) { var dy = e.touches[0].clientY - y0; if (dy > 0) sheet.style.transform = 'translateY(' + dy + 'px)'; } }, { passive: true });
    sheet.addEventListener('touchend', function (e) {
      if (y0 === null) return;
      var dy = e.changedTouches[0].clientY - y0; y0 = null; sheet.style.transform = '';
      if (dy > 80) close();
    });
  })();
  // swipe left to close drawer
  (function () {
    var x0 = null, y0 = 0;
    drawer.addEventListener('touchstart', function (e) { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
    drawer.addEventListener('touchend', function (e) {
      if (x0 === null) return;
      var dx = e.changedTouches[0].clientX - x0, dy = Math.abs(e.changedTouches[0].clientY - y0); x0 = null;
      if (dx < -70 && dy < 50) close();
    });
  })();

  /* ================= Layout measurement & scroll tracking ================= */
  var marks = [];   // {el, id, top, ch}
  var chTops = [];  // {el, top, bottom}
  var barH = 52;
  function fitEquations() {
    // 1) use the stacked version if the one-line version does not fit; 2) shrink slightly (to 75%) if still too wide;
    // anything wider after that scrolls sideways inside its box.
    $$('.eq').forEach(function (e) {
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
  function measure() {
    fitEquations();
    var sy = window.scrollY;
    barH = topbar.offsetHeight;
    chTops = chapters.map(function (c) { var r = c.getBoundingClientRect(); return { el: c, top: r.top + sy, bottom: r.bottom + sy }; });
    marks = [];
    chapters.forEach(function (c) {
      marks.push({ el: c, id: c.id, top: c.getBoundingClientRect().top + sy, ch: c });
      $$('h3[id], details.sources', c).forEach(function (h) { marks.push({ el: h, id: h.id, top: h.getBoundingClientRect().top + sy, ch: c }); });
    });
    marks.sort(function (a, b) { return a.top - b.top; });
  }
  var curChapter = null, curMark = null, lastY = window.scrollY, ticking = false, holdBarUntil = 0;
  var progress = load('progress', {});
  function markAt(y) {
    var probe = y + barH + 24, m = null;
    for (var i = 0; i < marks.length; i++) { if (marks[i].top <= probe) m = marks[i]; else break; }
    return m;
  }
  function onScroll() {
    ticking = false;
    var y = window.scrollY, vh = window.innerHeight, max = d.documentElement.scrollHeight - vh;
    bar.style.transform = 'scaleX(' + (max > 0 ? clamp(y / max, 0, 1) : 0) + ')';
    // hide bar when reading downward, reveal on upward scroll
    var dy = y - lastY;
    if (Date.now() < holdBarUntil) showBar(true);
    else if (!openPanel) {
      if (y < 80 || dy < -8) showBar(true);
      else if (dy > 8) showBar(false);
    }
    lastY = y;
    var m = markAt(y);
    var ch = m ? m.ch : null;
    if (ch !== curChapter) {
      curChapter = ch;
      titleEl.textContent = ch ? ch.dataset.title : defaultTitle;
      $$('.toc-ch.current').forEach(function (x) { x.classList.remove('current'); });
      if (ch) { var li = $('.toc-ch[data-ch="' + ch.id + '"]'); li && li.classList.add('current'); }
    }
    if (m !== curMark) {
      curMark = m;
      $$('.toc-sub a.current').forEach(function (x) { x.classList.remove('current'); x.removeAttribute('aria-current'); });
      if (m && m.el.tagName !== 'ARTICLE') { var a = $('.toc-sub a[data-sec="' + m.id + '"]'); if (a) { a.classList.add('current'); a.setAttribute('aria-current', 'location'); } }
    }
    // per-chapter progress (how far the bottom of the screen has travelled through each chapter)
    var changed = false;
    chTops.forEach(function (c) {
      var atEnd = y + vh >= d.documentElement.scrollHeight - 4 && c.top < y + vh;
      if (c.el !== curChapter && !atEnd) return; // only the chapter being read (or anything visible at the very end)
      var f = clamp((y + vh - c.top) / (c.bottom - c.top), 0, 1);
      if (y + vh >= d.documentElement.scrollHeight - 4 && y + vh >= c.bottom) f = 1;
      var old = progress[c.el.id] || 0;
      if (f > old + 0.004) { progress[c.el.id] = f > 0.97 ? 1 : +f.toFixed(3); changed = true; }
    });
    if (changed) { paintProgress(); saveProgressSoon(); }
    saveResumeSoon();
  }
  function showBar(on) { topbar.classList.toggle('hide', !on); }
  window.addEventListener('scroll', function () { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }, { passive: true });
  var resizeT;
  window.addEventListener('resize', function () { clearTimeout(resizeT); resizeT = setTimeout(function () { measure(); onScroll(); }, 120); });
  if ('ResizeObserver' in window) {
    var roT; new ResizeObserver(function () { clearTimeout(roT); roT = setTimeout(function () { measure(); onScroll(); }, 100); }).observe($('#book'));
  }

  var progT, resT;
  function saveProgressSoon() { clearTimeout(progT); progT = setTimeout(function () { save('progress', progress); }, 400); }
  function paintProgress() {
    chapters.forEach(function (c) {
      var f = progress[c.id] || 0;
      $$('[data-ch="' + c.id + '"] .toc-bar i, [data-ch="' + c.id + '"] .card-bar i').forEach(function (i) { i.style.width = (f * 100) + '%'; });
      var card = $('.card[data-ch="' + c.id + '"]'); if (card) card.classList.toggle('done', f >= 1);
    });
  }

  /* ---- reading position (resume) ---- */
  function captureAnchor() {
    var m = markAt(window.scrollY);
    if (!m) return null;
    var i = marks.indexOf(m), next = marks[i + 1];
    var span = (next ? next.top : chTops[chTops.length - 1].bottom) - m.top;
    return { id: m.id, f: span > 0 ? clamp((window.scrollY + barH + 24 - m.top) / span, 0, 1) : 0 };
  }
  function restoreAnchor(a) {
    if (!a) return;
    var m = marks.filter(function (x) { return x.id === a.id; })[0]; if (!m) return;
    var i = marks.indexOf(m), next = marks[i + 1];
    var span = (next ? next.top : chTops[chTops.length - 1].bottom) - m.top;
    window.scrollTo({ top: Math.max(0, m.top + a.f * span - barH - 24), behavior: 'instant' });
  }
  function saveResumeSoon() {
    clearTimeout(resT);
    resT = setTimeout(function () {
      var a = captureAnchor();
      if (a) save('resume', a); else if (window.scrollY < 200) {/* on the cover: keep last place */}
    }, 600);
  }
  function labelFor(id) {
    var el = d.getElementById(id); if (!el) return '';
    var ch = el.closest('article.chapter');
    var chLabel = ch ? ch.dataset.title : '';
    if (el.tagName === 'H3') { var t = el.textContent.replace('#', '').trim(); return chLabel.split(' · ')[0] + ' · ' + t; }
    if (el.tagName === 'DETAILS') return chLabel.split(' · ')[0] + ' · Sources';
    return chLabel;
  }
  function updateResumeButton() {
    var r = load('resume', null), btn = $('#cta-resume');
    if (r && d.getElementById(r.id)) {
      btn.hidden = false; btn.innerHTML = 'Continue <small>' + escHtml(labelFor(r.id).split(' · ')[0]) + '</small>';
      $('#cta-start').textContent = 'From the start';
    } else { btn.hidden = true; $('#cta-start').textContent = 'Start reading'; }
  }
  $('#cta-resume').addEventListener('click', function (e) { e.preventDefault(); resume(); });
  function resume() {
    var r = load('resume', null); if (!r) return;
    var el = d.getElementById(r.id);
    if (el && el.tagName === 'DETAILS') el.open = true;
    measure(); holdBarUntil = Date.now() + 600; restoreAnchor(r); hideToast();
  }

  /* ================= Toast ================= */
  var toast = $('#toast'), toastT;
  function showToast(text, act, fn, ms) {
    $('#toast-text').textContent = text;
    var b = $('#toast-act'); b.textContent = act; b.onclick = function () { fn(); hideToast(); };
    toast.hidden = false; backPill.hidden = true; clearTimeout(toastT); if (ms) toastT = setTimeout(hideToast, ms);
  }
  function hideToast() { toast.hidden = true; }
  $('#toast-x').addEventListener('click', hideToast);

  /* ================= Links, hash targets, back pill ================= */
  function revealTarget(el) {
    if (!el) return;
    var det = el.closest('details'); if (det && !det.open) det.open = true;
    if (el.tagName === 'DETAILS') el.open = true;
  }
  function goTo(id, opts) {
    var el = d.getElementById(id); if (!el) return false;
    revealTarget(el);
    measure();
    holdBarUntil = Date.now() + 600; showBar(true);
    var top = id === 'top' ? 0 : el.getBoundingClientRect().top + window.scrollY - barH - 10;
    window.scrollTo({ top: Math.max(0, top), behavior: (opts && opts.smooth && !reduceMotion) ? 'smooth' : 'instant' });
    if (history.replaceState) history.replaceState(null, '', id === 'top' ? location.pathname + location.search : '#' + id);
    return true;
  }
  var backPill = $('#backpill'), backY = null, backT;
  d.addEventListener('click', function (e) {
    var a = e.target.closest('a[href^="#"]');
    if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey) return;
    var id = decodeURIComponent(a.getAttribute('href').slice(1)) || 'top';
    if (a.id === 'cta-resume') return;
    if (!d.getElementById(id)) return;
    e.preventDefault();
    var fromY = window.scrollY;
    var inText = a.classList.contains('xref') || a.closest('.ch-body');
    goTo(id, { smooth: false });
    if (id !== 'top') { var tgt = d.getElementById(id); var h = tgt.tagName === 'ARTICLE' ? $('h2', tgt) : tgt; if (h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); } }
    hideToast();
    if (inText) { backY = fromY; backPill.hidden = false; clearTimeout(backT); backT = setTimeout(function () { backPill.hidden = true; }, 15000); }
    else backPill.hidden = true;
    setTimeout(function () { showBar(true); }, 50);
  });
  // tapping the text brings the hidden top bar back (like an e-reader)
  $('#book').addEventListener('click', function (e) {
    if (e.target.closest('a, button, input, summary, .eq, .calc, .tbl-wrap')) return;
    var sel = window.getSelection && String(window.getSelection());
    if (!sel && topbar.classList.contains('hide')) showBar(true);
  });
  backPill.addEventListener('click', function () {
    holdBarUntil = Date.now() + 600;
    if (backY !== null) window.scrollTo({ top: backY, behavior: 'instant' });
    backPill.hidden = true; backY = null;
  });
  window.addEventListener('hashchange', function () { var id = location.hash.slice(1); if (id) goTo(decodeURIComponent(id)); });
  $$('details.sources').forEach(function (dt) { dt.addEventListener('toggle', function () { measure(); }); });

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
          if (c.classList.contains('anchor') || c.classList.contains('fig-hint') || c.classList.contains('calc')) continue;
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
      var body = $('.ch-body', ch), chTitle = ch.dataset.title;
      var seg = { id: ch.id, title: $('h2', ch).textContent, where: chTitle.split(' · ')[0], nodes: [$('.ch-head', ch)] };
      var segs = [seg];
      Array.prototype.forEach.call(body.children, function (el) {
        if (el.tagName === 'H3' || el.tagName === 'DETAILS') {
          seg = { id: el.id, title: el.tagName === 'H3' ? el.textContent.replace('#', '').trim() : 'Sources', where: chTitle.split(' · ')[0], nodes: [] };
          segs.push(seg);
          if (el.tagName === 'DETAILS') seg.nodes.push(el);
        } else seg.nodes.push(el);
      });
      segs.forEach(function (s) {
        var t = s.nodes.map(textOf).join(' ');
        s.text = t; s.lc = norm(t); s.tlc = norm(s.title); delete s.nodes;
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
      li.innerHTML = '<a href="#' + s.id + '" data-q="' + escHtml(phrase || terms[0]) + '"><span class="sr-where">' + escHtml(s.where) + '</span><span class="sr-title">' + highlight(s.title, terms) + '</span><span class="sr-snip">' + highlight(snip, terms) + '</span></a>';
      frag.appendChild(li);
    });
    results.appendChild(frag);
  }
  function count(hay, needle) { var n = 0, i = 0; while ((i = hay.indexOf(needle, i)) >= 0) { n++; i += needle.length; } return n; }
  function highlight(text, terms) {
    var lc = norm(text), marks = [];
    terms.forEach(function (t) { var i = 0; while ((i = lc.indexOf(t, i)) >= 0) { marks.push([i, i + t.length]); i += t.length; } });
    marks.sort(function (a, b) { return a[0] - b[0]; });
    var out = '', p = 0;
    marks.forEach(function (m) { if (m[0] < p) return; out += escHtml(text.slice(p, m[0])) + '<mark>' + escHtml(text.slice(m[0], m[1])) + '</mark>'; p = m[1]; });
    return out + escHtml(text.slice(p));
  }
  results.addEventListener('click', function (e) {
    var a = e.target.closest('a'); if (!a) return;
    e.preventDefault(); e.stopPropagation();
    var id = a.getAttribute('href').slice(1), q = a.dataset.q;
    close(true);
    goTo(id);
    setTimeout(function () { flashHit(id, q); }, 30);
  });
  function flashHit(id, q) {
    var start = d.getElementById(id); if (!start) return;
    var scope = [];
    if (start.tagName === 'ARTICLE') { scope.push($('.ch-head', start)); var b = $('.ch-body', start); for (var c = b.firstElementChild; c && c.tagName !== 'H3' && c.tagName !== 'DETAILS'; c = c.nextElementSibling) scope.push(c); }
    else if (start.tagName === 'DETAILS') scope.push(start);
    else { scope.push(start); for (var e2 = start.nextElementSibling; e2 && e2.tagName !== 'H3' && e2.tagName !== 'DETAILS'; e2 = e2.nextElementSibling) scope.push(e2); }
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
          window.scrollTo({ top: Math.max(0, rect.top + window.scrollY - window.innerHeight * 0.35), behavior: 'instant' });
          setTimeout(function () { var p = m.parentNode; if (!p) return; while (m.firstChild) p.insertBefore(m.firstChild, m); p.removeChild(m); p.normalize(); }, 2600);
          return;
        }
      }
    }
  }

  /* ================= Calculator (Appendix A) ================= */
  (function calcUI() {
    var mount = $('#calc-mount'); if (!mount || !window.BECCalc) return;
    var DEF = { logN: Math.log10(2e5), fr: 100, fz: 20, a: 100.40, tof: 20 };
    var st = Object.assign({}, DEF);
    var SUPD = { '-': '⁻', '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' };
    function sup(n) { return String(n).replace(/[-0-9]/g, function (c) { return SUPD[c]; }); }
    function sig(x, s) { s = s || 3; if (!isFinite(x)) return '—'; if (x === 0) return '0'; var e = Math.floor(Math.log10(Math.abs(x))); var dgt = Math.max(0, s - 1 - e); return x.toFixed(Math.min(dgt, 6)); }
    function sci(x, s) { if (!isFinite(x)) return '—'; var e = Math.floor(Math.log10(Math.abs(x))); if (e >= -2 && e <= 4) return sig(x, s); var m = x / Math.pow(10, e); var ms = m.toFixed((s || 3) - 1); if (ms.indexOf('10') === 0) { e++; ms = (m / 10).toFixed((s || 3) - 1); } return ms + ' × 10' + sup(e); }
    function sec(s) { return '<a class="xref" href="#s-' + s.replace('.', '-') + '">' + s + '</a>'; }
    mount.outerHTML = '<div class="calc" id="calc">' +
      '<div class="calc-head"><h4>Try your own condensate</h4><p>Move the sliders to see how every number in the table below changes. The formulas are the ones in the table (Thomas–Fermi, T ≪ T<sub>c</sub>, ⁸⁷Rb mass); the starting values reproduce the book’s reference condensate.</p></div>' +
      '<div class="calc-in">' +
      field('N', 'Atom number N', 3, 7, 0.01, st.logN, 'log scale') +
      field('fr', 'Radial frequency ω⊥/2π', 5, 1000, 1, st.fr, 'Hz') +
      field('fz', 'Axial frequency ω<sub>z</sub>/2π', 2, 1000, 1, st.fz, 'Hz') +
      field('a', 'Scattering length a', 10, 300, 0.1, st.a, 'Bohr radii; ⁸⁷Rb |1, −1⟩ is 100.40') +
      field('tof', 'Time of flight', 0, 50, 1, st.tof, 'ms') +
      '</div>' +
      '<div class="calc-actions"><button type="button" class="chip" id="calc-reset">Reset to the book’s values</button></div>' +
      '<div id="calc-warn"></div>' +
      '<div class="calc-out" id="calc-out" aria-live="polite"></div>' +
      '<p class="calc-note">All calculations are done in SI units; magnetic field gradients are reported in G/cm (1 G = 10⁻⁴ T). Densities are shown in m⁻³ with the lab’s cm⁻³ alongside. Expansion uses the exact scaling equations; the book’s ×12.6 and ×1.65 come from Castin and Dum’s small-ω<sub>z</sub>/ω⊥ formula, shown for comparison. The three-body lifetime uses L₃ = 5.8 × 10⁻³⁰ cm⁶/s for |1, −1⟩ and ⟨n²⟩ = (8/21) n₀² for the Thomas–Fermi profile.</p>' +
      '</div>';
    function field(k, label, min, max, step, val, hint) {
      return '<div class="calc-field"><label for="calc-' + k + '"><span>' + label + '</span><output id="calc-' + k + '-v"></output></label>' +
        '<input type="range" id="calc-' + k + '" min="' + min + '" max="' + max + '" step="' + step + '" value="' + val + '"><small>' + hint + '</small></div>';
    }
    ['N', 'fr', 'fz', 'a', 'tof'].forEach(function (k) {
      $('#calc-' + k).addEventListener('input', function (e) { st[k === 'N' ? 'logN' : k] = +e.target.value; render(); });
    });
    $('#calc-reset').addEventListener('click', function () {
      st = Object.assign({}, DEF);
      $('#calc-N').value = st.logN; $('#calc-fr').value = st.fr; $('#calc-fz').value = st.fz; $('#calc-a').value = st.a; $('#calc-tof').value = st.tof;
      render();
    });
    function row(q, sub, v, vsub) { return '<div class="calc-row"><span class="q">' + q + (sub ? '<small>' + sub + '</small>' : '') + '</span><span class="v">' + v + (vsub ? '<small>' + vsub + '</small>' : '') + '</span></div>'; }
    function grp(t) { return '<div class="calc-grp">' + t + '</div>'; }
    function render() {
      var N = Math.round(Math.pow(10, st.logN));
      $('#calc-N-v').textContent = sci(N, 2);
      $('#calc-fr-v').textContent = st.fr + ' Hz';
      $('#calc-fz-v').innerHTML = st.fz + ' Hz';
      $('#calc-a-v').textContent = st.a.toFixed(1) + ' a₀';
      $('#calc-tof-v').textContent = st.tof + ' ms';
      var C = BECCalc.C, r = BECCalc.compute({ N: N, fr: st.fr, fz: st.fz, aBohr: st.a, tof: st.tof / 1000 });
      var tp = 2 * Math.PI, um = 1e6, nK = 1e9;
      var gEarth = 9.80665, muB = 9.2740100783e-24;
      var levT = C.mRb87 * gEarth / (0.5 * muB);           // T/m, |F=1, mF=-1>: gF mF = +1/2
      var levGcm = levT * 1e4 / 100;                        // tesla -> gauss, per m -> per cm
      var sag = gEarth / Math.pow(tp * st.fr, 2);
      var eps = st.fz / st.fr, tau = tp * st.fr * st.tof / 1000;
      var cdR = Math.sqrt(1 + tau * tau), cdZ = 1 + eps * eps * (tau * Math.atan(tau) - Math.log(Math.sqrt(1 + tau * tau)));
      var nv = 2 * C.mRb87 * 0.7 * tp * st.fr / C.h;
      var w = [];
      if (r.muOverWr < 3 || r.muOverWz < 3) w.push('μ is only ' + sig(Math.min(r.muOverWr, r.muOverWz), 2) + ' trap quanta here. The Thomas–Fermi formulas assume μ ≫ ħω, so treat the condensate numbers as rough (' + sec('3.5') + ').');
      if (r.na3 > 1e-3) w.push('The gas parameter na³ = ' + sci(r.na3, 2) + ' is no longer small; the dilute-gas results lose accuracy (' + sec('3.7') + ').');
      $('#calc-warn').innerHTML = w.map(function (x) { return '<p class="calc-warn">' + x + '</p>'; }).join('');
      $('#calc-out').innerHTML =
        grp('Trap') +
        row('Mean trap frequency ω̄/2π', '(ω<sub>x</sub>ω<sub>y</sub>ω<sub>z</sub>)<sup>1/3</sup> · ' + sec('2.1'), sig(r.wbar / tp) + ' Hz') +
        row('Oscillator lengths', '√(ħ/mω) · ' + sec('2.4'), sig(r.ar * um) + ' µm radial', sig(r.az * um) + ' µm axial, ' + sig(r.aho * um) + ' µm mean') +
        grp('Transition') +
        row('Ideal T<sub>c</sub>', '0.94 ħω̄ N<sup>1/3</sup> / k<sub>B</sub> · ' + sec('2.2'), sig(r.Tc0 * nK) + ' nK', 'k<sub>B</sub>T<sub>c</sub>/ħω̄ = ' + sig(C.kB * r.Tc0 / (C.hbar * r.wbar))) +
        row('T<sub>c</sub> with corrections', 'finite size and interactions · ' + sec('2.6'), sig(r.Tc * nK) + ' nK', sig(r.dFinite * 100, 2) + '% and ' + sig(r.dInt * 100, 2) + '%') +
        row('Thermal de Broglie wavelength at T<sub>c</sub>', 'h/√(2πmk<sub>B</sub>T) · ' + sec('1.3'), sig(r.lambdaT * um) + ' µm') +
        row('Thermal widths at T<sub>c</sub>', '√(k<sub>B</sub>T/mω²) · ' + sec('2.4'), sig(r.thR * um) + ' µm radial', sig(r.thZ * um) + ' µm axial') +
        grp('Condensate (T ≪ T<sub>c</sub>)') +
        row('Interaction parameter', 'N a / a<sub>ho</sub> · ' + sec('3.1'), sig(r.Na_aho)) +
        row('Chemical potential μ', '(ħω̄/2)(15Na/a<sub>ho</sub>)<sup>2/5</sup> · ' + sec('3.5'), 'h × ' + sig(r.mu / C.h / 1000) + ' kHz', 'k<sub>B</sub> × ' + sig(r.mu / C.kB * nK) + ' nK; ' + sig(r.muOverWr) + ' ħω⊥, ' + sig(r.muOverWz) + ' ħω<sub>z</sub>') +
        row('Thomas–Fermi radii', '√(2μ/mω²) · ' + sec('3.5'), sig(r.Rr * um) + ' µm radial', sig(r.Rz * um) + ' µm axial') +
        row('Peak density n₀', 'μ/g · ' + sec('3.5'), sci(r.n0, 3) + ' m⁻³', sci(r.n0 * 1e-6, 3) + ' cm⁻³') +
        row('Gas parameter', 'n₀a³ · ' + sec('3.7'), sci(r.na3, 2), 'depletion ' + sig(r.depletion * 100, 2) + '%, LHY shift +' + sig(r.lhy * 100, 2) + '%') +
        row('Healing length ξ', 'ħ/√(2mgn₀) · ' + sec('3.6'), sig(r.xi * um) + ' µm', 'R⊥/ξ = ' + sig(r.Rr / r.xi)) +
        grp('Sound, modes and rotation') +
        row('Sound speed (bulk, at the centre)', '√(gn₀/m) · ' + sec('5.2'), sig(r.c * 1e3) + ' mm/s', 'along the cigar √(gn₀/2m): ' + sig(r.cAxial * 1e3) + ' mm/s') +
        row('Phonon–particle crossover', 'k = 1/ξ · ' + sec('5.2'), sig(r.kXi / um) + ' µm⁻¹') +
        row('Collective modes', '2ω⊥, √(5/2)ω<sub>z</sub>, √2ω⊥ · ' + sec('5.4'), sig(r.modes[0] / tp) + ', ' + sig(r.modes[1] / tp) + ', ' + sig(r.modes[2] / tp) + ' Hz') +
        row('Single-vortex critical rotation', 'Ω<sub>c</sub>/2π · ' + sec('6.3'), sig(r.OmegaC / tp) + ' Hz', sig(r.OmegaC / (tp * st.fr), 2) + ' ω⊥') +
        row('Quadrupole instability', 'ω⊥/√2 · ' + sec('6.4'), sig(r.quad / tp) + ' Hz') +
        row('Vortex density at Ω = 0.7 ω⊥', '2mΩ/h · ' + sec('6.6'), sig(nv / 1e12, 2) + ' µm⁻²', 'spacing n<sub>v</sub><sup>−1/2</sup> = ' + sig(1 / Math.sqrt(nv) * um, 2) + ' µm') +
        grp('Expansion after ' + st.tof + ' ms') +
        row('Scaling factors', 'exact scaling solution · ' + sec('2.5'), '×' + sig(r.lr) + ' radial', '×' + sig(r.lz) + ' axial') +
        row('Aspect ratio R⊥/R<sub>z</sub>', 'in trap → after flight', sig(r.aspect0, 2) + ' → ' + sig(r.aspectT)) +
        (eps < 1 ? row('Small-ε formula (as in the book)', 'Castin &amp; Dum, ε = ω<sub>z</sub>/ω⊥ = ' + sig(eps, 2), '×' + sig(cdR) + ' radial', '×' + sig(cdZ) + ' axial') : '') +
        grp('Lifetime and gravity (|F = 1, m<sub>F</sub> = −1⟩)') +
        row('Three-body lifetime', '1/(L₃⟨n²⟩) · ' + sec('3.9'), sig(r.tau3, 2) + ' s') +
        row('Levitation gradient', 'mg/(g<sub>F</sub>m<sub>F</sub>μ<sub>B</sub>) · ' + sec('8.3'), sig(levGcm) + ' G/cm', 'independent of N and the trap') +
        row('Gravitational sag (radial)', 'g/ω⊥² · ' + sec('8.3'), sig(sag * um) + ' µm');
    }
    render();
  })();

  /* ================= Start-up ================= */
  function init() {
    measure(); paintProgress(); updateResumeButton();
    var h = decodeURIComponent(location.hash.slice(1));
    if (h && d.getElementById(h)) { goTo(h); }
    else {
      var r = load('resume', null);
      if (r && d.getElementById(r.id) && window.scrollY < 50) {
        var lbl = labelFor(r.id);
        showToast('Continue where you left off: ' + lbl, 'Resume', resume, 12000);
      }
    }
    onScroll();
  }
  if (d.fonts && d.fonts.ready) d.fonts.ready.then(init); else window.addEventListener('load', init);
  window.addEventListener('load', function () { measure(); onScroll(); });
  window.addEventListener('pagehide', function () { var a = captureAnchor(); if (a) save('resume', a); save('progress', progress); });
  d.addEventListener('visibilitychange', function () { if (d.visibilityState === 'hidden') { var a = captureAnchor(); if (a) save('resume', a); save('progress', progress); } });

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () {}); });
  }
})();
