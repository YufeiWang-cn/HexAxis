'use strict';
const assert = require('node:assert/strict');

// A separate bit board for each colour. The fringe of a side contains its
// edge and all neighbours of its edge-connected stones. The intersection
// of the two fringes gives exactly the cells that win in a single move.
function geometry(size) {
  const n = BigInt(size), d = n - 1n, full = (1n << (n * n)) - 1n;
  const top = (1n << n) - 1n, left = full / top;
  const edges = [null, [top, top << (n * d)], [left, left << d]];
  const bits = Array.from({ length: size * size }, (_, i) => 1n << BigInt(i));
  function fringe(stones, edge) {
    let area = edge, group = edge & stones;
    while (group) {
      const rightward = group & ~(left << d), leftward = group & ~left;
      area |= (group << n) | (group >> n) | (rightward << 1n) | (leftward >> 1n) |
        (rightward >> d) | (leftward << d);
      const more = area & stones;
      if (more === group) break;
      group = more;
    }
    return area;
  }
  function threats(stones, side, free) {
    return free & fringe(stones, edges[side][0]) & fringe(stones, edges[side][1]);
  }

  function sample(seed, empty) {
    const order = bits.map((_, i) => i);
    for (let i = order.length - 1; i > 0; i--) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const j = Math.floor(seed * (i + 1) / 2 ** 32);
      [order[i], order[j]] = [order[j], order[i]];
    }
    const cells = new Uint8Array(order.length), stones = [0n, 0n, 0n];
    const side = 1 + (order.length - empty) % 2;
    order.slice(0, -empty).forEach((i, k) => {
      cells[i] = 1 + k % 2;
      stones[cells[i]] |= bits[i];
    });
    const free = full ^ stones[1] ^ stones[2];
    for (const player of [1, 2]) {
      const [a, b] = edges[player];
      if ((fringe(stones[player], a) & stones[player] & b) || threats(stones[player], player, free)) return;
    }
    return { size, empty, side, cells, free, mine: stones[side], rival: stones[3 - side] };
  }
  return { threats, bits, sample };
}

const seven = geometry(7);
const multiple = mask => !!(mask & (mask - 1n));

// Evaluate every first move without using engine scores, search order,
// virtual connections or tables. The only tactical cuts are exact
// one-move wins, must-blocks and simultaneous one-move threats.
function solve({ side, free, mine, rival }, order = seven.bits) {
  const { bits } = seven;
  const caches = [null, new Map(), new Map()];
  function threats(stones, player, space) {
    const cache = caches[player];
    if (!cache.has(stones)) cache.set(stones, seven.threats(stones, player, free));
    return cache.get(stones) & space;
  }
  const memo = new Map();
  let visits = 0;
  function wins(us, them, player, space) {
    visits++;
    if (threats(us, player, space)) return true;
    const block = threats(them, 3 - player, space);
    if (multiple(block)) return false;
    const key = (us << 49n) | them;
    if (memo.has(key)) return memo.get(key);
    let first = block, quiet = 0n;
    if (!block) {
      for (let rest = space; rest; rest &= rest - 1n) {
        const bit = rest & -rest;
        const attack = threats(us | bit, player, space ^ bit);
        if (multiple(attack)) return true;
        if (attack) first |= bit;
        else quiet |= bit;
      }
    }
    const winsAfter = bit => !wins(them, us | bit, 3 - player, space ^ bit);
    const result = order.some(bit => (bit & first) && winsAfter(bit)) ||
      order.some(bit => (bit & quiet) && winsAfter(bit));
    memo.set(key, result);
    return result;
  }
  const winning = [];
  bits.forEach((bit, index) => {
    if ((free & bit) && !wins(rival, mine | bit, 3 - side, free ^ bit)) winning.push(index);
  });
  return { winning, visits };
}

