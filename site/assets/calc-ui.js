/* Interactive calculator UI for Appendix A (uses BECCalc from calc.js). */
(function () {
  'use strict';
  var d = document;
  function $(s, c) { return (c || d).querySelector(s); }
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
})();
