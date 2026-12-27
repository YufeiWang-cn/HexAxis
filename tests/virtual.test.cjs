'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { winningPath } = require('../src/rules.js');
const { analyze, mustPlay, witness } = require('../src/virtual.js');

test('only the intersection of every carrier can defend all proved threats', () => {
  assert.equal(mustPlay([], 25), null);
  const threats = [{ carrier: [4, 6, 8] }, { carrier: [8, 9, 10] }];
  const mask = mustPlay(threats, 25);
  assert.deepEqual([...mask.keys()].filter(i => mask[i]), [8]);
  threats.push({ carrier: [6, 9] });
  assert.ok(!mustPlay(threats, 25).some(Boolean));
});

// A chain of independent pairs between real anchors, including the edges.
function chain(size, side) {
  const cells = new Uint8Array(size * size), pairs = [];
  const at = (r, c) => side === 1 ? r * size + c : c * size + r;
  for (let r = 0, c = size - 3; r < size; r += 2, c--) {
    pairs.push([at(r, c), at(r, c + 1)]);
    if (r + 1 < size) cells[at(r + 1, c)] = side;
  }
  return { cells, pairs };
}

function checkChoices(cells, pairs, size, side) {
  // Verify every possible choice of one stone from each pair with the
  // independent rules graph, without consulting the search engine.
  for (let mask = 0; mask < 2 ** pairs.length; mask++) {
    const copy = cells.slice();
    pairs.forEach((pair, i) => { copy[pair[(mask >> i) & 1]] = side; });
    assert.ok(winningPath(copy, size, side).length);
  }
}

test('joins long disjoint chains between the goals in either direction', () => {
  for (const size of [9, 13]) for (const side of [1, 2]) {
    const { cells, pairs } = chain(size, side);
    const original = cells.slice();
    const { priority, connection } = analyze(cells, size, side);
    assert.deepEqual(connection, pairs.flat().sort((a, b) => a - b));
    checkChoices(cells, pairs, size, side);
    assert.equal(priority.length, cells.length);
    priority.forEach((weight, i) => {
      assert.ok(weight >= 0 && weight <= 160);
      if (cells[i]) assert.equal(weight, 0);
    });
    assert.deepEqual(cells, original);
  }
});

test('one intrusion leaves a winning key, not an unconditional connection', () => {
  const { cells, pairs } = chain(9, 1);
  const [cut, key] = pairs.splice(1, 1)[0];
  cells[cut] = 2;
  const { priority, connection, threats } = analyze(cells, 9, 1);
  assert.equal(connection, null);
  const proof = threats.find(item => item.key === key);
  assert.ok(proof);
  assert.deepEqual(proof.carrier, [...pairs.flat(), key].sort((a, b) => a - b));
  assert.equal(priority[key], Math.max(...priority));
  assert.ok(priority[key] >= 120);
  assert.equal(priority[cut], 0);
  cells[key] = 1;
  checkChoices(cells, pairs, 9, 1);
});

test('a missing anchor must be played before both virtual arms are usable', () => {
  const { cells, pairs } = chain(9, 1);
  const key = 32;
  cells[key] = 0;
  const { connection, threats, priority } = analyze(cells, 9, 1);
  assert.equal(connection, null);
  const proof = threats.find(item => item.key === key);
  assert.ok(proof);
  assert.deepEqual(proof.carrier, [...pairs.flat(), key].sort((a, b) => a - b));
  assert.equal(priority[key], Math.max(...priority));
  cells[key] = 1;
  checkChoices(cells, pairs, 9, 1);
});

test('witness verifies disjoint responses and drops incomplete pairings on timeout', () => {
  const cells = Uint8Array.from('0200100001011021000002002000020000002010000200100', Number);
  for (const [side, key] of [[1, 25], [2, 19]]) {
    if (side === 2) cells[26] = 1;
    const original = cells.slice();
    const threat = analyze(cells, 7, side).threats.find(t => t.key === key);
    assert.ok(threat);
    const interrupted = witness(cells, 7, side, threat, () => false);
    assert.deepEqual(interrupted, { carrier: threat.carrier, pv: [key], pairs: [] });
    const proof = witness(cells, 7, side, threat, () => true);
    const used = [key, ...proof.pairs.flat()];
    assert.equal(used.length, new Set(used).size);
    assert.deepEqual(used.sort((a, b) => a - b), threat.carrier);
    const board = cells.slice();
    board[key] = side;
    checkChoices(board, proof.pairs, 7, side);
    assert.deepEqual(cells, original);
    proof.carrier.length = 0;
    assert.ok(threat.carrier.length);
  }
  const unrelated = witness(new Uint8Array(25), 5, 1, { key: 12, carrier: [1, 2, 12] }, () => true);
  assert.deepEqual(unrelated.pairs, []);
});

test('a shared bottleneck is never counted as two independent routes', () => {
  const cells = new Uint8Array(25);
  for (const i of [2, 7, 17, 22]) cells[i] = 1;
  for (const i of [10, 11, 13, 14]) cells[i] = 2;
  for (const side of [1, 2]) {
    const { connection, threats } = analyze(cells, 5, side);
    assert.equal(connection, null);
    assert.deepEqual(threats, [{ key: 12, carrier: [12] }]);
  }
  cells[12] = 1;
  assert.deepEqual(analyze(cells, 5, 1).connection, []);
  assert.equal(analyze(cells, 5, 2).connection, null);
  assert.deepEqual(analyze(cells, 5, 2).threats, []);
});