const counterexample = (() => {
  // Synthetic 7x7 regression. The reference set was evaluated separately
  // with an independent minimax. A2, C4 and A5 win. C6 loses to C4.
  const cells = new Uint8Array(49);
  const position = 'D7.D6.E7.F5.E5.E3.G2.G1.D5.E6.B5.B4.A4.B2.F3.G5.A6.G3.A3.A1.F6.E1.D2.F7.B1.C2';
  position.split('.').forEach((c, i) => { cells[7 * (Number(c[1]) - 1) + c.charCodeAt(0) - 65] = 1 + i % 2; });
  return { size: 7, cells, empty: 23, side: 1, played: 37, wins: [7, 23, 28] };
})();

// Disjoint seeds per occupancy. These are tractable synthetic puzzles
// selected for full independent enumeration, not a random win-rate sample.
// Include losing roots and unique wins, with no one-move wins on either side.
const seeds = [
  [23, 23001, 23034, 23040, 23050, 23060, 23066, 23090, 23177, 26098, 26140, 26274, 26349],
  [24, 24004, 24006, 24033, 24062, 24108, 24119, 24138, 24174, 24382, 26277, 26453, 26380],
  [25, 25015, 25017, 25019, 25112, 25121, 25155, 25175, 25182, 25187, 25240, 25251, 25295],
  [26, 26037, 26233, 26296, 26331, 26338, 26350, 26364, 26408, 26437, 26459, 26478, 26601, 26638]
];

function labeled(empty, seed) {
  const board = seven.sample(seed, empty);
  const { winning: wins } = solve(board);
  const played = board.cells.findIndex((v, i) => !v && !wins.includes(i));
  assert.ok(played >= 0);
  return { ...board, seed, wins, played };
}

function* frontierPositions() {
  yield counterexample;
  for (const [empty, ...group] of seeds) for (const seed of group) yield labeled(empty, seed);
}

