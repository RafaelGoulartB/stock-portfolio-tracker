import { I18nProvider } from "@lingui/react";
import { useEffect, useState } from "react";
import { PriceCheck } from "@/components/contribute/price-check";
import type { AllocationData } from "@/components/contribute/use-contribution-plan";
import { type AppLocale, activateLocale, i18n } from "@/i18n";

const asset = {
  currency: "BRL",
  assetClass: "stock_br",
  marketPrice: "41.531",
  quoteObservation: { source: "yahoo", asOf: "2026-10-23", stale: false },
  hasPosition: true,
  targetWeight: "0.05",
  plan: { yearChange: "0.10" },
};
const data = {
  rows: [
    {
      ...asset,
      ticker: "A",
      quoteObservation: { source: "manual", asOf: null, stale: false },
      plan: { yearChange: null },
    },
    {
      ...asset,
      ticker: "B",
      currency: "USD",
      quoteObservation: { source: "yahoo", asOf: "2026-10-21", stale: true },
    },
    {
      ...asset,
      ticker: "C",
      marketPrice: null,
      quoteObservation: undefined,
      hasPosition: false,
    },
    { ...asset, ticker: "CASH", assetClass: "cash" },
    { ...asset, ticker: "IGNORED", hasPosition: false, targetWeight: null },
    ...Array.from({ length: 10 }, (_, i) => ({
      ...asset,
      ticker: `ASSET${i}`,
    })),
  ],
  summary: { displayCurrency: "BRL" },
  quotes: { source: "yahoo" },
  fx: { usdBrlRate: "5.0000" },
} as unknown as AllocationData;

export function PriceFixture({ locale = "en" }: { locale?: AppLocale }) {
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    void activateLocale(locale).then(() => setReady(true));
  }, [locale]);
  if (!ready) return null;
  return (
    <I18nProvider i18n={i18n}>
      <main className="p-4">
        <PriceCheck
          data={data}
          manualFx
          busy={false}
          failed={failed}
          onRefresh={() => setFailed(true)}
        />
      </main>
    </I18nProvider>
  );
}
