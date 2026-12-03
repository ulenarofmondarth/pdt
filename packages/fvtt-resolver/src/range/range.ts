/**
 * Sets of versions of one package.
 *
 * A range is plain data, a union of intervals, so that it can be saved with a universe. The
 * operations on ranges need the package's {@link VersionOrder}, and come from {@link rangeOps}.
 */
import type { VersionOrder } from '../version/order.js';

/** One end of an interval. */
export interface Bound {
  readonly version: string;
  readonly inclusive: boolean;
}

/** The versions between two bounds; a missing bound leaves that end open. */
export interface Interval {
  readonly lower?: Bound;
  readonly upper?: Bound;
}

/**
 * A set of versions of one package: a union of intervals.
 *
 * Ranges made by {@link rangeOps} are normalised: their intervals are non-empty, sorted, and
 * neither overlap nor touch. So two ranges of the same versions have the same intervals.
 */
export interface Range {
  readonly intervals: readonly Interval[];
}

/** The operations on ranges of versions in one order. */
export interface RangeOps {
  /** Every version. */
  readonly any: Range;
  /** No version. */
  readonly none: Range;
  /** Exactly one version. */
  exactly(version: string): Range;
  /** The versions between two bounds; a missing bound leaves that end open. */
  between(lower: Bound | undefined, upper: Bound | undefined): Range;
  /** Whether `version` is in the range. */
  contains(range: Range, version: string): boolean;
  /** The versions in either range. */
  union(a: Range, b: Range): Range;
  /** The versions in both ranges. */
  intersect(a: Range, b: Range): Range;
  /** The versions not in the range. */
  complement(range: Range): Range;
  /** The versions in `a` but not in `b`. */
  difference(a: Range, b: Range): Range;
  /** Whether every version in `a` is in `b`. */
  isSubset(a: Range, b: Range): boolean;
  /** Whether no version is in both ranges. */
  isDisjoint(a: Range, b: Range): boolean;
  /** Whether the range has no versions. */
  isEmpty(range: Range): boolean;
  /** Whether the range has every version. */
  isAny(range: Range): boolean;
  /** Whether two ranges have the same versions. */
  equals(a: Range, b: Range): boolean;
}

/**
 * Ranges {@link normalise} made, and the order it made each in: such a range needs no checking before the operations
 * walk its intervals in order. Weakly held, so that it keeps no range alive.
 */
const normalisedIn = new WeakMap<Range, VersionOrder>();

/** Builds an interval, leaving out the bounds that are missing. */
function interval(lower: Bound | undefined, upper: Bound | undefined): Interval {
  return { ...(lower && { lower }), ...(upper && { upper }) };
}

/** The same version on the other side: the end of a gap that a bound begins. */
function flip(bound: Bound): Bound {
  return { version: bound.version, inclusive: !bound.inclusive };
}

/**
 * The operations on ranges of versions in `order`.
 *
 * Versions are taken to be dense: between any two versions there may be another, so an interval
 * that ends before `2.0` and one that starts after it do not touch.
 */
export function rangeOps(order: VersionOrder): RangeOps {
  let ops = made.get(order);
  if (ops === undefined) {
    ops = makeRangeOps(order);
    made.set(order, ops);
  }
  return ops;
}

/** The operations made for each order, made once: the solver asks for a package's often. Weakly held. */
const made = new WeakMap<VersionOrder, RangeOps>();

