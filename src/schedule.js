// Search policy shared by the page, both workers and deterministic tests.
// It orders work without reading a clock, mutating the board or certifying moves.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.HexSchedule = factory();
  root.HexOffline?.register('schedule', factory);
})(globalThis, function () {
  'use strict';

  const settings = {
    easy:   { ms: 65,   min: 25,  max: 90,   root: 10, reply: 6,  later: 5, maxDepth: 1 },
    normal: { ms: 340,  min: 120, max: 480,  root: 16, reply: 10, later: 7, maxDepth: 8 },
    hard:   { ms: 1170, min: 400, max: 1550, root: 22, reply: 14, later: 9, maxDepth: 13 }
  };

  // The worker watchdog only needs this upper bound, never a board scan.
  function maxBudgetMs(options = {}) {
    if (Number.isFinite(options.timeMs)) return Math.max(0, options.timeMs);
    const config = settings[options.level] || settings.normal;
    return Number.isFinite(options.maxTimeMs) ? Math.min(config.max, Math.max(0, options.maxTimeMs)) : config.max;
  }

  function budgetMs(options = {}) {
    const config = settings[options.level] || settings.normal;
    const cap = maxBudgetMs(options);
    return Number.isFinite(options.timeMs) ? cap : Math.min(config.ms, cap);
  }

  // Interpolate between the short and deep review presets, rounding work
  // down to the frontier's clock interval. Reports verify the same limits.
  function reviewLimits(ms) {
    const growth = Math.max(0, Math.min(1, (ms - 350) / (2000 - 350)));
    return { timeMs: 90 + Math.floor(90 * growth), cap: 32768 + 128 * Math.floor(256 * growth) };
  }

  // The frontier debits work in blocks of 128. Keep a small base slice
  // and grow it gradually, even across adjacent review time presets.
  function replyLimit(ms, remaining, cap) {
    const base = remaining === 33 ? 768 : 1536;
    // Reserve the first 100 ms for ranking and ordinary continuations.
    // Allow two more clock blocks per additional whole millisecond,
    // keeping one millisecond for dispatch and recovery.
    const blocks = Math.max(0, Math.floor(ms - 100) - 1);
    return Math.min(cap, 4096, base + 256 * blocks);
  }

  class SearchBudget {
    constructor(start, options, config, total, remaining) {
      this.start = this.last = start;
      this.config = config;
      this.cap = maxBudgetMs(options);
      this.fixed = Number.isFinite(options.timeMs);
      this.ms = budgetMs(options);
      this.deadline = start + this.ms;
      this.reason = this.fixed ? 'fixed' : 'regular';
      if (remaining === total) this.set(config.min, 'opening');
      else if (remaining <= Math.max(8, total / 4)) this.set(config.ms * 1.1, 'endgame');
      else if (total - remaining <= Math.sqrt(total)) this.set(config.ms * .7, 'opening');
    }

    set(ms, reason) {
      if (this.fixed) return;
      this.ms = Math.min(this.cap, Math.max(this.config.min, Math.round(ms)));
      this.deadline = this.start + this.ms;
      this.reason = reason;
    }

    root(count, contested) {
      if (count === 1) this.set(this.config.min, 'forced');
      else if (contested) this.set(this.config.ms * 1.2, 'contested');
      else if (count <= 5) this.set(this.config.ms * .75, 'narrow');
    }

    // A wide, open root may need a second ranking to find a distant
    // defense. Reserve at least 40% for probes if ranking runs out of time.
    rankingDeadline(depth, open) {
      if (depth === 1 && this.ms > settings.normal.min) return this.start + this.ms * .45;
      if (depth === 2) return this.start + this.ms * (open ? .60 : .36);
      return null;
    }

    // Decide only after saving a complete iteration. An explicit timeMs
    // keeps the original fixed deadline, including for analysis requests.
    another(index, end, onlySurvivor, gap) {
      if (end >= this.deadline) return false;
      if (this.fixed) return true;
      if (this.reason === 'forced') return false;
      const elapsed = end - this.start, cost = end - this.last;
      const previous = this.cost;
      this.last = end;
      this.cost = cost;
      this.streak = index === this.index ? this.streak + 1 : 1;
      this.index = index;
      if (previous === undefined) return true;
      if (this.streak === 1) this.set(this.cap, 'unstable');
      // Require a repeated leader and an exact comparison of the top two.
      if (this.streak === 2) {
        if (onlySurvivor || gap !== null && gap >= 160) {
          this.set(Math.max(Math.ceil(elapsed), this.ms * .9), 'clear');
        } else if (gap !== null && gap <= 16) this.set(this.ms * 1.08, 'close');
      }
      if (this.streak === 3) {
        this.set(Math.max(Math.ceil(elapsed), this.ms * .75), 'stable');
      }
      // The next depth usually costs more. Bound the observed growth
      // factor so that one unusually cheap iteration cannot dominate.
      const growth = Math.min(3, Math.max(1.1, cost / Math.max(1, previous)));
      // When the leader flips in hard play, use the remaining budget to
      // recheck both leaders even if a whole wider iteration may not fit.
      // A partial iteration can still supply an independent refutation.
      const disputed = this.config === settings.hard && this.streak === 1;
      return elapsed < this.ms * .35 || end + cost * (disputed ? 1 : growth) < this.deadline;
    }
  }

  function probePlan({ early, resumeAnchor, extended, restriction, challenger, remaining,
    result, fallback, previousLeaders, leaders, played, tactical, block, mustPlay, frontierCap }) {
    const reply = result.pv[1];
    // Earlier ranks only order probes. They cannot establish a value or
    // overrule a completed proof. At wider roots, revisit a move that
    // climbed at least two places into the top three. In a narrower race,
    // consider taking the opponent's reply or keeping a static leader
    // that survived both rankings when the two iterations disagree.
    const ranked = extended ? [...result.candidates, ...previousLeaders] : [];
    const rising = extended && result.candidates.slice(0, 3).find((c, k) =>
      k && previousLeaders.slice(k + 2).some(m => m.index === c.index));
    const anchor = fallback[0].index;
    const stable = !extended && challenger >= 0 && previousLeaders.some(c => c.index === anchor) &&
      result.candidates.some(c => c.index === anchor);

    const narrow = restriction && mustPlay.length < 12;
    const staticReview = narrow && !result.depth && mustPlay.includes(played);
    // Protect the top two defenses on an incomplete ranking. Reserve a
    // longer slice if an actual defense or a prior leader needs testing.
    const share = early && tactical >= 0 || resumeAnchor ? .9 : staticReview || block ? .85 : extended ? .72 : .55;
    let queue;
    if (early) {
      queue = [anchor, result.index, leaders[1]?.index ?? -1, played,
        ...leaders.slice(2).map(c => c.index), ...mustPlay];
      if (tactical >= 0) queue.unshift(tactical, played);
    } else if (staticReview) {
      queue = [anchor, fallback[1]?.index ?? -1, played, ...fallback.slice(2).map(c => c.index)];
    } else if (restriction && rising) {
      // A fast rise within a forced set can still be a losing reply.
      // Test the static block and the previous pair before chasing it.
      queue = [anchor, result.index, challenger, previousLeaders[1]?.index ?? -1, played,
        ...ranked.map(c => c.index), ...mustPlay];
    } else {
      queue = [block ? reply : -1, stable ? anchor : -1, rising?.index ?? -1,
        result.index, remaining >= 31 ? challenger : played, remaining >= 31 ? played : challenger,
        ...ranked.map(c => c.index), ...fallback.map(c => c.index)];
    }
    // Include every move in a small proved intersection, even if a
    // short first pass ranked only five. Keep one slot for an outside
    // recorded move. Both time and node ceilings still apply.
    const limit = narrow ? mustPlay.length + 1 : 6;
    const split = early && restriction && !narrow && frontierCap >= 24576;
    return { queue, share, narrow, limit, split };
  }

  function replyPlan(block, mustPlay, candidates) {
    const forced = block >= 0 ? [block] : mustPlay.length <= 9 ? mustPlay : [];
    const leaders = candidates.map(c => c.index);
    const replies = forced.length
      ? [...new Set([...leaders.filter(i => forced.includes(i)), ...forced])]
      : leaders.slice(0, 2);
    return { forced, replies };
  }

  return Object.freeze({ settings, SearchBudget, maxBudgetMs, budgetMs, reviewLimits, replyLimit, probePlan, replyPlan });
});
