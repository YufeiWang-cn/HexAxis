'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { proveFrontier } = require('../src/search.js');

// Find winning moves directly on the original hex lattice. Flood from both
// goals through stones and intersect the two sets of bordering empty cells.
function reference(cells, size, holes) {
  const edges = [null, [], []], adj = Array.from(cells, () => []);
  for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) {
    const i = size * r + c;
    if (!r || r === size - 1) edges[1].push([i, r ? 2 : 1]);
    if (!c || c === size - 1) edges[2].push([i, c ? 2 : 1]);
    for (const [dr, dc] of [[-1, 0], [-1, 1], [1, -1], [1, 0], [0, -1], [0, 1]]) {
      const row = r + dr, col = c + dc;
      if (row >= 0 && col >= 0 && row < size && col < size) adj[i].push(row * size + col);
    }
  }
  const touched = new Uint8Array(cells.length), queue = [];
  function wins(side) {
    touched.fill(0);
    queue.length = 0;
    const result = [];
    function add(i, mark) {
      if (touched[i] & mark) return;
      touched[i] |= mark;
      if (cells[i] === side) {
        if (touched[i] === 3) result.push(-1); // The two floods already share a stone.
        else queue.push(i);
      } else if (!cells[i] && touched[i] === 3) result.push(i);
    }
    for (const [i, mark] of edges[side]) add(i, mark);
    for (let h = 0; h < queue.length; h++) {
      const i = queue[h];
      for (const j of adj[i]) add(j, touched[i]);
    }
    return result;
  }

  // Ternary digits encode the original empty cells. No carrier pruning,
  // contracted graphs or proof tables from the engine are used here.
  const memo = new Map(), cost = new Float64Array(cells.length);
  holes.forEach((i, k) => { cost[i] = 3 ** k; });
  let nodes = 0;
  function after(i, side, key = 0) {
    cells[i] = side;
    const winner = visit(3 - side, key + side * cost[i]);
    cells[i] = 0;
    return winner;
  }
  function visit(side, key) {
    if (memo.has(key)) return memo.get(key);
    if (++nodes > 20000) throw Error('Reference node budget exceeded');
    if (wins(side).length) return side;
    const blocks = wins(3 - side);
    if (blocks.length > 1) return 3 - side;
    const choices = blocks.length ? blocks : holes;
    let winner = 3 - side;
    for (const i of choices) {
      if (cells[i]) continue;
      if (after(i, side, key) === side) { winner = side; break; }
    }
    memo.set(key, winner);
    return winner;
  }
  return { wins, after, visit, work: () => nodes };
}

function sample(size, empty, seed) {
  const cells = new Uint8Array(size * size), order = Array.from(cells.keys());
  for (let i = order.length - 1; i > 0; i--) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const j = Math.floor(seed * (i + 1) / 2 ** 32);
    [order[i], order[j]] = [order[j], order[i]];
  }
  const holes = order.slice(0, empty), stones = order.slice(empty);
  stones.forEach((i, k) => { cells[i] = 1 + k % 2; });
  const side = 1 + stones.length % 2, played = holes[0];
  const distance = i => Math.abs(i % size - (size - 1) / 2) + Math.abs(Math.floor(i / size) - (size - 1) / 2);
  holes.sort((a, b) => distance(a) - distance(b));
  return { cells, side, played, holes };
}

// These seeds fit the independent solver's node cap. Every listed position
// must solve on both sides of the comparison. No time-based skips.
const fixtures = [
  [5, 17, [1121, 1147, 1163]],
  [5, 18, [1123, 1134, 1153]],
  [5, 19, [1228, 1298]],
  [7, 17, [1130, 1135, 1137]],
  [7, 18, [1141, 1142]],
  [7, 19, [1131, 1138, 1139]]
];

test('independent lattice minimax verifies frontier outcomes and every emitted proof', t => {
  let roots = 0, responses = 0, refutations = 0, mistakes = 0, losses = 0, nodes = 0;
  for (const [size, empty, seeds] of fixtures) for (const seed of seeds) {
    const where = size + 'x' + size + ', empty=' + empty + ', seed=' + seed;
    const { cells, side, played, holes } = sample(size, empty, seed);
    const original = cells.slice();
    const ref = reference(cells, size, holes);
    // Monotonicity makes a terminal-free, alternating placement legal.
    for (const player of [1, 2]) assert.deepEqual(ref.wins(player), [], where);
    const expected = ref.visit(side, 0), proofs = new Map();
    const result = proveFrontier(cells, side, played, n => n < 64000, proof => {
      assert.ok(!proofs.has(proof.index), where);
      proofs.set(proof.index, proof);
    });
    assert.ok(result?.played, where);
    assert.deepEqual(cells, original, where);
    assert.equal(result.winner, expected, where);
    assert.deepEqual(result.pv, proofs.get(result.move)?.pv, where);
    assert.equal(proofs.get(result.move)?.proven, expected, where);
    assert.deepEqual(result.played, proofs.get(played), where);
    if (expected !== side) {
      assert.equal(proofs.size, empty, where);
      losses++;
    }
    for (const { index, proven, pv } of proofs.values()) {
      assert.equal(cells[index], 0, where);
      assert.equal(ref.after(index, side), proven, where);
      assert.equal(pv[0], index, where);
      // A reported line must first reach a physical win on its last move.
      let player = side;
      for (const [ply, move] of pv.entries()) {
        assert.equal(cells[move], 0, where);
        cells[move] = player;
        assert.equal(ref.wins(player).includes(-1), ply === pv.length - 1, where);
        player = 3 - player;
      }
      assert.equal(3 - player, proven, where);
      cells.set(original);
      responses++;
      if (proven !== side) refutations++;
      if (proven !== side && expected === side) mistakes++;
    }
    roots++;
    nodes += ref.work();
  }
  t.diagnostic(JSON.stringify({ roots, responses, refutations, mistakes, losses, nodes }));
  assert.ok(roots >= 16 && losses >= 8 && roots - losses >= 8);
  // Include refuted alternatives even from winning roots.
  assert.ok(responses >= 140 && refutations >= 120 && mistakes >= 2);
});
