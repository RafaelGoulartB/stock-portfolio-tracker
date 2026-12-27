import { I18nProvider } from "@lingui/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { StockExposureDetails } from "@/components/allocation/stock-exposure";
import { TargetsEditorButton } from "@/components/allocation/targets-editor";
import type { AllocationData } from "@/components/contribute/use-contribution-plan";
import { type AppLocale, activateLocale, i18n } from "@/i18n";
import { queryClient, trpc, trpcClient } from "@/lib/api";

const rows = [
  ["ALFA3", "stock_br", "200", "0.06", "0.20"],
  ["BETA34", "bdr", "80", "0.16", "0.08"],
  ["GAMA4", "stock_br", "50", "0.03", "0.05"],
  ["ETF11", "etf", "600", "0.60", "0.60"],
  ["CASH", "cash", "70", "0.15", "0.07"],
].map(([ticker, assetClass, marketValue, targetWeight, weight]) => ({
  ticker,
  assetClass,
  marketValue,
  targetWeight,
  plan: { weight },
  currency: "BRL",
  hasPosition: true,
}));

const data = {
  rows,
  summary: { displayCurrency: "BRL" },
} as unknown as AllocationData;

export function ConcentrationFixture({
  locale = "en",
  editor = false,
}: {
  locale?: AppLocale;
  editor?: boolean;
}) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    void activateLocale(locale).then(() => setReady(true));
  }, [locale]);
  if (!ready) return null;
  return (
    <I18nProvider i18n={i18n}>
      <trpc.Provider client={trpcClient} queryClient={queryClient}>
        <QueryClientProvider client={queryClient}>
          <main className="w-64 p-2">
            {editor ? (
              <TargetsEditorButton data={data} onSaved={async () => {}} />
            ) : (
              <StockExposureDetails
                stocks={{
                  today: null,
                  after: {
                    tickers: ["ONLY"],
                    largest: "0.07",
                    combined: "0.07",
                  },
                  target: {
                    tickers: ["A", "B"],
                    largest: "0.05",
                    combined: "0.08",
                  },
                }}
              />
            )}
          </main>
        </QueryClientProvider>
      </trpc.Provider>
    </I18nProvider>
  );
}
