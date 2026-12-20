import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { rangeOps } from '../../src/range/range.js';
import { foundryOrder } from '../../src/version/foundry.js';

import type { Bound, Range } from '../../src/range/range.js';

const ops = rangeOps(foundryOrder);

const inc = (version: string): Bound => ({ version, inclusive: true });
const exc = (version: string): Bound => ({ version, inclusive: false });

/** Versions bounds are drawn from, and versions between and around them to test membership with. */
const boundVersions = ['1', '2', '3', '4'];
const probes = ['0', '1', '1.5', '2', '2.5', '3', '3.5', '4', '4.5', '5'];

const bound = fc.option(fc.record({ version: fc.constantFrom(...boundVersions), inclusive: fc.boolean() }), {
  nil: undefined,
});
const range: fc.Arbitrary<Range> = fc
  .array(fc.tuple(bound, bound), { maxLength: 3 })
  .map(pairs => pairs.reduce((all, [lower, upper]) => ops.union(all, ops.between(lower, upper)), ops.none));

/** Ranges as plain data may hold them, not normalised: intervals empty, unsorted, overlapping or touching. */
const raw: fc.Arbitrary<Range> = fc.array(fc.tuple(bound, bound), { maxLength: 4 }).map(pairs => ({
  intervals: pairs.map(([lower, upper]) => ({ ...(lower && { lower }), ...(upper && { upper }) })),
}));

/** The probes a range contains, as the set it stands for. */
const members = (r: Range) => probes.filter(p => ops.contains(r, p));

/**
 * Wider ranges, of many intervals over many versions, as a package with hundreds of releases has: what the range
 * operations walk interval by interval must hold however many intervals there are, and wherever they fall.
 */
const manyVersions = Array.from({ length: 16 }, (_, i) => String(i + 1));
const manyProbes = Array.from({ length: 35 }, (_, i) => String(i / 2));
const wideBound = fc.option(fc.record({ version: fc.constantFrom(...manyVersions), inclusive: fc.boolean() }), {
  nil: undefined,
});
const widePairs = fc.array(fc.tuple(wideBound, wideBound), { maxLength: 14 });
const wide: fc.Arbitrary<Range> = widePairs.map(pairs =>
  pairs.reduce((all, [lower, upper]) => ops.union(all, ops.between(lower, upper)), ops.none),
);
/** Wide ranges as plain data may hold them, not normalised. */
const wideRaw: fc.Arbitrary<Range> = widePairs.map(pairs => ({
  intervals: pairs.map(([lower, upper]) => ({ ...(lower && { lower }), ...(upper && { upper }) })),
}));
const wideMembers = (r: Range) => manyProbes.filter(p => ops.contains(r, p));
/** A range as `normalise` leaves it, made again from its versions: so the same data, if it was normalised. */
const renormalised = (r: Range) => ops.union({ intervals: [...r.intervals] }, ops.none);

