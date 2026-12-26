// Effective conductance is a positional heuristic. Terminal wins still use HexRules.
((root, factory) => {
  if (typeof module === 'object') module.exports = factory(require('./rules.js'));
  else root.HexResistance = factory(root.HexRules);
  root.HexOffline?.register('resistance', factory);
})(globalThis, rules => {
  'use strict';

  function analyze(cells, size, side) {
    if (!Number.isInteger(size) || size < 1 || cells.length !== size * size ||
        (side !== 1 && side !== 2)) throw new RangeError('Invalid board or side');
    const graph = rules.neighbors(size);
    const n = cells.length;
    const priority = new Float64Array(n);
    // Transpose blue so the terminals always span the top and bottom rows.
    const index = i => side === 1 ? i : (i % size) * size + Math.floor(i / size);
    const resistance = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const cell = cells[index(i)];
      resistance[i] = cell === 0 ? 1 : cell === side ? 1 / 8 : 0;
    }

    // Keep only components touching both terminals. A floating island has no
    // unique potential, and one-ended components carry no through current.
    const nodes = new Int32Array(n);
    const seen = new Uint8Array(n);
    let count = 0;
    for (let start = 0; start < size; start++) {
      if (!resistance[start] || seen[start]) continue;
      const begin = count;
      nodes[count++] = start;
      seen[start] = 1;
      let spans = false;
      for (let k = begin; k < count; k++) {
        const i = nodes[k];
        if (i >= n - size) spans = true;
        for (const j of graph[i]) {
          if (!resistance[j] || seen[j]) continue;
          nodes[count++] = j;
          seen[j] = 1;
        }
      }
      if (!spans) count = begin;
    }
    if (!count) return { conductance: 0, priority };

    // Each edge connects two half-cell resistors in series. Boundary contacts
    // use only the cell's half. Terminals are held at +1/2 and -1/2 volts.
    const from = new Int32Array(3 * count);
    const to = new Int32Array(3 * count);
    const weight = new Float64Array(3 * count);
    const diag = new Float64Array(n);
    const voltage = new Float64Array(n);
    const residual = new Float64Array(n);
    let edges = 0;
    for (let k = 0; k < count; k++) {
      const i = nodes[k];
      voltage[i] = 0.5 - (Math.floor(i / size) + 0.5) / size;
      const contact = 2 / resistance[i];
      if (i < size) {
        diag[i] += contact;
        residual[i] += contact / 2;
      }
      if (i >= n - size) {
        diag[i] += contact;
        residual[i] -= contact / 2;
      }
      for (const j of graph[i]) {
        if (j <= i || !resistance[j]) continue;
        const g = 2 / (resistance[i] + resistance[j]);
        diag[i] += g;
        diag[j] += g;
        from[edges] = i;
        to[edges] = j;
        weight[edges++] = g;
      }
    }

    // Conjugate gradients with a diagonal preconditioner on the sparse network.
    const direction = new Float64Array(n);
    const product = new Float64Array(n);
    function multiply(vector) {
      for (let k = 0; k < count; k++) {
        const i = nodes[k];
        product[i] = diag[i] * vector[i];
      }
      for (let e = 0; e < edges; e++) {
        const i = from[e], j = to[e], g = weight[e];
        product[i] -= g * vector[j];
        product[j] -= g * vector[i];
      }
    }

    multiply(voltage);
    let error = 0;
    for (let k = 0; k < count; k++) {
      const i = nodes[k];
      residual[i] -= product[i];
      direction[i] = residual[i] / diag[i];
      error += residual[i] * direction[i];
    }
    for (let step = 0; step < count && error > 1e-14; step++) {
      multiply(direction);
      let denominator = 0;
      for (let k = 0; k < count; k++) {
        const i = nodes[k];
        denominator += direction[i] * product[i];
      }
      if (!(denominator > 0)) break;
      const alpha = error / denominator;
      let next = 0;
      for (let k = 0; k < count; k++) {
        const i = nodes[k];
        voltage[i] += alpha * direction[i];
        residual[i] -= alpha * product[i];
        next += residual[i] * residual[i] / diag[i];
      }
      const beta = next / error;
      for (let k = 0; k < count; k++) {
        const i = nodes[k];
        direction[i] = residual[i] / diag[i] + beta * direction[i];
      }
      error = next;
    }

    // At a unit voltage drop, total power equals conductance. Squared edge
    // currents measure how much reducing a cell's resistance would help.
    let conductance = 0, peak = 0;
    const current2 = new Float64Array(n);
    for (let e = 0; e < edges; e++) {
      const i = from[e], j = to[e];
      const drop = voltage[i] - voltage[j];
      const current = weight[e] * drop;
      conductance += current * drop;
      current2[i] += current * current;
      current2[j] += current * current;
    }
    for (let k = 0; k < count; k++) {
      const i = nodes[k];
      const g = 2 / resistance[i];
      const top = i < size ? 0.5 - voltage[i] : 0;
      const bottom = i >= n - size ? voltage[i] + 0.5 : 0;
      const power = g * (top * top + bottom * bottom);
      conductance += power;
      if (resistance[i] !== 1) continue;
      const score = current2[i] + g * power;
      if (score > 1e-13) {
        priority[index(i)] = score;
        peak = Math.max(peak, score);
      }
    }
    if (peak) for (let i = 0; i < n; i++) priority[i] /= peak;
    return { conductance, priority };
  }
  return { analyze };
});
