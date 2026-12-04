// Draft comparison: paragraph-level diff with word-level detail for changed paragraphs.

function lcsOps(a, b, eq) {
  const n = a.length, m = b.length;
  // Myers-like DP would be faster; scripts are a few thousand paragraphs, so use a trimmed DP.
  let start = 0; while (start < n && start < m && eq(a[start], b[start])) start++;
  let endA = n, endB = m; while (endA > start && endB > start && eq(a[endA - 1], b[endB - 1])) { endA--; endB--; }
  const A = a.slice(start, endA), B = b.slice(start, endB);
  const N = A.length, M = B.length;
  const ops = [];
  for (let i = 0; i < start; i++) ops.push({ op: 'eq', a: a[i], b: b[i] });
  if (N * M > 6e6) {
    for (const x of A) ops.push({ op: 'del', a: x });
    for (const y of B) ops.push({ op: 'ins', b: y });
  } else {
    const dp = Array.from({ length: N + 1 }, () => new Uint16Array(M + 1));
    for (let i = N - 1; i >= 0; i--) for (let j = M - 1; j >= 0; j--) dp[i][j] = eq(A[i], B[j]) ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    let i = 0, j = 0;
    while (i < N && j < M) {
      if (eq(A[i], B[j])) { ops.push({ op: 'eq', a: A[i], b: B[j] }); i++; j++; }
      else if (dp[i + 1][j] >= dp[i][j + 1]) { ops.push({ op: 'del', a: A[i] }); i++; }
      else { ops.push({ op: 'ins', b: B[j] }); j++; }
    }
    while (i < N) ops.push({ op: 'del', a: A[i++] });
    while (j < M) ops.push({ op: 'ins', b: B[j++] });
  }
  for (let i = endA; i < n; i++) ops.push({ op: 'eq', a: a[i], b: b[i - endA + endB] });
  return ops;
}

function similarity(x, y) {
  const wa = new Set(x.toLowerCase().split(/\s+/)), wb = new Set(y.toLowerCase().split(/\s+/));
  let inter = 0; for (const w of wa) if (wb.has(w)) inter++;
  return inter / Math.max(1, Math.max(wa.size, wb.size));
}

export function wordDiff(a, b) {
  const ta = a.split(/(\s+)/), tb = b.split(/(\s+)/);
  return lcsOps(ta, tb, (x, y) => x === y).map((o) => ({ op: o.op, t: o.op === 'ins' ? o.b : o.a }));
}

/** items: [{t, text}] -> [{op:'eq'|'del'|'ins'|'mod', a?, b?, words?}] */
export function diffScripts(oldItems, newItems) {
  const ops = lcsOps(oldItems, newItems, (x, y) => x.t === y.t && x.text === y.text);
  const out = [];
  for (let i = 0; i < ops.length; i++) {
    const o = ops[i];
    if (o.op === 'del') {
      // pair a run of deletions with following insertions as modifications when similar
      const dels = [], ins = [];
      let j = i;
      while (j < ops.length && ops[j].op === 'del') dels.push(ops[j++]);
      while (j < ops.length && ops[j].op === 'ins') ins.push(ops[j++]);
      const pairs = Math.min(dels.length, ins.length);
      let k = 0;
      for (; k < pairs; k++) {
        const a = dels[k].a, b = ins[k].b;
        if (a.t === b.t && similarity(a.text, b.text) >= 0.35) out.push({ op: 'mod', a, b, words: wordDiff(a.text, b.text) });
        else { out.push({ op: 'del', a }); out.push({ op: 'ins', b }); }
      }
      for (let x = k; x < dels.length; x++) out.push({ op: 'del', a: dels[x].a });
      for (let x = k; x < ins.length; x++) out.push({ op: 'ins', b: ins[x].b });
      i = j - 1;
      continue;
    }
    out.push(o);
  }
  return out;
}
