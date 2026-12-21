// Build the reading app from src/book.docx.
//   node tools/build.mjs
// Requires pandoc on PATH. Output: site/index.html (+ site/assets/img/*).
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, readdirSync, rmSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as cheerio from 'cheerio';
import katex from 'katex';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'src', 'book.docx');
const SITE = join(ROOT, 'site');
const IMG = join(SITE, 'assets', 'img');

// ---------- 1. docx -> HTML via pandoc ----------
const work = mkdtempSync(join(tmpdir(), 'becbook-'));
const raw = execFileSync('pandoc', [SRC, '-t', 'html5', '--mathjax', '--wrap=none', `--extract-media=${work}`], { encoding: 'utf8', maxBuffer: 64 << 20 });
mkdirSync(IMG, { recursive: true });
for (const f of readdirSync(join(work, 'media'))) copyFileSync(join(work, 'media', f), join(IMG, f));
rmSync(work, { recursive: true, force: true });

const $ = cheerio.load(`<div id="root">${raw}</div>`, null, false);
const $root = $('#root');

// ---------- 2. Math: pre-render with KaTeX (throws on any error) ----------
let eqCount = 0;
$root.find('span.math').each((_, el) => {
  const $el = $(el);
  const display = $el.hasClass('display');
  let tex = $el.text().trim().replace(/^\\\[|\\\]$/g, '').replace(/^\\\(|\\\)$/g, '');
  tex = tex.replace(/\\text\{\\quad\\quad\}/g, '\\qquad ').replace(/\\text\{\\quad\}/g, '\\quad ')
    .replace(/\\text\{ \}/g, '\\, ').replace(/_\{\}\^\{\}/g, '');
  const opts = { displayMode: display, throwOnError: true, output: 'htmlAndMathml', strict: 'ignore' };
  const html = katex.renderToString(tex, opts);
  if (display) {
    eqCount++;
    const $p = $el.parent('p');
    // On narrow screens, equations made of several parts (separated by \qquad) stack vertically.
    const parts = splitTopLevel(tex);
    const narrow = parts.length > 1
      ? `<div class="eq-narrow" aria-hidden="true">${katex.renderToString('\\begin{gathered}' + parts.join(' \\\\[4pt] ') + '\\end{gathered}', { ...opts, output: 'html' })}</div>` : '';
    const block = `<div class="eq${narrow ? ' has-narrow' : ''}" tabindex="0"><div class="eq-wide">${html}</div>${narrow}</div>`;
    if ($p.length && $p.children().length === 1 && $p.text().trim() === $el.text().trim()) $p.replaceWith(block);
    else $el.replaceWith(block);
  } else $el.replaceWith(html);
});

// ---------- 3. Figures: image paragraph + caption paragraph -> <figure> ----------
let figNo = 0;
$root.find('p > img').each((_, el) => {
  const $img = $(el), $p = $img.parent(), $cap = $p.next('p');
  figNo++;
  const file = basename($img.attr('src'));
  const alt = $img.attr('alt') || '';
  const capText = $cap.length && $cap.text().trim() === alt.trim() ? $cap.text().trim() : alt;
  if ($cap.length && $cap.text().trim() === alt.trim()) $cap.remove();
  $p.replaceWith(`<figure class="fig" id="fig-${figNo}">
  <button class="fig-zoom" type="button" aria-label="Enlarge figure ${figNo}">
    <img src="assets/img/${file}" alt="${escAttr(alt)}" width="1344" height="684" loading="lazy" decoding="async">
    <span class="fig-hint" aria-hidden="true">Tap to enlarge</span>
  </button>
  <figcaption><strong>Figure ${figNo}.</strong> ${esc(capText)}</figcaption>
</figure>`);
});

