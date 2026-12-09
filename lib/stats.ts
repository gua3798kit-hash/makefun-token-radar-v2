// Small, deterministic numerics for the radar's two models: no randomness, no library, the same
// floating-point operations in the same order on every run, so two runs write the same bytes.

export type Vec = number[];
export type Mat = number[][];

/** Solve A x = b by Gauss-Jordan elimination with partial pivoting (A is small and square). */
export function solve(A: Mat, b: Vec): Vec {
  const d = b.length;
  const M = A.map((row, i) => [...row, b[i]!]);
  for (let c = 0; c < d; c++) {
    let p = c;
    for (let r = c + 1; r < d; r++) if (Math.abs(M[r]![c]!) > Math.abs(M[p]![c]!)) p = r;
    if (p !== c) [M[c], M[p]] = [M[p]!, M[c]!];
    const piv = M[c]![c]!;
    if (Math.abs(piv) < 1e-12) continue;
    for (let r = 0; r < d; r++) {
      if (r === c) continue;
      const f = M[r]![c]! / piv;
      if (f === 0) continue;
      for (let k = c; k <= d; k++) M[r]![k]! -= f * M[c]![k]!;
    }
  }
  return M.map((row, j) => (Math.abs(row[j]!) < 1e-12 ? 0 : row[d]! / row[j]!));
}

export const dot = (a: Vec, b: Vec): number => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!;
  return s;
};

/** A penalty for each design column: one number for every column, or one per column. Column 0 is
 *  the intercept and is never penalised. */
export type Penalty = number | Vec;
const penAt = (lambda: Penalty, j: number): number => (j === 0 ? 0 : typeof lambda === 'number' ? lambda : lambda[j]!);

/** Weighted ridge regression; column 0 is the intercept and is never penalised. */
export function ridge(X: Mat, y: Vec, lambda: Penalty, weights?: Vec): Vec {
  const d = X[0]!.length;
  const A: Mat = Array.from({ length: d }, () => new Array<number>(d).fill(0));
  const b: Vec = new Array<number>(d).fill(0);
  for (let i = 0; i < X.length; i++) {
    const x = X[i]!;
    const w = weights ? weights[i]! : 1;
    for (let j = 0; j < d; j++) {
      const xj = x[j]!;
      if (xj === 0) continue;
      const wxj = w * xj;
      b[j]! += wxj * y[i]!;
      for (let k = j; k < d; k++) {
        const xk = x[k]!;
        if (xk !== 0) A[j]![k]! += wxj * xk;
      }
    }
  }
  for (let j = 0; j < d; j++) for (let k = 0; k < j; k++) A[j]![k] = A[k]![j]!;
  for (let j = 1; j < d; j++) A[j]![j]! += penAt(lambda, j);
  return solve(A, b);
}

/**
 * Least absolute deviations (a median regression) by iteratively reweighted least squares. A fit to
 * the median, not the mean: one 400x market-cap outlier moves it far less than it moves least squares.
 */
export function lad(X: Mat, y: Vec, lambda: Penalty, iterations = 30): Vec {
  let w = ridge(X, y, lambda);
  for (let it = 0; it < iterations; it++) {
    const weights = X.map((x, i) => 1 / Math.max(0.2, Math.abs(y[i]! - dot(x, w))));
    w = ridge(X, y, lambda, weights);
  }
  return w;
}

/**
 * Huber regression by iteratively reweighted least squares: a miss up to `delta` (in ln dollars) is
 * squared, a larger one counts only linearly. It keeps least squares' efficiency on the many ordinary
 * misses and the median's calm on the few 50x ones.
 */
export function huber(X: Mat, y: Vec, lambda: Penalty, delta = 1, iterations = 20): Vec {
  let w = ridge(X, y, lambda);
  for (let it = 0; it < iterations; it++) {
    const weights = X.map((x, i) => {
      const r = Math.abs(y[i]! - dot(x, w));
      return r <= delta ? 1 : delta / r;
    });
    w = ridge(X, y, lambda, weights);
  }
  return w;
}

const sigmoid = (z: number): number => 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));

/** L2-penalised logistic regression by Newton's method, optionally warm-started. */
export function logistic(X: Mat, y: Vec, lambda: Penalty, start?: Vec, iterations = 20): Vec {
  const d = X[0]!.length;
  let w = start ? [...start] : new Array<number>(d).fill(0);
  for (let it = 0; it < iterations; it++) {
    const H: Mat = Array.from({ length: d }, () => new Array<number>(d).fill(0));
    const g: Vec = new Array<number>(d).fill(0);
    for (let i = 0; i < X.length; i++) {
      const x = X[i]!;
      const p = sigmoid(dot(x, w));
      const r = p - y[i]!;
      const v = Math.max(1e-9, p * (1 - p));
      for (let j = 0; j < d; j++) {
        const xj = x[j]!;
        if (xj === 0) continue;
        g[j]! += r * xj;
        const vxj = v * xj;
        for (let k = j; k < d; k++) {
          const xk = x[k]!;
          if (xk !== 0) H[j]![k]! += vxj * xk;
        }
      }
    }
    for (let j = 0; j < d; j++) for (let k = 0; k < j; k++) H[j]![k] = H[k]![j]!;
    for (let j = 1; j < d; j++) {
      const l = penAt(lambda, j);
      g[j]! += l * w[j]!;
      H[j]![j]! += l;
    }
    const step = solve(H, g);
    let moved = 0;
    w = w.map((v, j) => {
      moved = Math.max(moved, Math.abs(step[j]!));
      return v - step[j]!;
    });
    if (moved < 1e-7) break;
  }
  return w;
}

export const prob = (w: Vec, x: Vec): number => sigmoid(dot(w, x));

export function mean(a: Vec): number {
  let s = 0;
  for (const v of a) s += v;
  return a.length === 0 ? 0 : s / a.length;
}

/** The q-quantile of `a` by linear interpolation between order statistics (type 7). */
export function quantile(a: Vec, q: number): number {
  if (a.length === 0) return 0;
  const b = [...a].sort((x, z) => x - z);
  const h = (b.length - 1) * q;
  const lo = Math.floor(h);
  const hi = Math.min(b.length - 1, lo + 1);
  return b[lo]! + (h - lo) * (b[hi]! - b[lo]!);
}

export const median = (a: Vec): number => quantile(a, 0.5);

/** The area under the ROC curve: the chance a random 1 is scored above a random 0 (ties count half). */
export function auc(p: Vec, y: Vec): number {
  const idx = p.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let rankSum = 0;
  let ones = 0;
  for (let i = 0; i < idx.length; ) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1]![0] === idx[i]![0]) j++;
    for (let k = i; k <= j; k++) if (y[idx[k]![1]] === 1) (rankSum += (i + j) / 2 + 1, ones++);
    i = j + 1;
  }
  const zeros = y.length - ones;
  return ones === 0 || zeros === 0 ? 0.5 : (rankSum - (ones * (ones + 1)) / 2) / (ones * zeros);
}

/** Round to `digits` decimals for the written outputs (keeps the JSON short and stable). */
export const round = (n: number, digits = 4): number => {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
};
