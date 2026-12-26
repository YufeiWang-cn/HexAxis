'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { analyze } = require('../src/resistance.js');

function close(actual, expected, tolerance = 1e-8) {
  assert.ok(Math.abs(actual - expected) < tolerance, actual + ' != ' + expected);
}

test('one cell has two boundary contacts and a finite conductance', () => {
  for (const side of [1, 2]) {
    const empty = analyze([0], 1, side);
    close(empty.conductance, 1);
    close(empty.priority[0], 1);
    close(analyze([side], 1, side).conductance, 8);
    close(analyze([3 - side], 1, side).conductance, 0);
  }
  assert.throws(() => analyze([0], 2, 1));
  assert.throws(() => analyze([0], 1, 3));
});

test('one-ended regions and floating empty islands carry no current', () => {
  const cells = new Uint8Array(25).fill(2);
  for (const i of [0, 4, 12, 21, 22]) cells[i] = 0;
  const { conductance, priority } = analyze(cells, 5, 1);
  assert.equal(conductance, 0);
  assert.ok(priority.every(p => p === 0));
});

test('parallel corridors add and the isolated cell has zero priority', () => {
  const cells = new Uint8Array(25).fill(2);
  cells[12] = 0;
  for (let i = 0; i < 25; i += 5) cells[i] = 0;
  close(analyze(cells, 5, 1).conductance, 1 / 5);
  for (let i = 4; i < 25; i += 5) cells[i] = 0;
  const { conductance, priority } = analyze(cells, 5, 1);
  close(conductance, 2 / 5);
  assert.equal(priority[12], 0);
  close(priority[10], 1);
  close(priority[14], 1);
});

test('one empty bottleneck between four friendly stones dominates a separate open lane', () => {
  const cells = new Uint8Array(25).fill(2);
  for (let i = 0; i < 25; i += 5) {
    cells[i] = i === 10 ? 0 : 1;
    cells[i + 4] = 0;
  }
  const { conductance, priority } = analyze(cells, 5, 1);
  close(conductance, 1 / (1 + 4 / 8) + 1 / 5);
  close(priority[10], 1);
  close(priority[14], (1.5 / 5) ** 2);
  assert.ok(priority.every((p, i) => cells[i] === 0 || p === 0));
});

test('rotation and transposition with exchanged colors preserve the field and the input', () => {
  const size = 7;
  const cells = new Uint8Array(size * size);
  for (const i of [1, 3, 5, 13, 14, 21, 24, 30, 43]) cells[i] = 1;
  for (const i of [2, 4, 8, 15, 20, 23, 36, 38, 41]) cells[i] = 2;
  const copy = cells.slice();
  const transpose = i => i % size * size + Math.floor(i / size);
  const reflected = cells.map((_, i) => cells[transpose(i)] ? 3 - cells[transpose(i)] : 0);
  for (const side of [1, 2]) {
    const field = analyze(cells, size, side);
    const rotated = analyze(cells.slice().reverse(), size, side);
    const exchanged = analyze(reflected, size, 3 - side);
    close(rotated.conductance, field.conductance);
    close(exchanged.conductance, field.conductance);
    assert.ok(field.conductance > 0 && field.conductance < 16);
    assert.equal(field.priority.length, cells.length);
    field.priority.forEach((value, i) => {
      assert.ok(value >= 0 && value <= 1);
      close(rotated.priority[cells.length - 1 - i], value, 1e-6);
      close(exchanged.priority[transpose(i)], value);
    });
  }
  assert.deepEqual(cells, copy);
});

test('standard board sizes remain finite and conductance grows with friendly coverage', () => {
  for (const size of [5, 7, 9, 11, 13]) {
    const cells = new Uint8Array(size * size);
    const empty = analyze(cells, size, 1);
    const own = analyze(cells.fill(1), size, 1);
    close(own.conductance, empty.conductance * 8);
    assert.ok(own.conductance < 16);
    assert.ok(own.priority.every(p => p === 0));
    assert.equal(Math.max(...empty.priority), 1);
  }
});
