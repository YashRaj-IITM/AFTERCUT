/**
 * Independent exhaustive reference for TINY instances. Test-only.
 *
 * It shares no code with generator.ts or guillotine.ts. It enumerates EVERY guillotine
 * cut tree (all integer cut positions on both axes, all splits of the part multiset,
 * wasteful cuts included) on a single sheet and returns the set of achievable offcut
 * dimension multisets, written as sorted "WxH" strings.
 */
export interface RefPart {
  w: number;
  h: number;
  canRotate: boolean;
}

export function referenceOffcutSets(sheetW: number, sheetH: number, kerf: number, parts: RefPart[]): Set<string> {
  const memo = new Map<string, Set<string>>();

  const enumerate = (rw: number, rh: number, mask: number): Set<string> => {
    const key = `${rw}x${rh}/${mask}`;
    const cached = memo.get(key);
    if (cached) return cached;
    const result = new Set<string>();
    if (mask === 0) {
      result.add(JSON.stringify([`${rw}x${rh}`]));
      memo.set(key, result);
      return result;
    }
    const items: number[] = [];
    parts.forEach((_, i) => {
      if (mask & (1 << i)) items.push(i);
    });
    if (items.length === 1) {
      const p = parts[items[0]!]!;
      if ((rw === p.w && rh === p.h) || (p.canRotate && rw === p.h && rh === p.w)) result.add(JSON.stringify([]));
    }
    for (const axis of ['v', 'h'] as const) {
      const dim = axis === 'v' ? rw : rh;
      for (let at = 1; at + kerf + 1 <= dim; at++) {
        const rest = dim - at - kerf;
        // iterate all submasks of mask (including 0 and mask)
        for (let sub = mask; ; sub = (sub - 1) & mask) {
          const other = mask & ~sub;
          const A = axis === 'v' ? enumerate(at, rh, sub) : enumerate(rw, at, sub);
          const B = axis === 'v' ? enumerate(rest, rh, other) : enumerate(rw, rest, other);
          for (const a of A) {
            for (const b of B) {
              const merged = [...(JSON.parse(a) as string[]), ...(JSON.parse(b) as string[])].sort();
              result.add(JSON.stringify(merged));
            }
          }
          if (sub === 0) break;
        }
      }
    }
    memo.set(key, result);
    return result;
  };

  const full = (1 << parts.length) - 1;
  const raw = enumerate(sheetW, sheetH, full);
  return new Set([...raw].map((s) => (JSON.parse(s) as string[]).join(',')));
}

/** Independent statement of the "part fits a region" rule (kerf-aware). */
export function refFits(rw: number, rh: number, pw: number, ph: number, kerf: number): boolean {
  const ax = (d: number, p: number) => p === d || d - p >= kerf + 1;
  return ax(rw, pw) && ax(rh, ph);
}

export function setAllowsFuture(sets: Set<string>, fw: number, fh: number, rotate: boolean, kerf: number): boolean {
  for (const s of sets) {
    if (s === '') continue;
    for (const d of s.split(',')) {
      const [w, h] = d.split('x').map(Number) as [number, number];
      if (refFits(w, h, fw, fh, kerf) || (rotate && refFits(w, h, fh, fw, kerf))) return true;
    }
  }
  return false;
}
