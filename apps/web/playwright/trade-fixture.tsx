import { I18nProvider } from "@lingui/react";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { TradeComparison } from "@/components/allocation/trade-comparison";
import type { AllocationData } from "@/components/contribute/use-contribution-plan";
import { type AppLocale, activateLocale, i18n } from "@/i18n";

const base = {
  assetClass: "stock_br",
  currency: "BRL",
  displayCurrency: "BRL",
  hasPosition: true,
  executionPrice: "50",
  marketPrice: "50",
  executionFxApplied: false,
  plan: { pause: null },
  reviews: [],
};
const data = {
  rows: [
    {
      ...base,
      ticker: "DEMO3",
      targetWeight: "0.50",
      quantity: "10",
      marketValue: "500",
      reviews: [{ period: "2026Q1", notes: "Compare cash flow" }],
    },
    {
      ...base,
      ticker: "FUND11",
      assetClass: "etf",
      targetWeight: "0.30",
      quantity: "6",
      marketValue: "300",
    },
    {
      ...base,
      ticker: "CASH",
      assetClass: "cash",
      targetWeight: "0.20",
      quantity: "1",
      marketValue: "200",
    },
  ],
  summary: { displayCurrency: "BRL" },
  fx: { usdBrlRate: "5" },
} as unknown as AllocationData;

export function TradeFixture({ locale = "en" }: { locale?: AppLocale }) {
  const [ready, setReady] = useState(false);
  const [router] = useState(() =>
    createRouter({
      routeTree: createRootRoute({
        component: () => <TradeComparison data={data} row={data.rows[0]} />,
      }),
      history: createMemoryHistory({ initialEntries: ["/"] }),
    }),
  );
  useEffect(() => {
    void activateLocale(locale).then(() => setReady(true));
  }, [locale]);
  return ready ? (
    <I18nProvider i18n={i18n}>
      <RouterProvider router={router} />
    </I18nProvider>
  ) : null;
}