// Starting at 100000 + 10000 * empty, retain the first 125 eligible boards
// per group with at least one losing move and solve().visits <= 2048.
// Only reference solver cost determines tractability. Store the seeds to
// avoid re-solving all rejected boards in CI, never the expected labels.
const additional = [
  [23,
    330012, 330013, 330019, 330026, 330028, 330043, 330046, 330054, 330055, 330061, 330069, 330072, 330073,
    330082, 330088, 330089, 330091, 330097, 330101, 330103, 330106, 330110, 330116, 330117, 330119, 330132,
    330137, 330143, 330144, 330146, 330161, 330163, 330166, 330173, 330182, 330195, 330206, 330216, 330217,
    330220, 330227, 330234, 330238, 330246, 330255, 330276, 330283, 330289, 330290, 330293, 330297, 330298,
    330305, 330309, 330316, 330320, 330351, 330352, 330358, 330366, 330368, 330369, 330389, 330397, 330405,
    330407, 330408, 330411, 330424, 330427, 330432, 330437, 330439, 330445, 330447, 330451, 330462, 330473,
    330474, 330478, 330484, 330491, 330493, 330496, 330498, 330501, 330502, 330503, 330504, 330514, 330524,
    330526, 330533, 330534, 330535, 330540, 330544, 330549, 330553, 330569, 330574, 330606, 330607, 330621,
    330623, 330635, 330636, 330644, 330649, 330652, 330653, 330662, 330663, 330665, 330695, 330707, 330710,
    330713, 330719, 330722, 330738, 330748, 330755, 330756, 330757],
  [24,
    340003, 340004, 340007, 340010, 340014, 340015, 340018, 340031, 340032, 340038, 340039, 340040, 340042,
    340047, 340048, 340057, 340082, 340090, 340092, 340101, 340133, 340144, 340151, 340162, 340168, 340170,
    340172, 340175, 340180, 340185, 340189, 340193, 340196, 340202, 340203, 340221, 340232, 340237, 340238,
    340247, 340262, 340273, 340275, 340279, 340297, 340298, 340300, 340302, 340306, 340317, 340320, 340321,
    340324, 340330, 340339, 340349, 340353, 340360, 340371, 340373, 340382, 340390, 340392, 340395, 340403,
    340404, 340406, 340409, 340410, 340411, 340421, 340438, 340449, 340452, 340476, 340479, 340481, 340490,
    340494, 340504, 340505, 340507, 340514, 340520, 340524, 340539, 340543, 340556, 340562, 340566, 340572,
    340573, 340574, 340576, 340577, 340578, 340583, 340585, 340586, 340589, 340594, 340608, 340613, 340617,
    340627, 340630, 340635, 340638, 340644, 340659, 340691, 340700, 340702, 340720, 340741, 340743, 340744,
    340749, 340752, 340764, 340767, 340770, 340772, 340777, 340780],
  [25,
    350006, 350024, 350026, 350041, 350044, 350050, 350063, 350081, 350089, 350090, 350123, 350126, 350130,
    350135, 350140, 350162, 350167, 350180, 350191, 350217, 350238, 350253, 350287, 350308, 350309, 350321,
    350325, 350333, 350344, 350351, 350367, 350368, 350382, 350390, 350417, 350424, 350441, 350455, 350500,
    350504, 350511, 350521, 350524, 350535, 350553, 350566, 350577, 350587, 350591, 350599, 350624, 350636,
    350642, 350653, 350661, 350666, 350688, 350696, 350697, 350698, 350702, 350704, 350706, 350720, 350723,
    350728, 350730, 350742, 350748, 350751, 350771, 350782, 350790, 350792, 350796, 350799, 350828, 350838,
    350862, 350863, 350869, 350871, 350877, 350898, 350957, 350966, 351003, 351017, 351039, 351064, 351085,
    351086, 351097, 351104, 351106, 351122, 351130, 351132, 351134, 351149, 351158, 351163, 351197, 351210,
    351229, 351258, 351264, 351267, 351278, 351282, 351303, 351305, 351315, 351340, 351348, 351375, 351387,
    351388, 351411, 351412, 351417, 351418, 351420, 351421, 351425],
  [26,
    360020, 360025, 360035, 360037, 360073, 360077, 360110, 360118, 360131, 360137, 360157, 360177, 360190,
    360192, 360193, 360197, 360221, 360240, 360248, 360265, 360266, 360267, 360281, 360284, 360315, 360357,
    360372, 360373, 360387, 360409, 360412, 360414, 360423, 360431, 360442, 360446, 360461, 360464, 360470,
    360486, 360491, 360492, 360507, 360536, 360555, 360569, 360580, 360582, 360583, 360585, 360589, 360611,
    360624, 360626, 360631, 360649, 360651, 360655, 360656, 360659, 360679, 360682, 360687, 360692, 360701,
    360722, 360730, 360731, 360737, 360761, 360772, 360775, 360783, 360791, 360795, 360797, 360849, 360870,
    360879, 360881, 360889, 360896, 360902, 360906, 360909, 360910, 360920, 360925, 360935, 360957, 360968,
    360998, 361000, 361013, 361017, 361071, 361088, 361093, 361097, 361101, 361102, 361129, 361142, 361143,
    361186, 361215, 361225, 361244, 361272, 361280, 361282, 361283, 361290, 361296, 361304, 361312, 361331,
    361334, 361349, 361354, 361398, 361412, 361414, 361423, 361450]
];

function* extendedPositions() {
  for (const [empty, ...group] of additional) for (const seed of group) yield labeled(empty, seed);
}

// No solver cost filter here. This separate sample exercises timeouts at
// the widest frontier. The optional audit recomputes its reference sets.
function* holdoutPositions() {
  for (let seed = 41000; seed <= 41102; seed++) {
    const board = seven.sample(seed, 26);
    if (!board) continue;
    yield { ...board, seed, played: board.cells.indexOf(0) };
  }
}

