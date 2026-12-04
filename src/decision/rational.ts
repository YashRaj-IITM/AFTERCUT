/** Exact rational arithmetic on BigInt. Used wherever products of scaled costs could exceed 2^53. */

export interface Q {
  n: bigint;
  d: bigint;
}

/** JSON/UI-friendly exact rational. `value` is num/den as a float, for display only. */
export interface Rational {
  num: number;
  den: number;
  value: number;
}

const abs = (x: bigint) => (x < 0n ? -x : x);
function gcd(a: bigint, b: bigint): bigint {
  a = abs(a);
  b = abs(b);
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}

export function q(n: bigint | number, d: bigint | number = 1n): Q {
  let N = BigInt(n);
  let D = BigInt(d);
  if (D === 0n) throw new Error('rational: zero denominator');
  if (D < 0n) {
    N = -N;
    D = -D;
  }
  const g = gcd(N, D) || 1n;
  return { n: N / g, d: D / g };
}

export const Q0 = q(0);
export const Q1 = q(1);
export const qAdd = (a: Q, b: Q) => q(a.n * b.d + b.n * a.d, a.d * b.d);
export const qSub = (a: Q, b: Q) => q(a.n * b.d - b.n * a.d, a.d * b.d);
export const qMul = (a: Q, b: Q) => q(a.n * b.n, a.d * b.d);
export const qDiv = (a: Q, b: Q) => q(a.n * b.d, a.d * b.n);
export const qCmp = (a: Q, b: Q): number => {
  const l = a.n * b.d;
  const r = b.n * a.d;
  return l < r ? -1 : l > r ? 1 : 0;
};
export const qEq = (a: Q, b: Q) => qCmp(a, b) === 0;
export const qAbs = (a: Q): Q => (a.n < 0n ? { n: -a.n, d: a.d } : a);
export const qToNumber = (a: Q) => Number(a.n) / Number(a.d);
export const toRational = (a: Q): Rational => ({ num: Number(a.n), den: Number(a.d), value: qToNumber(a) });
export const fromRational = (r: { num: number; den: number }): Q => q(r.num, r.den);
