/* Reference-condensate calculator.
 * All internal quantities are SI (kg, m, s, J). Formulas follow Appendix A of the book.
 * Works both in the browser (window.BECCalc) and in Node (module.exports) for testing. */
(function (root) {
  'use strict';
  var C = {
    h: 6.62607015e-34,
    hbar: 6.62607015e-34 / (2 * Math.PI),
    kB: 1.380649e-23,
    a0: 5.29177210903e-11,
    u: 1.66053906660e-27,
    mRb87: 86.909180527 * 1.66053906660e-27, // Steck, Rubidium 87 D Line Data
    zeta3: 1.2020569031595942
  };

  /* Thomas–Fermi scaling solution for free expansion of a cylindrically symmetric
   * condensate (Castin & Dum 1996; Kagan, Surkov & Shlyapnikov 1996):
   *   λ⊥'' = ω⊥² / (λ⊥³ λz),   λz'' = ωz² / (λ⊥² λz²),   λ(0) = 1, λ'(0) = 0.
   * Integrated with classical RK4. */
  function expand(wr, wz, t) {
    if (t <= 0) return { lr: 1, lz: 1 };
    var steps = 4000, dt = t / steps;
    var y = [1, 0, 1, 0]; // lr, lr', lz, lz'
    function f(s) {
      var lr = s[0], lz = s[2];
      return [s[1], wr * wr / (lr * lr * lr * lz), s[3], wz * wz / (lr * lr * lz * lz)];
    }
    for (var i = 0; i < steps; i++) {
      var k1 = f(y);
      var k2 = f(y.map(function (v, j) { return v + 0.5 * dt * k1[j]; }));
      var k3 = f(y.map(function (v, j) { return v + 0.5 * dt * k2[j]; }));
      var k4 = f(y.map(function (v, j) { return v + dt * k3[j]; }));
      y = y.map(function (v, j) { return v + dt / 6 * (k1[j] + 2 * k2[j] + 2 * k3[j] + k4[j]); });
    }
    return { lr: y[0], lz: y[2] };
  }

  /* p: { N, fr [Hz], fz [Hz], aBohr, tof [s] } */
  function compute(p) {
    var m = C.mRb87, hbar = C.hbar, h = C.h, kB = C.kB;
    var N = p.N, a = p.aBohr * C.a0;
    var wr = 2 * Math.PI * p.fr, wz = 2 * Math.PI * p.fz;
    var wbar = Math.cbrt(wr * wr * wz);
    var wm = (2 * wr + wz) / 3;
    var g = 4 * Math.PI * hbar * hbar * a / m;
    var aho = Math.sqrt(hbar / (m * wbar));
    var ar = Math.sqrt(hbar / (m * wr)), az = Math.sqrt(hbar / (m * wz));
    var Tc0 = hbar * wbar * Math.cbrt(N / C.zeta3) / kB;
    var dFinite = -0.73 * (wm / wbar) * Math.pow(N, -1 / 3);
    var dInt = -1.33 * (a / aho) * Math.pow(N, 1 / 6);
    var Tc = Tc0 * (1 + dFinite + dInt);
    var lambdaT = h / Math.sqrt(2 * Math.PI * m * kB * Tc0);
    var thR = Math.sqrt(kB * Tc0 / (m * wr * wr)), thZ = Math.sqrt(kB * Tc0 / (m * wz * wz));
    var mu = 0.5 * hbar * wbar * Math.pow(15 * N * a / aho, 2 / 5);
    var Rr = Math.sqrt(2 * mu / (m * wr * wr)), Rz = Math.sqrt(2 * mu / (m * wz * wz));
    var n0 = mu / g;
    var na3 = n0 * a * a * a;
    var depletion = 8 / (3 * Math.sqrt(Math.PI)) * Math.sqrt(na3);
    var lhy = 32 / (3 * Math.sqrt(Math.PI)) * Math.sqrt(na3);
    var xi = hbar / Math.sqrt(2 * m * g * n0);
    var c = Math.sqrt(g * n0 / m);
    var cAxial = Math.sqrt(g * n0 / (2 * m));
    var OmegaC = 5 * hbar / (2 * m * Rr * Rr) * Math.log(0.671 * Rr / xi);
    var L3 = 5.8e-30 * 1e-12; // cm^6/s -> m^6/s, |1,-1> (Burt et al. 1997)
    var tau3 = 1 / (L3 * (8 / 21) * n0 * n0);
    var ex = expand(wr, wz, p.tof);
    return {
      wbar: wbar, aho: aho, ar: ar, az: az, g: g,
      Tc0: Tc0, dFinite: dFinite, dInt: dInt, Tc: Tc, lambdaT: lambdaT, thR: thR, thZ: thZ,
      Na_aho: N * a / aho, mu: mu, muOverWr: mu / (hbar * wr), muOverWz: mu / (hbar * wz),
      Rr: Rr, Rz: Rz, n0: n0, spacing: Math.cbrt(1 / n0), na3: na3, depletion: depletion, lhy: lhy,
      xi: xi, c: c, cAxial: cAxial, kXi: 1 / xi,
      modes: [2 * wr, Math.sqrt(2.5) * wz, Math.SQRT2 * wr],
      OmegaC: OmegaC, quad: wr / Math.SQRT2, tau3: tau3,
      lr: ex.lr, lz: ex.lz, aspect0: Rr / Rz, aspectT: (Rr * ex.lr) / (Rz * ex.lz),
      thomasFermiOK: mu / (hbar * wr) > 1
    };
  }

  var api = { C: C, compute: compute, expand: expand };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BECCalc = api;
})(this);
