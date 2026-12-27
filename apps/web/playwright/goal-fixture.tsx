import { I18nProvider } from "@lingui/react";
import {
  DEFAULT_GOAL_RATES,
  type GoalSettingsInput,
} from "@portifolio-tracker/shared";
import { useEffect, useState } from "react";
import { GoalExplorer } from "@/components/goals/goal-explorer";
import { ProjectionCard } from "@/components/goals/projection-card";
import { type AppLocale, activateLocale, i18n } from "@/i18n";
import { projectGoal } from "../../api/src/domain/goals";

export function GoalFixture({
  locale = "en",
  loss = false,
  summary = false,
}: {
  locale?: AppLocale;
  loss?: boolean;
  summary?: boolean;
}) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    void activateLocale(locale).then(() => setReady(true));
  }, [locale]);
  if (!ready) return null;
  const goal: GoalSettingsInput = {
    ...DEFAULT_GOAL_RATES,
    currency: locale === "en" ? "USD" : "BRL",
    targetKind: "income",
    targetAmount: "6000",
    targetMonth: "2046-12",
    monthlyContribution: "5000",
    ...(loss
      ? {
          targetKind: "value" as const,
          targetAmount: "100",
          targetMonth: "2027-12",
          monthlyContribution: "0",
          conservativeReturn: "-0.12",
          baseReturn: "0",
        }
      : {}),
  };
  const currentMonth = "2026-12";
  const currentValue = loss ? "100" : "108571.42";
  const projection = projectGoal({
    currentMonth,
    currentValue,
    monthlyContribution: goal.monthlyContribution,
    targetValue: loss ? "100" : "1800000",
    targetMonth: goal.targetMonth,
    withdrawalRate: goal.withdrawalRate,
    scenarios: [
      { scenario: "conservative", annualReturn: goal.conservativeReturn },
      { scenario: "base", annualReturn: goal.baseReturn },
      { scenario: "optimistic", annualReturn: goal.optimisticReturn },
    ],
  });
  return (
    <I18nProvider i18n={i18n}>
      <main className="p-4">
        <GoalExplorer
          currency={goal.currency}
          currentMonth={currentMonth}
          currentValue={currentValue}
          monthly={goal.monthlyContribution}
          goal={goal}
          projection={projection}
        >
          {summary ? (
            <ProjectionCard
              overview={{
                projection,
                goal,
                displayCurrency: goal.currency,
                plannedMonthlyContribution: goal.monthlyContribution,
                contributions: { currentMonthKey: currentMonth },
              }}
            />
          ) : (
            <p>Saved projection</p>
          )}
        </GoalExplorer>
      </main>
    </I18nProvider>
  );
}