// ---------- 4. Tables: wrap + data-labels for mobile card layout ----------
$root.find('table').each((_, el) => {
  const $t = $(el);
  $t.find('colgroup').remove();
  const heads = $t.find('thead th').map((_, th) => $(th).text().trim()).get();
  $t.find('tbody tr').each((_, tr) => {
    $(tr).children('td').each((i, td) => { if (heads[i]) $(td).attr('data-label', heads[i]); });
  });
  const cells = $t.find('tbody td').map((_, td) => $(td).text().trim().length).get();
  const avg = cells.reduce((a, b) => a + b, 0) / Math.max(1, cells.length);
  $t.addClass(heads.length >= 4 || (heads.length >= 3 && avg > 22) ? 'tbl cards' : 'tbl');
  $t.wrap('<div class="tbl-wrap" tabindex="0" role="region" aria-label="Table"></div>');
});

// ---------- 5. Split into chapters ----------
const title = $root.children('h1').first().text().trim();
const byline = $root.children('h1').first().next('p').text().trim();
const chapters = [];
let cur = null;
$root.children().each((_, el) => {
  const tag = el.tagName.toLowerCase();
  if (tag === 'h1') return;
  if (tag === 'h2') { cur = { heading: $(el).text().trim(), nodes: [] }; chapters.push(cur); return; }
  if (!cur) return; // byline paragraph
  cur.nodes.push(el);
});

function parseHeading(h) {
  let m;
  if ((m = h.match(/^Chapter (\d+)\.\s*(.*)$/))) return { id: `ch-${m[1]}`, num: +m[1], kicker: `Chapter ${m[1]}`, short: `Ch. ${m[1]}`, ...splitTitle(m[2]) };
  if ((m = h.match(/^Appendix ([A-Z])\.\s*(.*)$/))) return { id: `appendix-${m[1].toLowerCase()}`, kicker: `Appendix ${m[1]}`, short: `App. ${m[1]}`, ...splitTitle(m[2]) };
  if ((m = h.match(/^Epilogue\.\s*(.*)$/))) return { id: 'epilogue', kicker: 'Epilogue', short: 'Epilogue', ...splitTitle(m[1]) };
  return { id: h.toLowerCase().replace(/[^a-z0-9]+/g, '-'), kicker: '', short: h, title: h, subtitle: '' };
}
function splitTitle(t) {
  const i = t.indexOf(': ');
  return i > 0 ? { title: t.slice(0, i), subtitle: t.slice(i + 2) } : { title: t, subtitle: '' };
}

