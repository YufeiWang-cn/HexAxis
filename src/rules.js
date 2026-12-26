(function installRules() {
  'use strict';

  const graphs = new Map();
  const directions = [[-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0]];
  const recordSizes = [5, 7, 9, 11, 13];
  const format = 'hexaxis/1';

  function checkSize(size) {
    if (!Number.isSafeInteger(size) || size < 1) {
      throw new RangeError('Board size must be a positive integer.');
    }
  }

  function checkIndex(index, size) {
    if (!Number.isInteger(index) || index < 0 || index >= size * size) {
      throw new RangeError('Cell index is outside the board.');
    }
  }

  function neighbors(size) {
    checkSize(size);
    if (graphs.has(size)) return graphs.get(size);
    const graph = Array.from({ length: size * size }, (_, i) => {
      const row = Math.floor(i / size);
      const col = i % size;
      const adjacent = [];
      for (const [dr, dc] of directions) {
        const r = row + dr;
        const c = col + dc;
        if (r >= 0 && r < size && c >= 0 && c < size) {
          adjacent.push(r * size + c);
        }
      }
      return Object.freeze(adjacent);
    });
    graphs.set(size, Object.freeze(graph));
    return graph;
  }

  function other(side) {
    return 3 - side;
  }

  // Multi-source BFS gives a shortest winning chain, ordered from top or left.
  function winningPath(cells, size, side) {
    checkSize(size);
    if (side !== 1 && side !== 2) throw new RangeError('Invalid side.');
    if (cells.length !== size * size) throw new RangeError('Incorrect board length.');
    const graph = neighbors(size);
    const vertical = side === 1;
    const queue = [];
    const previous = new Int32Array(cells.length).fill(-2);
    for (let k = 0; k < size; k++) {
      const start = vertical ? k : k * size;
      if (cells[start] === side) {
        previous[start] = -1;
        queue.push(start);
      }
    }
    for (let head = 0; head < queue.length; head++) {
      const i = queue[head];
      if (vertical ? i >= cells.length - size : i % size === size - 1) {
        const path = [];
        for (let j = i; j !== -1; j = previous[j]) path.push(j);
        return path.reverse();
      }
      for (const next of graph[i]) {
        if (cells[next] === side && previous[next] === -2) {
          previous[next] = i;
          queue.push(next);
        }
      }
    }
    return [];
  }

  function coord(index, size) {
    checkSize(size);
    checkIndex(index, size);
    let letters = '';
    for (let col = index % size + 1; col; col = Math.floor((col - 1) / 26)) {
      letters = String.fromCharCode(65 + (col - 1) % 26) + letters;
    }
    return letters + (Math.floor(index / size) + 1);
  }

  function parseCoord(value, size) {
    checkSize(size);
    const match = typeof value === 'string' && /^([a-z]+)([1-9]\d*)$/i.exec(value.trim());
    if (!match) throw new TypeError('Expected a coordinate such as A1.');
    let col = 0;
    for (const char of match[1].toUpperCase()) {
      col = col * 26 + char.charCodeAt(0) - 64;
    }
    const row = Number(match[2]);
    if (col > size || row > size) throw new RangeError('Coordinate is outside the board.');
    return (row - 1) * size + col - 1;
  }

  function applyMove(state, size, pieRule, turn, move) {
    if (state.winner) throw new Error('The game is already over.');
    if (move === 'swap') {
      // Seats exchange colors. The first stone stays and blue is still to move.
      if (!state.canSwap) throw new Error('Swapping is unavailable on this turn.');
      state.swapped = true;
      state.canSwap = false;
      return;
    }
    const { cells, side } = state;
    checkIndex(move, size);
    if (cells[move]) throw new Error('Cell ' + coord(move, size) + ' is already occupied.');
    cells[move] = side;
    state.last = move;
    if (turn + 1 >= 2 * size - 1) {
      state.path = winningPath(cells, size, side);
      if (state.path.length) state.winner = side;
    }
    state.side = other(side);
    state.canSwap = pieRule && turn === 0 && !state.winner;
  }

  function replay(size, moves, pieRule = true) {
    checkSize(size);
    if (!Array.isArray(moves)) throw new TypeError('Expected an array of moves.');
    if (typeof pieRule !== 'boolean') throw new TypeError('Invalid pie rule setting.');
    const state = { cells: new Uint8Array(size * size), side: 1, winner: 0,
      path: [], swapped: false, canSwap: false, last: -1 };
    for (let turn = 0; turn < moves.length; turn++) applyMove(state, size, pieRule, turn, moves[turn]);
    return state;
  }

  function checkRecord(size, moves, pieRule) {
    if (!recordSizes.includes(size)) throw new RangeError('Unsupported record size.');
    if (typeof pieRule !== 'boolean') throw new TypeError('Invalid pie rule setting.');
    if (!Array.isArray(moves) || moves.length > size * size + Number(pieRule)) {
      throw new TypeError('Invalid move list.');
    }
  }

  // Keep snapshots only for an active match. Imports and exports still use
  // replay's single board, and callers never receive a cached array by reference.
  function replayCache(size, moves, pieRule = true) {
    checkRecord(size, moves, pieRule);
    const frames = [replay(size, [], pieRule)];
    function checkTurn(turn) {
      if (!Number.isInteger(turn) || turn < 0 || turn >= frames.length) throw new RangeError('Invalid turn');
    }
    function at(turn) {
      checkTurn(turn);
      const state = frames[turn];
      return { ...state, cells: state.cells.slice(), path: state.path.slice() };
    }
    function append(move) {
      const turn = frames.length - 1;
      const next = at(turn);
      applyMove(next, size, pieRule, turn, move);
      frames.push(next);
    }
    function truncate(turn) {
      checkTurn(turn);
      frames.length = turn + 1;
    }
    for (const move of moves) append(move);
    return { at, append, truncate };
  }

  function encodeRecord(size, moves, pieRule = true) {
    checkRecord(size, moves, pieRule);
    replay(size, moves, pieRule);
    const labels = moves.map(move => move === 'swap' ? move : coord(move, size));
    return JSON.stringify({ format, size, pieRule, moves: labels }, null, 2);
  }

  function decodeRecord(text) {
    if (typeof text !== 'string') throw new TypeError('Expected a JSON record.');
    const record = JSON.parse(text);
    if (!record || record.format !== format) throw new Error('Unsupported record format.');
    const { size, pieRule } = record;
    checkRecord(size, record.moves, pieRule);
    const moves = record.moves.map(move => move === 'swap' ? move : parseCoord(move, size));
    replay(size, moves, pieRule);
    return { size, moves, pieRule };
  }

  const api = Object.freeze({
    neighbors, winningPath, other, coord, parseCoord, replay, replayCache, encodeRecord, decodeRecord
  });
  globalThis.HexRules = api;
  globalThis.HexOffline?.register('rules', installRules);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