// Run both distance and proof-only searches under interrupted clocks.
function* timeoutPositions(extra = false) {
  if (extra) {
    const cases = [[9, 9090296], [10, 9100141], [11, 9110010], [12, 9120020],
      [13, 9130025], [14, 9140004], [15, 9150009], [16, 9160005],
      [23, 9230064], [24, 9240118], [25, 9250042], [26, 9260001]];
    for (const [empty, seed] of cases) yield labeled(empty, seed);
    return;
  }
  const cases = [[9, 9398], [10, 10276], [11, 11042], [12, 12079],
    [13, 13052], [14, 14090], [15, 15020], [16, 16010], [26, 26478]];
  for (const [empty, seed] of cases) yield labeled(empty, seed);
  yield counterexample;
}

// For larger boards only make claims with a short constructive witness.
// A fork has two winning replies, only one of which can be blocked.
// A move is refuted if the opponent can still play a fork and this
// attack also leaves no immediate connection for the original mover.
function* largePositions(extra = false) {
  for (const size of [9, 11, 13]) {
    const { sample, threats, bits } = geometry(size);
    const count = size === 13 ? (extra ? 70 : 50) : 100;
    const quota = { attack: Math.floor(count / 4), defense: Math.ceil(count / 4), quiet: count / 2 };
    for (let i = 0, picked = 0; i < 20000 && picked < count; i++) {
      const empty = Math.round(size ** 2 * (.36 + (i % 27) / 100));
      const seed = size * 100000 + (extra ? 50000 : 0) + i;
      const board = sample(seed, empty);
      if (!board) continue;
      const { free, mine, rival, side } = board;
      const moves = bits.map((_, i) => i).filter(i => free & bits[i]);
      const attacks = moves.map(i => threats(mine | bits[i], side, free ^ bits[i]));
      const forks = moves.filter((_, j) => multiple(attacks[j]));
      const counters = moves.map(i => [bits[i], threats(rival | bits[i], 3 - side, free ^ bits[i])])
        .filter(([, wins]) => multiple(wins));
      const group = forks.length ? 'attack' : counters.length ? 'defense' : 'quiet';
      if (!quota[group]) continue;
      const refuted = moves.filter((i, j) => counters.some(([key, wins]) =>
        bits[i] !== key && !(attacks[j] & ~key) && multiple(wins & ~bits[i])));
      if (group === 'defense' && (!refuted.length || refuted.length === empty)) continue;
      quota[group]--;
      picked++;
      yield { ...board, seed, group, forks, refuted, played: refuted[0] ?? moves[0] };
    }
    assert.ok(Object.values(quota).every(n => n === 0));
  }
}

module.exports = { geometry, counterexample, frontierPositions, extendedPositions, holdoutPositions,
  largePositions, timeoutPositions };

// Optional slow audit: node tests/corpus.cjs. Visit the middle cells
// first to keep the independent C6 reference search within memory.
if (require.main === module) {
  const { cells, side, wins } = counterexample;
  const { bits } = seven;
  const stones = [0n, 0n, 0n];
  cells.forEach((v, i) => { stones[v] |= bits[i]; });
  const center = i => Math.abs(i % 7 - 3) + Math.abs(Math.floor(i / 7) - 3);
  const order = Array.from(cells.keys()).filter(i => !cells[i])
    .sort((a, b) => center(a) - center(b)).map(i => bits[i]);
  const result = solve({ free: stones[0], mine: stones[side], rival: stones[3 - side], side }, order);
  assert.deepEqual(result.winning, wins);
  const c6 = bits[counterexample.played], c4 = bits[23];
  const reply = solve({ free: stones[0] ^ c6 ^ c4, mine: stones[side] | c6,
    rival: stones[3 - side] | c4, side }, order);
  assert.deepEqual(reply.winning, [], 'C6 followed by C4 must leave no red win');
  console.log({ root: result, afterC6C4: reply });
}