// ---------- 6. Text typography + cross-reference links ----------
const SKIP_TAGS = new Set(['a', 'script', 'style', 'code', 'pre', 'h2', 'h3', 'summary']);
function insideSkip(node) {
  for (let p = node.parent; p; p = p.parent) {
    if (p.type === 'tag' && (SKIP_TAGS.has(p.name) || (p.attribs?.class || '').match(/\bkatex\b/))) return true;
  }
  return false;
}
function insideSources(node) {
  for (let p = node.parent; p; p = p.parent) if (p.type === 'tag' && (p.attribs?.class || '').includes('sources')) return true;
  return false;
}
const knownSections = new Set();
function linkRefs(text, prevIsLink) {
  // Textbook chapter refs ("Pethick & Smith (2008), Chapter 5" / "Pethick & Smith, Chapter 5") are not ours.
  return text
    .replace(/(Chapters?) (\d(?:(?:, | and | to |–)\d)*)/g, (all, word, nums, off) => {
      const before = text.slice(Math.max(0, off - 24), off);
      if ((prevIsLink && off <= 2) || /(Smith|Stringari),\s*$/.test(before)) return all;
      return word + ' ' + nums.replace(/\d/g, d => (+d >= 1 && +d <= 8) ? `<a class="xref" href="#ch-${d}">${d}</a>` : d);
    })
    .replace(/(Sections?) (\d\.\d+(?:(?:, | and )\d\.\d+)*)/g, (all, word, nums) =>
      word + ' ' + nums.replace(/\d\.\d+/g, s => {
        const id = 's-' + s.replace('.', '-');
        return knownSections.has(id) ? `<a class="xref" href="#${id}">${s}</a>` : s;
      }));
}
function typeset(text) {
  return esc(text)
    .replace(/\^\(([^()]*)\)/g, '<sup>$1</sup>')
    .replace(/([^\s_(])_(condensate|ho|[A-Za-z0-9⊥])/g, '$1<sub>$2</sub>');
}
function processText($scope) {
  const nodes = [];
  (function walk(n) { for (const c of n.children || []) { if (c.type === 'text') nodes.push(c); else if (c.type === 'tag') walk(c); } })($scope.get(0));
  for (const n of nodes) {
    if (insideSkip(n) || !n.data.trim()) continue;
    const prev = n.prev;
    let html = typeset(n.data);
    if (!insideSources(n)) html = linkRefs(html, prev && prev.type === 'tag' && prev.name === 'a');
    if (html !== esc(n.data)) $(n).replaceWith(html);
  }
}

// ---------- 7. Assemble chapter HTML ----------
const WPM = 200;
const out = [];
const toc = [];
chapters.forEach((ch) => { // first pass: collect section ids so cross-refs only link to real targets
  for (const el of ch.nodes) if (el.tagName === 'h3') { const m = $(el).text().trim().match(/^(\d+)\.(\d+)\s/); if (m) knownSections.add(`s-${m[1]}-${m[2]}`); }
});
chapters.forEach((ch, idx) => {
  const meta = parseHeading(ch.heading);
  ch.meta = meta;
  const $body = $('<div class="ch-body"></div>');
  const sections = [];
  let $sources = null;
  for (const el of ch.nodes) {
    const $el = $(el);
    if (el.tagName === 'h3') {
      const t = $el.text().trim();
      let m;
      if (/^Sources for /.test(t)) {
        const sid = `src-${meta.id}`;
        $sources = $(`<details class="sources" id="${sid}"><summary><span>${esc(t)}</span></summary><div class="sources-body"></div></details>`);
        $body.append($sources);
        sections.push({ id: sid, label: 'Sources', num: '' });
        continue;
      }
      $sources = null;
      let id, num = '', label = t;
      if ((m = t.match(/^(\d+)\.(\d+)\s+(.*)$/))) { id = `s-${m[1]}-${m[2]}`; num = `${m[1]}.${m[2]}`; label = m[3]; }
      else id = `${meta.id}-${t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;
      sections.push({ id, label, num });
      $body.append(`<h3 id="${id}">${num ? `<span class="sec-num">${num}</span> ` : ''}${esc(label)}<a class="anchor" href="#${id}" aria-label="Link to this section">#</a></h3>`);
      continue;
    }
    ($sources ? $sources.find('.sources-body') : $body).append($el);
  }
  if (meta.id === 'appendix-a') $body.find('p').first().after('<div id="calc-mount"></div>');
  // Section/Chapter columns in tables become links
  $body.find('td[data-label="Section"]').each((_, td) => {
    const t = $(td).text().trim(), id = 's-' + t.replace('.', '-');
    if (/^\d\.\d+$/.test(t) && knownSections.has(id)) $(td).html(`<a class="xref" href="#${id}">${t}</a>`);
  });
  $body.find('td[data-label="Chapter"]').each((_, td) => {
    const t = $(td).text().trim();
    if (/^[\d–-]+$/.test(t)) $(td).html(t.replace(/\d/g, d => `<a class="xref" href="#ch-${d}">${d}</a>`));
  });
  processText($body);
  // card-layout tables: keep each cell's inline content in one grid item
  $body.find('table.cards td').each((_, td) => { $(td).html(`<span class="cell">${$(td).html()}</span>`); });
  // external links open in a new tab
  $body.find('a[href^="http"]').attr('target', '_blank').attr('rel', 'noopener');
  const words = $body.text().split(/\s+/).filter(Boolean).length;
  const minutes = Math.max(1, Math.round(words / WPM));
  meta.minutes = minutes;
  meta.sections = sections;
  toc.push(meta);
  const prev = chapters[idx - 1], next = chapters[idx + 1];
  out.push(`<article class="chapter" id="${meta.id}" data-title="${escAttr(meta.kicker ? meta.short + ' · ' + meta.title : meta.title)}" aria-labelledby="${meta.id}-h">
  <header class="ch-head">
    ${meta.kicker ? `<p class="ch-kicker">${esc(meta.kicker)}</p>` : ''}
    <h2 id="${meta.id}-h">${esc(meta.title)}</h2>
    ${meta.subtitle ? `<p class="ch-sub">${esc(meta.subtitle)}</p>` : ''}
    <p class="ch-meta"><span>${minutes} min read</span>${sections.filter(s => s.num).length ? `<span>${sections.filter(s => s.num).length} sections</span>` : ''}</p>
  </header>
  ${$.html($body)}
  <section class="ch-end" aria-label="End of ${escAttr(meta.kicker || meta.title)}">
    <p class="ch-end-mark">End of ${esc(meta.kicker || meta.title)}</p>
    <div class="ch-notes" data-ch="${meta.id}">
      <label class="ch-notes-label" for="note-${meta.id}">My notes on ${esc(meta.kicker || meta.title)}</label>
      <textarea class="ch-notes-text" id="note-${meta.id}" data-ch="${meta.id}" rows="4" placeholder="Write your own notes here. They are saved on this device as you type."></textarea>
      <p class="ch-notes-status" aria-live="polite"></p>
    </div>
    <nav class="ch-nav" aria-label="Chapter navigation">
      ${next ? `<a class="ch-nav-next" href="#__NEXT_${idx}__"><small>Next</small><span>__NEXTT_${idx}__</span></a>` : `<a class="ch-nav-next" href="#contents"><small>You have reached the end</small><span>Back to the contents</span></a>`}
      ${prev ? `<a class="ch-nav-prev" href="#__PREV_${idx}__"><small>Previous</small><span>__PREVT_${idx}__</span></a>` : `<a class="ch-nav-prev" href="#contents"><small>Previous</small><span>Contents</span></a>`}
      <a class="ch-nav-toc" href="#contents"><small>All chapters</small><span>Contents</span></a>
    </nav>
  </section>
</article>`);
});
let chaptersHtml = out.join('\n');
toc.forEach((m, i) => {
  const p = toc[i - 1], n = toc[i + 1];
  if (p) chaptersHtml = chaptersHtml.replace(`#__PREV_${i}__`, `#${p.id}`).replace(`__PREVT_${i}__`, esc((p.kicker ? p.kicker + ': ' : '') + p.title));
  if (n) chaptersHtml = chaptersHtml.replace(`#__NEXT_${i}__`, `#${n.id}`).replace(`__NEXTT_${i}__`, esc((n.kicker ? n.kicker + ': ' : '') + n.title));
});

// ---------- 8. TOC / cover cards ----------
const tocHtml = toc.map(m => `<li class="toc-ch" data-ch="${m.id}">
  <div class="toc-row">
    <a class="toc-link" href="#${m.id}">${m.kicker ? `<span class="toc-kicker">${esc(m.kicker)}</span>` : ''}<span class="toc-title">${esc(m.title)}</span><span class="toc-bar" aria-hidden="true"><i></i></span></a>
    ${m.sections.length ? `<button class="toc-toggle" type="button" aria-expanded="false" aria-controls="toc-sub-${m.id}" aria-label="Show sections of ${escAttr(m.kicker || m.title)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 10l4 4 4-4"/></svg></button>` : ''}
  </div>
  ${m.sections.length ? `<ol class="toc-sub" id="toc-sub-${m.id}" hidden>${m.sections.map(s => `<li><a href="#${s.id}" data-sec="${s.id}">${s.num ? `<span class="sec-num">${s.num}</span> ` : ''}${esc(s.label)}</a></li>`).join('')}</ol>` : ''}
</li>`).join('\n');

const cardsHtml = toc.map(m => `<li class="cc">
  <a class="card" href="#${m.id}" data-ch="${m.id}">
    <span class="card-kicker">${esc(m.kicker || 'Before you start')}</span>
    <span class="card-title">${esc(m.title)}</span>
    ${m.subtitle ? `<span class="card-sub">${esc(m.subtitle)}</span>` : ''}
    <span class="card-foot"><span>${m.minutes} min</span><span class="card-bar" aria-hidden="true"><i></i></span><span class="card-done" aria-hidden="true">✓ Read</span></span>
  </a>
  ${m.sections.filter(x => x.num || x.label !== 'Sources').length ? `<details class="cc-secs"><summary>Sections</summary><ol>${m.sections.filter(x => x.label !== 'Sources').map(x => `<li><a href="#${x.id}">${x.num ? `<span class="sec-num">${x.num}</span> ` : ''}${esc(x.label)}</a></li>`).join('')}</ol></details>` : ''}
</li>`).join('\n');

const totalMin = toc.reduce((a, m) => a + m.minutes, 0);
const [mainTitle, subTitle] = (() => { const i = title.indexOf(': '); return i > 0 ? [title.slice(0, i), title.slice(i + 2)] : [title, '']; })();
const author = (byline.match(/@(\S+)/) || [])[1] || '';
const date = byline.split('·')[0].trim();

// ---------- 9. Write page ----------
const tpl = readFileSync(join(ROOT, 'tools', 'template.html'), 'utf8');
const katexCss = readFileSync(join(ROOT, 'node_modules', 'katex', 'dist', 'katex.min.css'), 'utf8');
mkdirSync(join(SITE, 'assets', 'katex', 'fonts'), { recursive: true });
writeFileSync(join(SITE, 'assets', 'katex', 'katex.min.css'), katexCss);
for (const f of readdirSync(join(ROOT, 'node_modules', 'katex', 'dist', 'fonts'))) if (f.endsWith('.woff2')) copyFileSync(join(ROOT, 'node_modules', 'katex', 'dist', 'fonts', f), join(SITE, 'assets', 'katex', 'fonts', f));
mkdirSync(join(SITE, 'assets', 'fonts'), { recursive: true });
const FONTDIR = join(ROOT, 'node_modules', '@fontsource-variable', 'source-serif-4', 'files');
for (const sub of ['latin', 'latin-ext', 'greek']) for (const st of ['normal', 'italic']) copyFileSync(join(FONTDIR, `source-serif-4-${sub}-wght-${st}.woff2`), join(SITE, 'assets', 'fonts', `source-serif-4-${sub}-wght-${st}.woff2`));
// keep only woff2 references so the browser never requests missing files
writeFileSync(join(SITE, 'assets', 'katex', 'katex.min.css'), katexCss.replace(/,url\(fonts\/[^)]+\.woff\) format\("woff"\)|,url\(fonts\/[^)]+\.ttf\) format\("truetype"\)/g, ''));

