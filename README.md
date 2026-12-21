# Bose–Einstein condensation in dilute gases — a narrative guide anchored to ⁸⁷Rb

An interactive, book-style reading app built from the manuscript in `src/book.docx`.
It is designed for phones first: one vertically scrolling book, every chapter and section one tap away.

## Features

- **Book layout, one page per chapter** — the app opens on a title page (*Start reading*), then a contents page (*Next*), then the preface. Each chapter scrolls vertically and stops at its end, where *Next* opens the following chapter. The phone's Back button returns to the previous page and your place on it.
- **Clickable contents** — the contents page lists every chapter (tap to open, or expand *Sections*); ☰ opens a drawer with every chapter and numbered section. The current chapter and section are highlighted.
- **Highlighting** — select text, then pick one of four colours in the bar at the bottom of the screen. Tap a highlight to recolour or remove it.
- **Notes** — add a note to any highlight, and write free-form notes in the box at the end of each chapter. The notes button (top bar, with a count) lists all highlights and notes by chapter, filters them, jumps back to each one, and copies or downloads them as Markdown. Everything is saved in your browser on this device only.
- **Linked cross-references** — "Section 2.4", "Chapter 3" and the *Section* column of Appendix A are links. After following one, a *Back to where you were* button returns you.
- **Reading progress & resume** — a progress bar per chapter (in the contents and on the cover) and "Continue where you left off", stored only on your device.
- **Search** — full-text search across the book with highlighted snippets; tapping a result jumps to the exact phrase. Press `/` on a keyboard.
- **Reading settings (Aa)** — Auto / Light / Sepia / Dark themes, nine text sizes, serif or sans typeface, three line spacings. Your place is kept when the text reflows.
- **Equations** pre-rendered with KaTeX (no loading flicker). On narrow screens multi-part equations stack and wide ones shrink to fit.
- **Figures** open full-screen with zoom; **tables** turn into cards on phones.
- **Interactive calculator** in Appendix A — change N, the trap frequencies, the scattering length and the time of flight and see T<sub>c</sub>, μ, Thomas–Fermi radii, healing length, sound speed, collective modes, vortex thresholds, expansion, lifetime and more. Internally SI; field gradients reported in G/cm.
- **Works offline** and can be installed to the home screen (PWA).
- Accessible: keyboard navigation, focus management, skip link, reduced-motion support, sufficient contrast.

## Project layout

```
src/book.docx          the manuscript (single source of truth)
tools/build.mjs        docx → site/index.html (pandoc + KaTeX + cheerio)
tools/template.html    page shell
tools/icons.mjs        renders PNG app icons (Playwright)
site/                  the published static site (GitHub Pages serves this folder)
  assets/app.css       styles     assets/app.js   reader logic     assets/calc.js  calculator physics
```

## Rebuild after editing the manuscript

Requires Node 18+ and [pandoc](https://pandoc.org) 3.x.

```bash
npm install
npm run build
npm run serve   # http://localhost:8080
```

## Deployment

`.github/workflows/pages.yml` publishes `site/` to GitHub Pages on every push to `main`.
One-time setup: **Settings → Pages → Build and deployment → Source: GitHub Actions**.

## Notes on the calculator

The default inputs reproduce the book's reference condensate (Appendix A). One deliberate difference:
the time-of-flight expansion is integrated from the exact scaling equations
(Castin & Dum 1996; Kagan, Surkov & Shlyapnikov 1996), which give ×12.4 radially and ×1.61 axially after 20 ms.
The book quotes ×12.6 and ×1.65, which is the small-ω<sub>z</sub>/ω<sub>⊥</sub> analytic formula; the calculator shows both.
