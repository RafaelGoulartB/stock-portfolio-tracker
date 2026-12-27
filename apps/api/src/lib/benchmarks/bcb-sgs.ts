import type { BenchmarkId } from "@portifolio-tracker/shared";
import { coalesce } from "../async";
import { div, formatDecimal, toDecimal } from "../decimal";
import {
  type BenchmarkProvider,
  type BenchmarkRatePoint,
  type BenchmarkSeries,
  type BenchmarkSeriesRequest,
  BenchmarkUnavailableError,
} from "./provider";

type CacheEntry = {
  start: string;
  end: string;
  points: BenchmarkRatePoint[];
  expiresAt: number;
};

/** CDI gains one rate per business day and IPCA one per month. */
const CACHE_TTL_MS = 6 * 60 * 60 * 1_000;
const TIMEOUT_MS = 10_000;
const ATTEMPTS = 2;
/**
 * Every window up to 36 months reads the same cached range. SGS refuses
 * daily ranges over 10 years, far beyond the 60 months the API accepts.
 */
const CANONICAL_MONTHS = 37;
const HUNDRED = toDecimal("100");

const cache = new Map<string, CacheEntry>();
const pending = new Map<string, Promise<BenchmarkRatePoint[]>>();

/** SGS takes `dd/MM/yyyy`. */
function sgsDay(day: string): string {
  return day.split("-").reverse().join("/");
}

function monthStart(day: string, monthsBack = 0): string {
  const [year, month] = day.split("-").map(Number);

  return new Date(Date.UTC(year, month - 1 - monthsBack, 1))
    .toISOString()
    .slice(0, 10);
}

/**
 * A rate series of the Banco Central do Brasil open-data API (SGS), no key.
 * SGS publishes percentages; points leave here as fractions.
 */
export class BcbSgsBenchmarkProvider implements BenchmarkProvider {
  constructor(
    readonly id: BenchmarkId,
    readonly label: string,
    private readonly code: number,
    private readonly kind: "daily_rate" | "monthly_rate",
  ) {}

  async getSeries(request: BenchmarkSeriesRequest): Promise<BenchmarkSeries> {
    // A monthly rate is dated on the first day of its month.
    const start =
      this.kind === "monthly_rate" ? monthStart(request.start) : request.start;
    const points = (await this.load(start, request.end)).filter(
      (point) => point.asOf >= start && point.asOf <= request.end,
    );

    if (points.length === 0) {
      throw new BenchmarkUnavailableError(
        this.id,
        "no_data",
        `BCB SGS ${this.code} has no data for the range`,
      );
    }

    return { currency: "BRL", kind: this.kind, points };
  }

  private async load(
    start: string,
    end: string,
  ): Promise<BenchmarkRatePoint[]> {
    const canonical = monthStart(end, CANONICAL_MONTHS);
    const from = start < canonical ? start : canonical;
    const key = String(this.code);
    const hit = cache.get(key);

    if (
      hit &&
      hit.expiresAt > Date.now() &&
      hit.start <= from &&
      hit.end >= end
    ) {
      return hit.points;
    }

    return coalesce(pending, `${key}|${from}..${end}`, async () => {
      const points = await this.fetchRange(from, end);

      cache.set(key, {
        start: from,
        end,
        points,
        expiresAt: Date.now() + CACHE_TTL_MS,
      });
      return points;
    });
  }

  private async fetchRange(
    start: string,
    end: string,
  ): Promise<BenchmarkRatePoint[]> {
    const query = new URLSearchParams({
      formato: "json",
      dataInicial: sgsDay(start),
      dataFinal: sgsDay(end),
    });
    const url = `https://api.bcb.gov.br/dados/serie/bcdata.sgs.${this.code}/dados?${query}`;
    let failure = "no answer";

    // SGS drops requests now and then, so one retry; a refusal is final.
    for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
      let body: unknown;

      try {
        const response = await fetch(url, {
          headers: { Accept: "application/json" },
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });

        if (response.status === 404) {
          throw new BenchmarkUnavailableError(
            this.id,
            "no_data",
            `BCB SGS ${this.code} has no data for the range`,
          );
        }

        if (!response.ok) {
          failure = `status ${response.status}`;

          if (response.status === 429 || response.status >= 500) {
            continue;
          }

          break;
        }

        // An overloaded SGS can answer 200 with an HTML page.
        body = await response.json();
      } catch (error) {
        if (error instanceof BenchmarkUnavailableError) {
          throw error;
        }

        failure = error instanceof Error ? error.message : failure;
        continue;
      }

      return parseSgsRates(this.id, body);
    }

    throw new BenchmarkUnavailableError(
      this.id,
      "provider",
      `BCB SGS ${this.code} request failed (${failure})`,
    );
  }
}

/**
 * Validates an SGS payload. Unlike a price series, a skipped row would
 * silently count as a 0% day, so one malformed row rejects the whole answer.
 */
export function parseSgsRates(
  benchmark: BenchmarkId,
  body: unknown,
): BenchmarkRatePoint[] {
  const invalid = () =>
    new BenchmarkUnavailableError(
      benchmark,
      "invalid_data",
      "BCB SGS returned an unexpected payload",
    );

  if (!Array.isArray(body)) {
    throw invalid();
  }

  const byDay = new Map<string, string>();

  for (const row of body) {
    const { data, valor } = (row ?? {}) as Record<string, unknown>;
    const day =
      typeof data === "string"
        ? /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(data)
        : null;

    if (!day || typeof valor !== "string") {
      throw invalid();
    }

    try {
      byDay.set(
        `${day[3]}-${day[2]}-${day[1]}`,
        formatDecimal(div(toDecimal(valor), HUNDRED)),
      );
    } catch {
      throw invalid();
    }
  }

  return [...byDay]
    .map(([asOf, rate]) => ({ asOf, rate }))
    .sort((a, b) => a.asOf.localeCompare(b.asOf));
}

/** Clears cached series. Exported for tests. */
export function clearSgsCache(): void {
  cache.clear();
  pending.clear();
}
