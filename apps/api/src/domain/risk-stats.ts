/**
 * Small statistics over weekly returns. Floating point is fine here: the
 * results are display ratios that are never stored or added to money.
 */

export function mean(values: readonly number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/** Sample covariance; the variance when both series are the same. */
export function covariance(a: readonly number[], b: readonly number[]): number {
  const meanA = mean(a);
  const meanB = mean(b);

  return (
    a.reduce((sum, value, i) => sum + (value - meanA) * (b[i] - meanB), 0) /
    (a.length - 1)
  );
}

/** Below this, a variance is rounding noise of a series that never moved. */
const FLAT_VARIANCE = 1e-16;

export function isFlat(variance: number): boolean {
  return !(variance > FLAT_VARIANCE);
}

/** Ranks from 0, ties sharing their average. */
function ranks(values: readonly number[]): number[] {
  const order = values.map((_, i) => i).sort((a, b) => values[a] - values[b]);
  const result = new Array<number>(values.length);

  for (let start = 0; start < order.length; ) {
    let end = start;

    while (
      end + 1 < order.length &&
      values[order[end + 1]] === values[order[start]]
    ) {
      end += 1;
    }

    for (let i = start; i <= end; i += 1) {
      result[order[i]] = (start + end) / 2;
    }

    start = end + 1;
  }

  return result;
}

/**
 * Correlation of every pair by rank (Spearman): one crash week counts as one
 * week, where the ordinary correlation would let it link everything that
 * fell in it. Pairs with a flat series have none.
 */
export function rankCorrelations(
  series: readonly (readonly number[])[],
): (number | null)[][] {
  const ranked = series.map(ranks);
  const variances = ranked.map((entry) => covariance(entry, entry));

  return ranked.map((a, i) =>
    ranked.map((b, j) =>
      isFlat(variances[i]) || isFlat(variances[j])
        ? null
        : covariance(a, b) / Math.sqrt(variances[i] * variances[j]),
    ),
  );
}

/**
 * Groups in which every pair reaches `minimum`, merging the closest first
 * (complete linkage), so A–B and B–C never put A and C together by
 * themselves. Returns indexes, only for groups of two or more.
 */
export function tightGroups(
  correlations: readonly (readonly (number | null)[])[],
  minimum: number,
): number[][] {
  const groups = correlations.map((_, index) => [index]);

  for (;;) {
    let best: { link: number; a: number; b: number } | null = null;

    for (let a = 0; a < groups.length; a += 1) {
      for (let b = a + 1; b < groups.length; b += 1) {
        const link = Math.min(
          ...groups[a].flatMap((i) =>
            groups[b].map(
              (j) => correlations[i][j] ?? Number.NEGATIVE_INFINITY,
            ),
          ),
        );

        if (link >= minimum && (!best || link > best.link)) {
          best = { link, a, b };
        }
      }
    }

    if (!best) {
      return groups.filter((group) => group.length > 1);
    }

    groups[best.a] = [...groups[best.a], ...groups[best.b]];
    groups.splice(best.b, 1);
  }
}

/**
 * Least squares of `y` on every factor at once, with an intercept. Each beta
 * is the reaction to its factor while the others stand still. `null` when
 * the factors cannot be told apart or there are too few observations.
 */
export function regress(
  factors: readonly (readonly number[])[],
  y: readonly number[],
): { betas: number[]; explained: number | null } | null {
  const size = factors.length;

  if (size === 0 || y.length <= size + 1) {
    return null;
  }

  const rows = factors.map((a) => [
    ...factors.map((b) => covariance(a, b)),
    covariance(a, y),
  ]);

  for (let pivot = 0; pivot < size; pivot += 1) {
    // The pivot is what is left of the factor's variance after the others.
    const own = covariance(factors[pivot], factors[pivot]);

    if (isFlat(own) || rows[pivot][pivot] < own * 1e-9) {
      return null;
    }

    for (let row = 0; row < size; row += 1) {
      if (row !== pivot) {
        const scale = rows[row][pivot] / rows[pivot][pivot];
        rows[row] = rows[row].map((value, i) => value - scale * rows[pivot][i]);
      }
    }
  }

  const betas = rows.map((row, i) => row[size] / row[i]);
  const variance = covariance(y, y);

  return {
    betas,
    explained: isFlat(variance)
      ? null
      : betas.reduce(
          (sum, beta, i) => sum + beta * covariance(factors[i], y),
          0,
        ) / variance,
  };
}

/** Compounded level after each return, starting at 1. */
export function compound(returns: readonly number[]): number[] {
  const levels = [1];

  for (const value of returns) {
    levels.push(levels[levels.length - 1] * (1 + value));
  }

  return levels;
}

/** Distance of every level from the highest one so far, zero or negative. */
export function drawdowns(levels: readonly number[]): number[] {
  let peak = Number.NEGATIVE_INFINITY;

  return levels.map((level) => {
    peak = Math.max(peak, level);
    return level / peak - 1;
  });
}