describe('rangeOps', () => {
  it('has every version in any, and none in none', () => {
    expect(members(ops.any)).toEqual(probes);
    expect(members(ops.none)).toEqual([]);
    expect(ops.isAny(ops.any)).toBe(true);
    expect(ops.isEmpty(ops.none)).toBe(true);
    expect(ops.isAny(ops.none)).toBe(false);
    expect(ops.isEmpty(ops.any)).toBe(false);
  });

  it('has exactly one version in exactly', () => {
    expect(members(ops.exactly('2'))).toEqual(['2']);
  });

  it('respects inclusive and exclusive bounds', () => {
    expect(members(ops.between(inc('2'), exc('3')))).toEqual(['2', '2.5']);
    expect(members(ops.between(exc('2'), inc('3')))).toEqual(['2.5', '3']);
    expect(members(ops.between(undefined, exc('2')))).toEqual(['0', '1', '1.5']);
    expect(members(ops.between(inc('4'), undefined))).toEqual(['4', '4.5', '5']);
  });

  it('is empty between bounds that cross, or meet without both being inclusive', () => {
    expect(ops.between(inc('3'), inc('2'))).toEqual(ops.none);
    expect(ops.between(inc('2'), exc('2'))).toEqual(ops.none);
    expect(ops.between(inc('2'), inc('2'))).toEqual(ops.exactly('2'));
  });

  it('merges intervals that touch, and keeps apart those a single version separates', () => {
    expect(ops.union(ops.between(inc('1'), exc('2')), ops.between(inc('2'), inc('3')))).toEqual(
      ops.between(inc('1'), inc('3')),
    );
    expect(ops.union(ops.between(inc('1'), exc('2')), ops.between(exc('2'), inc('3'))).intervals).toHaveLength(2);
  });

  it('complements to the gaps before, between and after', () => {
    const gappy = ops.union(ops.between(inc('1'), exc('2')), ops.between(exc('3'), inc('4')));
    expect(members(ops.complement(gappy))).toEqual(['0', '2', '2.5', '3', '4.5', '5']);
    expect(ops.complement(ops.none)).toEqual(ops.any);
    expect(ops.complement(ops.any)).toEqual(ops.none);
  });

  describe('as sets', () => {
    it('unions, intersects and complements as sets do', () => {
      fc.assert(
        fc.property(range, range, (a, b) => {
          const inA = new Set(members(a));
          const inB = new Set(members(b));
          expect(members(ops.union(a, b))).toEqual(probes.filter(p => inA.has(p) || inB.has(p)));
          expect(members(ops.intersect(a, b))).toEqual(probes.filter(p => inA.has(p) && inB.has(p)));
          expect(members(ops.complement(a))).toEqual(probes.filter(p => !inA.has(p)));
          expect(members(ops.difference(a, b))).toEqual(probes.filter(p => inA.has(p) && !inB.has(p)));
        }),
      );
    });

    it('relates ranges as sets do', () => {
      fc.assert(
        fc.property(range, range, (a, b) => {
          expect(ops.isSubset(ops.intersect(a, b), a)).toBe(true);
          expect(ops.isSubset(a, ops.union(a, b))).toBe(true);
          expect(ops.equals(ops.complement(ops.complement(a)), a)).toBe(true);
          expect(ops.isEmpty(ops.intersect(a, ops.complement(a)))).toBe(true);
          expect(ops.isAny(ops.union(a, ops.complement(a)))).toBe(true);
        }),
      );
    });

    it('normalises, so that ranges of the same versions are the same data', () => {
      fc.assert(
        fc.property(range, range, (a, b) => {
          const sameVersions = ops.equals(a, b);
          expect(sameVersions).toBe(JSON.stringify(a) === JSON.stringify(b));
          expect(ops.equals(ops.union(a, b), ops.union(b, a))).toBe(true);
          expect(ops.union(a, b)).toEqual(ops.union(b, a));
        }),
      );
    });

    it('reads subsets and disjoint ranges from their intervals, as their difference and intersection say', () => {
      // A range not normalised is read as the versions it holds: as the same range normalised, which `complement`, and
      // so `difference`, needs.
      const normalised = (r: Range) => ops.union(r, ops.none);
      for (const ranges of [range, raw]) {
        fc.assert(
          fc.property(ranges, ranges, (a, b) => {
            expect(ops.isSubset(a, b)).toBe(ops.isEmpty(ops.difference(normalised(a), normalised(b))));
            expect(ops.isDisjoint(a, b)).toBe(ops.isEmpty(ops.intersect(a, b)));
          }),
          { numRuns: 2000 },
        );
      }
    });

    it(
      'works as sets do, interval by interval, on ranges of many intervals, normalised or not',
      { timeout: 20_000 },
      () => {
        for (const ranges of [wide, wideRaw]) {
          fc.assert(
            fc.property(ranges, ranges, (a, b) => {
              const inA = new Set(wideMembers(a));
              const inB = new Set(wideMembers(b));
              const both = manyProbes.filter(p => inA.has(p) && inB.has(p));
              const either = manyProbes.filter(p => inA.has(p) || inB.has(p));
              const union = ops.union(a, b);
              const intersection = ops.intersect(a, b);
              expect(wideMembers(union)).toEqual(either);
              expect(wideMembers(intersection)).toEqual(both);
              // What they give is normalised: the one data for its versions.
              expect(union).toEqual(renormalised(union));
              expect(intersection).toEqual(renormalised(intersection));
              expect(ops.isDisjoint(a, b)).toBe(both.length === 0 && ops.isEmpty(intersection));
              const aInB = [...inA].every(p => inB.has(p));
              // Probes see versions, not the gaps between them: a subset by its probes may yet differ between them.
              if (!aInB) expect(ops.isSubset(a, b)).toBe(false);
              expect(ops.isSubset(a, b)).toBe(ops.isEmpty(ops.difference(renormalised(a), renormalised(b))));
              expect(ops.equals(a, b)).toBe(ops.isSubset(a, b) && ops.isSubset(b, a));
            }),
            { numRuns: 1000 },
          );
        }
      },
    );

    it('finds where one interval falls in a range of hundreds, as a package with hundreds of releases makes', () => {
      // Every version from 1 to 200 alone, every other one: what the solver keeps of a package it excluded half of.
      const odd = Array.from({ length: 100 }, (_, i) => String(2 * i + 1));
      const many = odd.reduce((all, version) => ops.union(all, ops.exactly(version)), ops.none);
      expect(many.intervals).toHaveLength(100);
      for (const version of ['1', '57', '133', '199']) {
        expect(ops.contains(many, version)).toBe(true);
        expect(ops.isDisjoint(ops.exactly(version), many)).toBe(false);
        expect(ops.isSubset(ops.exactly(version), many)).toBe(true);
        expect(ops.intersect(many, ops.exactly(version))).toEqual(ops.exactly(version));
      }
      for (const version of ['0', '2', '58', '132.5', '200', '201']) {
        expect(ops.contains(many, version)).toBe(false);
        expect(ops.isDisjoint(many, ops.exactly(version))).toBe(true);
        expect(ops.isSubset(ops.exactly(version), many)).toBe(false);
      }
      // A stretch across many: what it holds of them, and not a subset of them, gaps and all.
      const stretch = ops.between(inc('50'), inc('60'));
      expect(ops.intersect(many, stretch).intervals.map(i => i.lower?.version)).toEqual(['51', '53', '55', '57', '59']);
      expect(ops.isSubset(stretch, many)).toBe(false);
      expect(ops.isSubset(ops.intersect(many, stretch), many)).toBe(true);
      expect(ops.equals(ops.union(many, ops.complement(many)), ops.any)).toBe(true);
    });

    it('makes the operations of an order once, and reads a range given as plain data as the versions it holds', () => {
      expect(rangeOps(foundryOrder)).toBe(ops);
      // Out of order, overlapping and touching, with an empty interval: as plain data may hold a range.
      const raw: Range = {
        intervals: [
          { lower: inc('3'), upper: inc('4') },
          { lower: inc('5'), upper: inc('1') },
          { lower: inc('1'), upper: inc('3') },
        ],
      };
      expect(ops.contains(raw, '2')).toBe(true);
      expect(ops.contains(raw, '4.5')).toBe(false);
      expect(ops.complement(raw)).toEqual(ops.complement(ops.between(inc('1'), inc('4'))));
      expect(ops.equals(raw, ops.between(inc('1'), inc('4')))).toBe(true);
    });

    it('reports a strict subset as a subset, but not the other way', () => {
      const inner = ops.between(inc('2'), inc('3'));
      const outer = ops.between(inc('1'), inc('4'));
      expect(ops.isSubset(inner, outer)).toBe(true);
      expect(ops.isSubset(outer, inner)).toBe(false);
      expect(ops.equals(inner, outer)).toBe(false);
    });
  });
});