/** Makes the operations on ranges of versions in `order`. */
function makeRangeOps(order: VersionOrder): RangeOps {
  /** Orders lower bounds; a missing one is lowest, and an inclusive one is lower than an exclusive one. */
  function compareLower(a: Bound | undefined, b: Bound | undefined): number {
    if (a === undefined || b === undefined) return a === b ? 0 : a === undefined ? -1 : 1;
    return order.compare(a.version, b.version) || (a.inclusive === b.inclusive ? 0 : a.inclusive ? -1 : 1);
  }

  /** Orders upper bounds; a missing one is highest, and an inclusive one is higher than an exclusive one. */
  function compareUpper(a: Bound | undefined, b: Bound | undefined): number {
    if (a === undefined || b === undefined) return a === b ? 0 : a === undefined ? 1 : -1;
    return order.compare(a.version, b.version) || (a.inclusive === b.inclusive ? 0 : a.inclusive ? 1 : -1);
  }

  /** Whether `version` is above `lower`. */
  function aboveLower(lower: Bound | undefined, version: string): boolean {
    if (lower === undefined) return true;
    const compared = order.compare(version, lower.version);
    return compared > 0 || (compared === 0 && lower.inclusive);
  }

  /** Whether `version` is below `upper`. */
  function belowUpper(upper: Bound | undefined, version: string): boolean {
    if (upper === undefined) return true;
    const compared = order.compare(version, upper.version);
    return compared < 0 || (compared === 0 && upper.inclusive);
  }

  function isEmptyInterval({ lower, upper }: Interval): boolean {
    return isEmptyBetween(lower, upper);
  }

  /** Whether there is no version between two bounds. */
  function isEmptyBetween(lower: Bound | undefined, upper: Bound | undefined): boolean {
    if (lower === undefined || upper === undefined) return false;
    const compared = order.compare(lower.version, upper.version);
    return compared > 0 || (compared === 0 && !(lower.inclusive && upper.inclusive));
  }

  /** Whether an interval ending at `upper` overlaps or touches one starting at `lower`. */
  function joins(upper: Bound | undefined, lower: Bound | undefined): boolean {
    if (upper === undefined || lower === undefined) return true;
    const compared = order.compare(upper.version, lower.version);
    return compared > 0 || (compared === 0 && (upper.inclusive || lower.inclusive));
  }

  /** Sorts intervals, drops the empty ones, and merges those that overlap or touch. */
  function normalise(intervals: Interval[]): Range {
    return merged(intervals.filter(i => !isEmptyInterval(i)).sort((a, b) => compareLower(a.lower, b.lower)));
  }

  /**
   * Intervals already in order of their lower bounds, none empty, merged where they overlap or touch: a range, as
   * {@link normalise} leaves one.
   */
  function merged(sorted: readonly Interval[]): Range {
    const kept: Interval[] = [];
    for (const next of sorted) {
      const last = kept.at(-1);
      if (last !== undefined && joins(last.upper, next.lower)) {
        const upper = compareUpper(last.upper, next.upper) >= 0 ? last.upper : next.upper;
        kept[kept.length - 1] = interval(last.lower, upper);
      } else {
        kept.push(next);
      }
    }
    const range = { intervals: kept };
    normalisedIn.set(range, order);
    return range;
  }

  /** A range's intervals in order, as normalised: its own, if it is, which it need not be as plain data. */
  function inOrder(range: Range): readonly Interval[] {
    return normalisedIn.get(range) === order || isNormalised(range)
      ? range.intervals
      : normalise([...range.intervals]).intervals;
  }

  /**
   * The first of a range's intervals, from `from` on, that `reaches` holds of, where it holds of every one after the
   * first it holds of, as it does of what is past a version, a range's intervals being in order: found by galloping, a
   * step of one, then two, four, and so on, then halving the last step. Next to `from`, it is found at once; far on,
   * in as many steps as the distance has binary digits, twice over. So a walk over two ranges skips at speed what of
   * the longer lies between the shorter's intervals: the solver mostly asks of one interval against a hundred.
   */
  function gallop(intervals: readonly Interval[], from: number, reaches: (interval: Interval) => boolean): number {
    const at = (index: number) => reaches(intervals[index] as Interval);
    if (from >= intervals.length || at(from)) return from;
    let before = from;
    let step = 1;
    while (before + step < intervals.length && !at(before + step)) {
      before += step;
      step *= 2;
    }
    let after = Math.min(before + step, intervals.length);
    while (after - before > 1) {
      const middle = before + Math.floor((after - before) / 2);
      if (at(middle)) after = middle;
      else before = middle;
    }
    return after;
  }

  /** Whether an interval reaches as far as `lower`: holds a version at or past it, so may overlap what starts there. */
  const reaching = (lower: Bound | undefined) => (y: Interval) => !isEmptyBetween(lower, y.upper);

  /**
   * The intervals in both of two ranges, each normalised: walked together, as merge sort walks two sorted lists, each
   * overlap of one's interval with the other's in turn. The walk moves past whichever of the two ends first, which can
   * overlap nothing further on, and gallops past those of either that end before the other's next begins; so it
   * takes as many steps as both have intervals at most, not as many as their pairs, and far fewer where one is short.
   */
  function* overlaps(a: readonly Interval[], b: readonly Interval[]): Generator<Interval> {
    let i = 0;
    let j = 0;
    while (i < a.length && j < b.length) {
      j = gallop(b, j, reaching((a[i] as Interval).lower));
      if (j >= b.length) return;
      i = gallop(a, i, reaching((b[j] as Interval).lower));
      if (i >= a.length) return;
      const x = a[i] as Interval;
      const y = b[j] as Interval;
      const lower = compareLower(x.lower, y.lower) >= 0 ? x.lower : y.lower;
      const endsFirst = compareUpper(x.upper, y.upper) <= 0;
      const upper = endsFirst ? x.upper : y.upper;
      if (!isEmptyBetween(lower, upper)) yield interval(lower, upper);
      if (endsFirst) i++;
      else j++;
    }
  }

  /** The versions in both: their overlaps, in order, merged where they touch. */
  function intersect(a: Range, b: Range): Range {
    return merged([...overlaps(inOrder(a), inOrder(b))]);
  }

  /** The versions in either: both ranges' intervals, merged in order of their lower bounds, then joined. */
  function union(a: Range, b: Range): Range {
    const x = inOrder(a);
    const y = inOrder(b);
    const sorted: Interval[] = [];
    let i = 0;
    let j = 0;
    for (;;) {
      const fromX = x[i];
      const fromY = y[j];
      if (fromX === undefined && fromY === undefined) break;
      // The one whose lower bound comes first; either, once the other has run out.
      if (fromY === undefined || (fromX !== undefined && compareLower(fromX.lower, fromY.lower) <= 0)) {
        sorted.push(fromX as Interval);
        i++;
      } else {
        sorted.push(fromY);
        j++;
      }
    }
    return merged(sorted);
  }

  /** The gaps between a range's intervals, in order, and before and after them. */
  function complement(range: Range): Range {
    const gaps: Interval[] = [];
    let start: Bound | undefined;
    for (const { lower, upper } of inOrder(range)) {
      if (lower !== undefined) gaps.push(interval(start, flip(lower)));
      if (upper === undefined) return normalise(gaps);
      start = flip(upper);
    }
    gaps.push(interval(start, undefined));
    return normalise(gaps);
  }

  const isEmpty = (range: Range) => range.intervals.length === 0;
  const difference = (a: Range, b: Range) => intersect(a, complement(b));

  /** Whether a range is as {@link normalise} leaves one: non-empty intervals, sorted, that neither overlap nor touch. */
  function isNormalised({ intervals }: Range): boolean {
    let last: Interval | undefined;
    for (const next of intervals) {
      if (isEmptyInterval(next)) return false;
      if (last !== undefined && (compareLower(last.lower, next.lower) >= 0 || joins(last.upper, next.lower)))
        return false;
      last = next;
    }
    return true;
  }

  /**
   * Whether every version in `a` is in `b`, read from their intervals: each of `a`'s within one of `b`'s, as `b`'s,
   * normalised, leave gaps between them. The two are walked together, in order, galloping past `b`'s intervals that end
   * before one of `a`'s ends, which hold none of what follows it either. The solver asks it of every term it
   * propagates.
   */
  function isSubset(a: Range, b: Range): boolean {
    const within = inOrder(b);
    let j = 0;
    for (const x of inOrder(a)) {
      j = gallop(within, j, y => compareUpper(y.upper, x.upper) >= 0);
      const y = within[j];
      if (y === undefined || compareLower(y.lower, x.lower) > 0) return false;
    }
    return true;
  }

  /**
   * Whether `version` is in the range: in the first of its intervals, in order, that ends at or past it, found by
   * galloping, as no earlier one holds it and no later one starts before it. The solver asks it of every release of a
   * package it decides on.
   */
  function contains(range: Range, version: string): boolean {
    const intervals = inOrder(range);
    const y = intervals[gallop(intervals, 0, ({ upper }) => belowUpper(upper, version))];
    return y !== undefined && aboveLower(y.lower, version);
  }

  /** Whether no version is in both ranges: no interval of one overlaps one of the other. */
  function isDisjoint(a: Range, b: Range): boolean {
    return overlaps(inOrder(a), inOrder(b)).next().done === true;
  }

  return {
    any: { intervals: [{}] },
    none: { intervals: [] },
    exactly: version => ({ intervals: [{ lower: { version, inclusive: true }, upper: { version, inclusive: true } }] }),
    between: (lower, upper) => normalise([interval(lower, upper)]),
    contains,
    union,
    intersect,
    complement,
    difference,
    isSubset,
    isDisjoint,
    isEmpty,
    isAny: range => range.intervals.length === 1 && range.intervals.every(i => !i.lower && !i.upper),
    equals: (a, b) => isSubset(a, b) && isSubset(b, a),
  };
}
