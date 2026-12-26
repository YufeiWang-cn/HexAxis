// Only an explicit, still valid parent link joins two saved games. Matching
// opening moves alone cannot distinguish unrelated games or imported copies.
(() => {
  'use strict';

  function build(entries, currentId, match) {
    const { size, pieRule } = match.options;
    const records = new Map();
    if (currentId) {
      const family = match.noteScope || entries.find(item => item.id === currentId)?.rootId;
      for (const { id, rootId, parentId, branchAt, snapshot } of entries) {
        if (family && rootId && rootId !== family) continue;
        if (snapshot.size !== size || snapshot.pieRule !== pieRule) continue;
        records.set(id, { id, moves: snapshot.moves.slice(), parentId, branchAt, current: false });
      }
    }

    // The active tab may have continued after its saved revision was evicted.
    const current = records.get(currentId) || { id: currentId ?? null, parentId: null, branchAt: null };
    current.moves = match.moves.slice();
    current.current = true;
    records.set(current.id, current);
    for (const line of records.values()) {
      const parent = records.get(line.parentId), n = line.branchAt;
      if (!parent || parent === line || !Number.isInteger(n) || n < 0 ||
          n > line.moves.length || n > parent.moves.length ||
          !line.moves.slice(0, n).every((move, i) => move === parent.moves[i])) {
        line.parentId = line.branchAt = null;
      }
    }

    // Walk in both directions so a child also sees siblings and cousins.
    const lines = [current], seen = new Set([current.id]);
    for (const line of lines) {
      for (const other of records.values()) {
        if (seen.has(other.id)) continue;
        if (line.parentId === other.id || other.parentId === line.id) {
          lines.push(other);
          seen.add(other.id);
        }
      }
    }

    // Insert the current record first so shared steps never switch games.
    const root = { step: 0, move: null, children: [], id: current.id, current: true };
    for (const line of lines) {
      let node = root;
      for (const move of line.moves) {
        let next = node.children.find(child => child.move === move);
        if (!next) {
          next = { step: node.step + 1, move, children: [], id: line.id, current: line.current };
          node.children.push(next);
        }
        node = next;
      }
    }
    return { root, lines };
  }

  const api = Object.freeze({ build });
  if (typeof module === 'object' && module.exports) module.exports = api;
  else globalThis.HexLines = api;
})();
