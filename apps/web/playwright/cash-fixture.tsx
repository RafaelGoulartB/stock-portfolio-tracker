import { I18nProvider } from "@lingui/react";
import { useEffect, useState } from "react";
import { CashReuse } from "@/components/contribute/cash-reuse";
import {
  type AllocationData,
  buildContributionPlan,
  type CashChoice,
  readCashChoice,
} from "@/components/contribute/use-contribution-plan";
import { type AppLocale, activateLocale, i18n } from "@/i18n";

const base = {
  marketValue: "500",
  currency: "BRL",
  hasPosition: true,
  executionFxApplied: false,
  plan: { pause: null },
};
const data = {
  rows: [
    {
      ...base,
      ticker: "ALFA3",
      assetClass: "stock_br",
      targetWeight: "0.80",
      marketPrice: "10",
      executionPrice: "10",
    },
    {
      ...base,
      ticker: "CASH",
      assetClass: "cash",
      targetWeight: "0.20",
      marketPrice: null,
      executionPrice: null,
    },
  ],
  summary: { displayCurrency: "BRL" },
  cashBalanceBrl: "500",
  fx: { usdBrlRate: null },
} as unknown as AllocationData;

export function CashFixture({ locale = "en" }: { locale?: AppLocale }) {
  const [ready, setReady] = useState(false);
  const [choice, setChoice] = useState<CashChoice | null>(null);
  useEffect(() => {
    void activateLocale(locale).then(() => setReady(true));
  }, [locale]);
  if (!ready) return null;
  const { reuseCash, issue } = readCashChoice(data, choice);
  const plan = buildContributionPlan(data, {
    reuseCash,
    amount: "100",
    maxOrders: 5,
    ignoreCash: false,
    included: new Set(),
  });
  return (
    <I18nProvider i18n={i18n}>
      <main className="p-10">
        <CashReuse
          plan={plan}
          currency="BRL"
          balance="500"
          choice={choice}
          onChange={setChoice}
          issue={issue}
        />
        <output>{plan.cashUsed}</output>
      </main>
    </I18nProvider>
  );
}
