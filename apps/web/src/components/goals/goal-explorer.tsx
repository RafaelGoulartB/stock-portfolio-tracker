import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import type { Currency, GoalSettingsInput } from "@portifolio-tracker/shared";
import { type ReactNode, useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DepositTrial } from "./deposit-trial";
import type { GoalProjection } from "./types";
import { WithdrawalTrial } from "./withdrawal-trial";

type Props = {
  children: ReactNode;
  projection: GoalProjection;
  goal: GoalSettingsInput;
  currency: Currency;
  currentValue: string;
  currentMonth: string;
  monthly: string;
};

export function GoalExplorer({
  children,
  projection,
  goal,
  currency,
  currentValue,
  currentMonth,
  monthly,
}: Props) {
  const [tab, setTab] = useState("projection");
  // Preserve both scratchpads while switching tabs. Only run the active trial.
  return (
    <Tabs value={tab} onValueChange={setTab} className="min-w-0 gap-3">
      <TabsList
        aria-label={t({ id: "trials.label", message: "Explore the goal" })}
        className="max-w-full [&_button]:px-2 [&_button]:text-xs sm:[&_button]:px-3 sm:[&_button]:text-sm"
      >
        <TabsTrigger value="projection">
          <Trans id="goals.projectionTitle">Projection</Trans>
        </TabsTrigger>
        <TabsTrigger value="deposit">
          <Trans id="trials.deposit">Contributions</Trans>
        </TabsTrigger>
        <TabsTrigger value="withdraw">
          <Trans id="trials.withdraw">Withdrawals</Trans>
        </TabsTrigger>
      </TabsList>
      <TabsContent value="projection" className="min-w-0">
        {children}
      </TabsContent>
      <TabsContent
        value="deposit"
        forceMount
        hidden={tab !== "deposit"}
        className="min-w-0 data-[state=inactive]:hidden"
      >
        <DepositTrial
          active={tab === "deposit"}
          {...{
            currency,
            currentValue,
            projection,
            currentMonth,
            goal,
            monthly,
          }}
        />
      </TabsContent>
      <TabsContent
        value="withdraw"
        forceMount
        hidden={tab !== "withdraw"}
        className="min-w-0 data-[state=inactive]:hidden"
      >
        <WithdrawalTrial
          active={tab === "withdraw"}
          currency={currency}
          currentValue={currentValue}
          target={projection.targetValue}
          initialWithdrawal={projection.targetMonthlyWithdrawal}
          initialReturn={goal.conservativeReturn}
        />
      </TabsContent>
    </Tabs>
  );
}
