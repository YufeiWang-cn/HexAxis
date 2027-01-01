// file: pages cannot reliably import neighbouring scripts in a Worker.
// Package only the six engine factories already loaded by this page.
// Positions and settings always travel separately via structured cloning.
(() => {
  'use strict';
  if (location.protocol !== 'file:') return;
  const modules = new Map();
  function register(key, factory) {
    if (!modules.has(key)) modules.set(key, Function.prototype.toString.call(factory));
  }
  function create(Worker) {
    const source = key => '(' + modules.get(key) + ')';
    if (modules.size !== 6) throw Error('Incomplete offline engine');
    const blob = new Blob([
      "'use strict';\n", source('rules'), '();\n',
      'const table = ', source('search'), '();\n',
      'const resistance = ', source('resistance'), '(HexRules);\n',
      'const virtual = ', source('virtual'), '(HexRules);\n',
      'const schedule = ', source('schedule'), '();\n',
      'const engine = ', source('ai'), '(HexRules, table, resistance, virtual, schedule);\n',
      'const search = engine.createSearch();\n',
      'self.onmessage = ({ data: { id, cells, size, side, options } }) => {',
      'self.postMessage({ id, result: search(cells, size, side, options) }); };'
    ], { type: 'text/javascript' });
    const url = URL.createObjectURL(blob);
    try { return new Worker(url); }
    finally { URL.revokeObjectURL(url); }
  }
  globalThis.HexOffline = Object.freeze({ register, create });
})();