const html = tpl
  .replaceAll('{{TITLE}}', esc(title))
  .replaceAll('{{MAIN_TITLE}}', esc(mainTitle))
  .replaceAll('{{SUB_TITLE}}', esc(subTitle))
  .replaceAll('{{AUTHOR}}', esc(author))
  .replaceAll('{{DATE}}', esc(date))
  .replaceAll('{{TOTAL_MIN}}', String(totalMin))
  .replaceAll('{{N_CH}}', String(toc.filter(m => m.num).length))
  .replace('{{TOC}}', tocHtml)
  .replace('{{CARDS}}', cardsHtml)
  .replaceAll('{{FIRST}}', toc[0].id)
  .replace('{{CHAPTERS}}', chaptersHtml)
  .replaceAll('{{BUILD}}', Date.now().toString(36));
writeFileSync(join(SITE, 'index.html'), html);
console.log(`Built: ${toc.length} parts, ${knownSections.size} numbered sections, ${eqCount} display equations, ${figNo} figures, ~${totalMin} min.`);

function splitTopLevel(tex) {
  // split on \qquad at brace depth 0, dropping a trailing comma before it
  const out = []; let depth = 0, last = 0;
  for (let i = 0; i < tex.length; i++) {
    const c = tex[i];
    if (c === '\\' && tex.startsWith('\\qquad', i) && depth === 0) {
      out.push(tex.slice(last, i).replace(/,\s*$/, '').trim()); i += 6; last = i + 1; continue;
    }
    if (c === '\\') { i++; continue; }
    if (c === '{') depth++; else if (c === '}') depth--;
  }
  out.push(tex.slice(last).trim());
  return out.filter(Boolean);
}
function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function escAttr(s) { return esc(s).replace(/"/g, '&quot;'); }

// ---------- 10. PWA: manifest, icon, service worker ----------
mkdirSync(join(SITE, 'assets', 'icons'), { recursive: true });
writeFileSync(join(SITE, 'assets', 'icons', 'icon.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
<rect width="512" height="512" rx="112" fill="#1f62c9"/>
<path d="M60 392 C 170 392, 200 290, 256 290 C 312 290, 342 392, 452 392 Z" fill="#fff" fill-opacity=".28"/>
<path d="M60 392 C 170 392, 205 330, 232 318 C 244 312, 246 120, 256 116 C 266 120, 268 312, 280 318 C 307 330, 342 392, 452 392" fill="none" stroke="#fff" stroke-width="22" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`);
writeFileSync(join(SITE, 'manifest.webmanifest'), JSON.stringify({
  name: title, short_name: 'BEC ⁸⁷Rb', start_url: './', scope: './', display: 'standalone',
  background_color: '#fbfaf7', theme_color: '#1f62c9', description: 'A narrative guide to Bose–Einstein condensation, anchored to rubidium-87.',
  icons: [
    { src: 'assets/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
    { src: 'assets/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    { src: 'assets/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    { src: 'assets/icons/icon.svg', sizes: 'any', type: 'image/svg+xml' }
  ]
}, null, 2));
function listFiles(dir, base = '') {
  return readdirSync(join(dir, base), { withFileTypes: true }).flatMap(e => e.isDirectory() ? listFiles(dir, join(base, e.name)) : [join(base, e.name)]);
}
const BUILD = html.match(/v=([a-z0-9]+)/)[1];
const precache = ['./', ...listFiles(SITE).filter(f => !/^(sw\.js|\.nojekyll|404\.html)$/.test(f)).map(f => f.split('\\').join('/'))
  .map(f => (f === 'assets/app.css' || f === 'assets/app.js' || f === 'assets/calc.js' || f === 'assets/calc-ui.js') ? `${f}?v=${BUILD}` : f)];
writeFileSync(join(SITE, 'sw.js'), `// Offline support: pre-cache the whole book, serve cache-first, refresh in the background.
const CACHE = 'becbook-${BUILD}';
const FILES = ${JSON.stringify(precache, null, 1)};
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  if (req.mode === 'navigate') {
    // network first for the page so updates arrive; fall back to the cached copy offline
    e.respondWith(fetch(req).then(r => { const cp = r.clone(); caches.open(CACHE).then(c => c.put('./', cp)); return r; }).catch(() => caches.match('./')));
    return;
  }
  e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(r => { if (r.ok) { const cp = r.clone(); caches.open(CACHE).then(c => c.put(req, cp)); } return r; })));
});
`);
writeFileSync(join(SITE, '.nojekyll'), '');
console.log(`PWA: ${precache.length} files pre-cached (cache ${BUILD}).`);
