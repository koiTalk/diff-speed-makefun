// Faster drop-in for makefun-diff 1.0.0: same patch, same edit script, less work.
//
// Idea: the baseline spends its time allocating one path object (plus a linked
// list of run components) per Myers (d, k) step and comparing whole line
// strings inside every snake. Here each distinct line string is hashed once
// to a small int id (one fresh Map per run() call, shared by old and new, no
// state kept between cases), and Myers runs on Int32Arrays: V[d] is the
// furthest old-line count reached on each diagonal after d edits and its
// snake, stored compactly (one entry per diagonal, d + 1 of them) so the
// exact script can be rebuilt by walking the stored Vs backwards. The
// choice at every step is the baseline's own: the candidate further into the
// old text, deletion on a tie, a deletion only when an old line is left to
// delete, an insertion only when a new line is left to insert, no edge
// pruning, snakes run as far as the lines stay equal. The patch rendering
// (header, hunks, context, bare-line "%") follows the baseline exactly.

const KEEP = 0;
const DEL = 1;
const INS = 2;

/** A text's lines, each with its "\n" (the last one without, when the text does not end in one). */
function tokenize(text) {
  const parts = text.split('\n');
  const lines = new Array(parts.length);
  const last = parts.length - 1;
  for (let i = 0; i < last; i++) lines[i] = `${parts[i]}\n`;
  if (parts[last] !== '') lines[last] = parts[last];
  else lines.length = last;
  return lines;
}

/**
 * The edit-script runs of a into b (Int32Array id views), as [kind, count]
 * pairs in order, by the baseline's Myers rule. trace[d] holds, for step d,
 * the furthest old-line count x on each diagonal k = -d + 2j (j = 0..d);
 * -1 means that diagonal has no path at that step.
 */
function myersRuns(a, b) {
  const N = a.length;
  const M = b.length;
  if (N === 0 && M === 0) return [];
  const trace = [];
  // d = 0: the initial snake from (0, 0).
  let x = 0;
  let y = 0;
  while (x < N && y < M && a[x] === b[y]) { x++; y++; }
  const v0 = new Int32Array(1);
  v0[0] = x;
  trace.push(v0);
  let D = 0;
  let jF = 0;
  if (x !== N || y !== M) {
    let done = false;
    for (let d = 1; d <= N + M && !done; d++) {
      const vcur = new Int32Array(d + 1);
      vcur.fill(-1);
      const vprev = trace[d - 1];
      for (let j = 0; j <= d; j++) {
        const k = -d + 2 * j;
        // Deletion candidate: from diagonal k - 1 (trace index j - 1).
        let xDel = -1;
        if (j >= 1) {
          const vp = vprev[j - 1];
          if (vp >= 0 && vp < N) xDel = vp + 1;
        }
        // Insertion candidate: from diagonal k + 1 (trace index j).
        let xIns = -1;
        if (j <= d - 1) {
          const vp2 = vprev[j];
          if (vp2 >= 0 && vp2 - k - 1 < M) xIns = vp2;
        }
        let xx;
        if (xDel >= 0 && xDel >= xIns) xx = xDel;
        else if (xIns >= 0) xx = xIns;
        else continue;
        let yy = xx - k;
        while (xx < N && yy < M && a[xx] === b[yy]) { xx++; yy++; }
        vcur[j] = xx;
        if (xx === N && yy === M) { D = d; jF = j; done = true; break; }
      }
      trace.push(vcur);
    }
    if (!done) throw new Error('makefun-diff: the search ended without reaching both ends');
  }
  // Walk the stored Vs backwards, rebuilding the script in reverse.
  const rev = [];
  let d = D;
  let j = jF;
  while (d > 0) {
    const xEnd = trace[d][j];
    const vprev = trace[d - 1];
    const k = -d + 2 * j;
    let xDel = -1;
    if (j >= 1) {
      const vp = vprev[j - 1];
      if (vp >= 0 && vp < N) xDel = vp + 1;
    }
    let xIns = -1;
    if (j <= d - 1) {
      const vp2 = vprev[j];
      if (vp2 >= 0 && vp2 - k - 1 < M) xIns = vp2;
    }
    let xBefore;
    let kind;
    let jPrev;
    if (xDel >= 0 && xDel >= xIns) { xBefore = xDel; kind = DEL; jPrev = j - 1; }
    else if (xIns >= 0) { xBefore = xIns; kind = INS; jPrev = j; }
    else throw new Error('makefun-diff: backtrack found no predecessor');
    const s = xEnd - xBefore;
    if (s > 0) rev.push([KEEP, s]);
    rev.push([kind, 1]);
    j = jPrev;
    d--;
  }
  const x0 = trace[0][0];
  if (x0 > 0) rev.push([KEEP, x0]);
  rev.reverse();
  const runs = [];
  for (let i = 0; i < rev.length; i++) {
    const last = runs[runs.length - 1];
    if (last !== undefined && last[0] === rev[i][0]) last[1] += rev[i][1];
    else runs.push([rev[i][0], rev[i][1]]);
  }
  return runs;
}

/** Push a run onto runs, merging with the previous run of the same kind. */
function pushRun(runs, kind, count) {
  if (count <= 0) return;
  const last = runs[runs.length - 1];
  if (last !== undefined && last[0] === kind) last[1] += count;
  else runs.push([kind, count]);
}

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, line) {
  return line.endsWith('\n') ? `${op}${line}` : `${op}${line}\n%\n`;
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const a = tokenize(input.old);
  const b = tokenize(input.new);
  const n = a.length;
  const m = b.length;
  // One fresh id map per call: identical strings share an id, nothing is kept between cases.
  const ids = new Map();
  let nextId = 0;
  const aIds = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const s = a[i];
    let id = ids.get(s);
    if (id === undefined) { id = nextId++; ids.set(s, id); }
    aIds[i] = id;
  }
  const bIds = new Int32Array(m);
  for (let i = 0; i < m; i++) {
    const s = b[i];
    let id = ids.get(s);
    if (id === undefined) { id = nextId++; ids.set(s, id); }
    bIds[i] = id;
  }
  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && aIds[prefix] === bIds[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && aIds[n - 1 - suffix] === bIds[m - 1 - suffix]) suffix++;
  const runs = [];
  pushRun(runs, KEEP, prefix);
  const mid = myersRuns(aIds.subarray(prefix, n - suffix), bIds.subarray(prefix, m - suffix));
  for (let i = 0; i < mid.length; i++) pushRun(runs, mid[i][0], mid[i][1]);
  pushRun(runs, KEEP, suffix);

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (let i = 0; i < runs.length; i++) {
    const kind = runs[i][0];
    const count = runs[i][1];
    if (kind === KEEP) { o += count; p += count; continue; }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (kind === DEL) { c.dels += count; o += count; deleted += count; }
    else { c.ins += count; p += count; inserted += count; }
  }

  // The hunks: change runs at most 2 * 3 kept lines apart share one.
  const hunks = [];
  for (let i = 0; i < changes.length; i++) {
    const c = changes[i];
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 6) h.push(c);
    else hunks.push([c]);
  }
  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (let hi = 0; hi < hunks.length; hi++) {
    const h = hunks[hi];
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - 3);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(3, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (let ci = 0; ci < h.length; ci++) {
      const c = h[ci];
      for (; at < c.o; at++) out.push(written('=', a[at]));
      for (let i = 0; i < c.dels; i++) out.push(written('-', a[c.o + i]));
      for (let i = 0; i < c.ins; i++) out.push(written('+', b[c.p + i]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', a[at]));
  }
  return out.join('');
}
