import {
  type RiskOverview,
  riskOverviewInput,
} from "@portifolio-tracker/shared";
import { eq } from "drizzle-orm";
import type { z } from "zod";
import { db } from "../../db";
import { assetCategories } from "../../db/schema";
import { isOpenQuantity } from "../../domain/positions";
import {
  type DatedClose,
  measureRisk,
  riskRange,
  riskWeekEnds,
} from "../../domain/risk";
import { BENCHMARK_PROVIDERS } from "../../lib/benchmarks";
import { getFxProvider } from "../../lib/fx";
import { getQuoteProvider } from "../../lib/quotes";
import { protectedProcedure, router } from "../trpc";
import { loadValuedPortfolio } from "../valuation";
import { today } from "./allocation-helpers";

type RiskQuery = z.output<typeof riskOverviewInput>;
type Range = { start: string; end: string };

/** A failed series only costs what depends on it, never the page. */
async function orNull(
  load: Promise<DatedClose[]>,
): Promise<DatedClose[] | null> {
  try {
    return await load;
  } catch {
    return null;
  }
}

async function loadIndex(
  id: "ibovespa" | "sp500",
  range: Range,
): Promise<DatedClose[]> {
  const series = await BENCHMARK_PROVIDERS[id].getSeries(range);

  return series.kind === "level" ? series.points : [];
}

/** USD/BRL closes from the page's source; a manual rate has a single value. */
async function loadRates(
  input: RiskQuery,
  range: Range,
  weekEnds: readonly string[],
): Promise<DatedClose[]> {
  if (input.fxSource === "manual") {
    return weekEnds.flatMap((asOf) =>
      input.manualRate ? [{ asOf, close: input.manualRate }] : [],
    );
  }

  const points = await getFxProvider(input.fxSource)?.getSeries({
    from: "USD",
    to: "BRL",
    ...range,
  });

  return (points ?? []).map(({ asOf, rate }) => ({ asOf, close: rate }));
}

async function loadCategoryIds(
  userId: string,
): Promise<Map<string, string | null>> {
  const rows = await db
    .select({
      ticker: assetCategories.ticker,
      categoryId: assetCategories.categoryId,
    })
    .from(assetCategories)
    .where(eq(assetCategories.userId, userId));

  return new Map(rows.map((row) => [row.ticker, row.categoryId]));
}

export const riskRouter = router({
  /**
   * What today's mix would have gone through over the last two years. Prices
   * come from the quote provider's cached daily series; nothing is stored.
   */
  overview: protectedProcedure
    .input(riskOverviewInput)
    .query(async ({ ctx, input }): Promise<RiskOverview> => {
      const none = (
        status: Exclude<RiskOverview["status"], "ok">,
      ): RiskOverview => ({
        displayCurrency: input.displayCurrency,
        flatFx: input.fxSource === "manual",
        excluded: [],
        status,
        measurement: null,
      });

      if (input.quoteSource === "manual") {
        return none("manual_quotes");
      }

      const weekEnds = riskWeekEnds(today());
      const range = riskRange(weekEnds);
      const provider = getQuoteProvider(input.quoteSource);
      const [{ positions }, categoryIds, rates, ibovespa, sp500] =
        await Promise.all([
          loadValuedPortfolio({ userId: ctx.user.id, ...input }),
          loadCategoryIds(ctx.user.id),
          orNull(loadRates(input, range, weekEnds)),
          orNull(loadIndex("ibovespa", range)),
          orNull(loadIndex("sp500", range)),
        ]);
      const open = positions.filter(
        ({ assetClass, quantity }) =>
          assetClass === "cash" || isOpenQuantity(quantity),
      );

      if (!open.some(({ assetClass }) => assetClass !== "cash")) {
        return none("empty");
      }

      const holdings = await Promise.all(
        open.map(async (position) => ({
          ticker: position.ticker,
          assetClass: position.assetClass,
          currency: position.currency,
          categoryId: categoryIds.get(position.ticker) ?? null,
          value: position.convertedMarketValue,
          closes:
            position.assetClass === "cash"
              ? // Cash keeps its value in its own currency.
                weekEnds.map((asOf) => ({ asOf, close: "1" }))
              : // No manual-price fallback: a typed price has no past.
                await orNull(
                  provider.getSeries({
                    ticker: position.ticker,
                    assetClass: position.assetClass,
                    currency: position.currency,
                    ...range,
                  }),
                ),
        })),
      );
      const { excluded, measurement } = measureRisk({
        displayCurrency: input.displayCurrency,
        weekEnds,
        holdings,
        rates,
        flatFx: input.fxSource === "manual",
        ibovespa,
        sp500,
      });

      return measurement
        ? { ...none("unmeasured"), excluded, status: "ok", measurement }
        : { ...none("unmeasured"), excluded };
    }),
});
