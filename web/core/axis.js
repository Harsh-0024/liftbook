// A chart's side scale: gridlines on round numbers (70, 80, 90… or 2.5, 5, 7.5…), not on
// whatever quarters of the range fall out (67, 77, 88…).

/**
 * values: the numbers the chart shows (and any line drawn with them, like a "start" line).
 * Returns {lo, hi, step, places, ticks}: the scale's ends, the step between gridlines (1, 2, 2.5
 * or 5 times a power of ten), how many decimals its labels need, and the gridline values, four
 * or five of them, always covering every value with a little room above and below.
 * edge: a line the chart draws (its "Start" line) that may be the scale's end instead of
 * padding past it, when it is the lowest or highest value and sits on a gridline.
 */
export function chartScale(values, { edge = null } = {}) {
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (min === max) {
    min -= 1;
    max += 1;
  }
  const span = max - min;
  const padLo = min - span * 0.1;
  const padHi = max + span * 0.1;
  const rough = (padHi - padLo) / 4;
  const mag = 10 ** Math.floor(Math.log10(rough));
  const tries = [1, 2, 2.5, 5, 10, 20, 25, 50].map((m) => m * mag).filter((st) => st >= rough);
  // The "Start" line is the scale's end when nothing goes past it: padding beyond it only added an
  // empty band, like a whole -10% row under a strength chart that never dipped below the start.
  const stop = (v, st) => v === edge && Math.abs(v / st - Math.round(v / st)) < 1e-9;
  const ends = (st) => [stop(min, st) ? min : Math.floor(padLo / st) * st, stop(max, st) ? max : Math.ceil(padHi / st) * st];
  // At most five lines: rounding both ends out can add one, so take the next round step then.
  const step = tries.find((st) => { const [a, b] = ends(st); return Math.round((b - a) / st) <= 4; }) || tries[tries.length - 1];
  let [lo, hi] = ends(step);
  const count = Math.round((hi - lo) / step);
  const ticks = [];
  for (let k = 0; k <= count; k++) ticks.push(Number((lo + step * k).toFixed(6)) + 0); // no 0.30000000000000004, no "-0"
  const places = Number.isInteger(step) ? 0 : Number.isInteger(step * 10) ? 1 : 2;
  return { lo, hi, step, places, ticks };
}
