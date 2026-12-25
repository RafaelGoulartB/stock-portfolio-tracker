import { t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import {
  CASH_TICKER,
  CONTRIBUTION_POLICY,
  type Currency,
} from "@portifolio-tracker/shared";
import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { TargetsEditorButton } from "@/components/allocation/targets-editor";
import { ContributionChecklist } from "@/components/contribute/checklist";
import {
  type ContributionDraft,
  useContributionDraft,
} from "@/components/contribute/draft";
import { fillPercent, OrderList } from "@/components/contribute/order-list";
import { PlanSummary } from "@/components/contribute/plan-summary";
import { LeftOut, OnHoldCard } from "@/components/contribute/skipped-list";
import {
  ALL_ORDERS,
  useContributionPlan,
} from "@/components/contribute/use-contribution-plan";
import {
  ErrorCard,
  PerformanceSkeleton,
} from "@/components/performance/performance-primitives";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { usePortfolioQueryInput } from "@/lib/allocation-query";
import { trpc } from "@/lib/api";
import { formatMoney, formatWeightPrecise } from "@/lib/format";
import { ledgerToday } from "@/lib/ledger-day";
import { formatDecimalInput, parseMoneyInput } from "@/lib/numeric-input";
import { prefetchPortfolio, trpcQueryUtils } from "@/lib/route-prefetch";
import { queryErrorMessage } from "@/lib/trpcErrors";

export const Route = createFileRoute("/_app/contribute")({
  // The overview hands over the amount typed there, as a plain decimal.
  validateSearch: (search: Record<string, unknown>): { amount?: string } =>
    /^\d{1,12}(\.\d{1,8})?$/.test(String(search.amount ?? ""))
      ? { amount: String(search.amount) }
      : {},
  loader: ({ preload }) =>
    prefetchPortfolio(preload, (input) => [
      trpcQueryUtils.allocation.list.prefetch(input),
      trpcQueryUtils.goals.overview.prefetch(input),
    ]),
  component: ContributePage,
});

const ORDER_LIMITS = [3, CONTRIBUTION_POLICY.maxOrders, 8, ALL_ORDERS] as const;
/** How fast a missing reserve is refilled, as a share of the contribution. */
const RESERVE_SPEEDS = ["0", CONTRIBUTION_POLICY.reserveShare, "1"] as const;

function ContributePage() {
  const { user } = Route.useRouteContext();
  const input = usePortfolioQueryInput();
  const utils = trpc.useUtils();
  const allocation = trpc.allocation.list.useQuery(input);
  const [draft, setDraft] = useContributionDraft(user.id);
  const data = allocation.data;

  return (
    <div className="space-y-5">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">
          <Trans id="contribute.title">Contribute</Trans>
        </h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          <Trans id="contribute.subtitle">
            Type how much you are investing and see what to buy. The money goes
            to the assets furthest below your targets.
          </Trans>
        </p>
      </header>

      {draft ? (
        <ContributionChecklist
          draft={draft}
          cashValue={
            data?.rows.find((row) => row.ticker === CASH_TICKER)?.marketValue ??
            null
          }
          queryInput={input}
          onChange={setDraft}
          onClose={() => setDraft(null)}
        />
      ) : allocation.isPending ? (
        <PerformanceSkeleton />
      ) : allocation.error ? (
        <ErrorCard>{queryErrorMessage(allocation.error)}</ErrorCard>
      ) : data ? (
        <Planner
          data={data}
          onRefresh={() => utils.allocation.list.invalidate()}
          onStart={(next) =>
            setDraft({ ...next, userId: user.id, createdAt: ledgerToday() })
          }
        />
      ) : null}
    </div>
  );
}

function Planner({
  data,
  onRefresh,
  onStart,
}: {
  data: NonNullable<Parameters<typeof useContributionPlan>[0]>;
  onRefresh: () => Promise<void>;
  onStart: (draft: Omit<ContributionDraft, "userId" | "createdAt">) => void;
}) {
  const { i18n } = useLingui();
  const input = usePortfolioQueryInput();
  const goals = trpc.goals.overview.useQuery(input);
  const currency: Currency = data.summary.displayCurrency;
  const search = Route.useSearch();
  const [amountText, setAmountText] = useState(() =>
    search.amount ? formatDecimalInput(search.amount, i18n.locale) : "",
  );
  const [maxOrders, setMaxOrders] = useState<number>(
    CONTRIBUTION_POLICY.maxOrders,
  );
  const [reserveShare, setReserveShare] = useState<string>(
    CONTRIBUTION_POLICY.reserveShare,
  );
  const [included, setIncluded] = useState<ReadonlySet<string>>(new Set());
  const amount = parseMoneyInput(amountText) ?? "0";
  const plan = useContributionPlan(data, {
    amount,
    maxOrders,
    reserveShare,
    included,
  });
  const rowByTicker = useMemo(
    () => new Map(data.rows.map((row) => [row.ticker, row])),
    [data.rows],
  );
  const onHold = useMemo(
    () =>
      data.rows
        .filter((row) => row.plan.pause !== null && row.plan.status === "below")
        .sort((a, b) => Number(a.plan.fill ?? 0) - Number(b.plan.fill ?? 0)),
    [data.rows],
  );
  const planned = Number(goals.data?.plannedMonthlyContribution ?? 0);
  const done = Number(goals.data?.contributions.months.at(-1)?.amount ?? 0);
  const remaining = planned - done;
  const hasTargets = Number(data.summary.totalTargetWeight) > 0;
  const incomplete =
    hasTargets && data.summary.totalTargetWeight !== "1.00000000";
  const reserveMissing =
    data.reserve !== null && Number(data.reserve.missing) > 0;
  const surplus =
    data.reserve !== null && Number(data.reserve.surplus) > 0
      ? data.reserve.surplus
      : null;

  function toggle(ticker: string) {
    setIncluded((current) => {
      const next = new Set(current);
      if (!next.delete(ticker)) next.add(ticker);
      return next;
    });
  }

  function start() {
    if (!plan) return;
    const reserve = Number(plan.reserve) > 0 ? plan.reserve : null;

    onStart({
      displayCurrency: currency,
      amount,
      orders: plan.orders.flatMap((order) => {
        const row = rowByTicker.get(order.ticker);
        if (!row) return [];

        return [
          {
            ticker: order.ticker,
            assetClass: row.assetClass,
            currency: order.currency,
            amount: order.amount,
            units: order.units,
            price: row.marketPrice,
            reason: i18n._(
              t({
                id: "contribute.tradeNote",
                message: `Planned contribution: from ${fillPercent(order.fillBefore)} to ${fillPercent(order.fillAfter)} of the target.`,
              }),
            ),
            status: "pending" as const,
          },
        ];
      }),
      reserve: reserve ? { amount: reserve, status: "pending" } : null,
    });
  }

  const editor = (
    <TargetsEditorButton
      rows={data.rows}
      displayCurrency={currency}
      usdBrlRate={data.fx.usdBrlRate}
      reserve={
        data.reserve === null
          ? null
          : data.reserve.kind === "amount"
            ? { kind: "amount", amount: data.reserve.goal }
            : { kind: "percent", percent: data.reserve.share }
      }
      onSaved={onRefresh}
    />
  );

  if (!hasTargets) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-4 py-12 text-center">
          <div className="max-w-md space-y-1">
            <h2 className="font-medium">
              <Trans id="contribute.noTargetsTitle">
                Say what you want to own first
              </Trans>
            </h2>
            <p className="text-sm text-muted-foreground">
              <Trans id="contribute.noTargetsBody">
                Give each asset a target share. From then on every contribution
                is split for you.
              </Trans>
            </p>
          </div>
          {editor}
        </CardContent>
      </Card>
    );
  }

  return (
    <>
      {incomplete || data.reserve === null ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-5 py-3 text-sm">
          <p className="min-w-0 flex-1 basis-72 text-muted-foreground">
            {incomplete ? (
              <Trans id="contribute.targetsIncomplete">
                Your targets add up to{" "}
                {formatWeightPrecise(data.summary.totalTargetWeight)}, so they
                are read as proportions of the invested money.
              </Trans>
            ) : null}{" "}
            {data.reserve === null ? (
              <Trans id="contribute.reserveUnset">
                You have not said how much to keep in cash, so nothing is set
                aside for it.
              </Trans>
            ) : null}
          </p>
          {editor}
        </div>
      ) : null}

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_19rem]">
        <div className="space-y-5">
          <Card>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="contribute-amount">
                  <Trans id="contribute.amount">
                    How much are you investing?
                  </Trans>
                </Label>
                <div className="relative">
                  <span className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-xl text-muted-foreground">
                    {currency === "BRL" ? "R$" : "$"}
                  </span>
                  <Input
                    id="contribute-amount"
                    value={amountText}
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder={i18n._(
                      t({
                        id: "contribute.amountPlaceholder",
                        message: "5,000",
                      }),
                    )}
                    aria-invalid={
                      amountText !== "" && parseMoneyInput(amountText) === null
                    }
                    className="h-14 pl-14 text-2xl font-semibold tabular-nums md:text-2xl"
                    onChange={(event) => setAmountText(event.target.value)}
                  />
                </div>
                {remaining > 0 || surplus !== null ? (
                  <div className="flex flex-wrap gap-2">
                    {remaining > 0 ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          setAmountText(
                            formatDecimalInput(
                              remaining.toFixed(2),
                              i18n.locale,
                            ),
                          )
                        }
                      >
                        <Trans id="contribute.usePlanned">
                          Left of this month&apos;s plan:{" "}
                          {formatMoney(remaining.toFixed(2), currency)}
                        </Trans>
                      </Button>
                    ) : null}
                    {surplus !== null ? (
                      <p className="self-center text-xs text-muted-foreground">
                        <Trans id="contribute.surplus">
                          You also hold {formatMoney(surplus, currency)} in cash
                          above your reserve goal.
                        </Trans>
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-x-6 gap-y-3">
                <div className="space-y-1.5">
                  <p
                    id="contribute-orders"
                    className="text-xs text-muted-foreground"
                  >
                    <Trans id="contribute.maxOrders">Orders, at most</Trans>
                  </p>
                  <ToggleGroup
                    type="single"
                    variant="outline"
                    size="sm"
                    value={String(maxOrders)}
                    aria-labelledby="contribute-orders"
                    onValueChange={(value) => {
                      if (value) setMaxOrders(Number(value));
                    }}
                  >
                    {ORDER_LIMITS.map((limit) => (
                      <ToggleGroupItem
                        key={limit}
                        value={String(limit)}
                        className="flex-none px-3"
                      >
                        {limit === ALL_ORDERS ? (
                          <Trans id="contribute.allOrders">All</Trans>
                        ) : (
                          limit
                        )}
                      </ToggleGroupItem>
                    ))}
                  </ToggleGroup>
                </div>
                {reserveMissing && data.reserve ? (
                  <div className="space-y-1.5">
                    <p
                      id="contribute-reserve"
                      className="text-xs text-muted-foreground"
                    >
                      <Trans id="contribute.reserveSpeed">
                        Refill the reserve (
                        {formatMoney(data.reserve.missing, currency)} missing)
                      </Trans>
                    </p>
                    <ToggleGroup
                      type="single"
                      variant="outline"
                      size="sm"
                      value={reserveShare}
                      aria-labelledby="contribute-reserve"
                      onValueChange={(value) => {
                        if (value) setReserveShare(value);
                      }}
                    >
                      {RESERVE_SPEEDS.map((speed) => (
                        <ToggleGroupItem
                          key={speed}
                          value={speed}
                          className="flex-none px-3"
                        >
                          {speed === "0" ? (
                            <Trans id="contribute.reserveNow">Not now</Trans>
                          ) : speed === "1" ? (
                            <Trans id="contribute.reserveFirst">First</Trans>
                          ) : (
                            <Trans id="contribute.reserveUpTo">
                              Up to {fillPercent(speed)}
                            </Trans>
                          )}
                        </ToggleGroupItem>
                      ))}
                    </ToggleGroup>
                  </div>
                ) : null}
              </div>
            </CardContent>
          </Card>

          {plan ? (
            <Card>
              <CardHeader>
                <CardTitle>
                  <h2>
                    <Trans id="contribute.ordersTitle">What to buy</Trans>
                  </h2>
                </CardTitle>
              </CardHeader>
              <CardContent>
                {plan.orders.length === 0 && Number(plan.reserve) === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    {Number(plan.undeployed) > 0 ? (
                      <Trans id="contribute.nothingEligible">
                        Every asset with a target is on hold or without a price.
                        Include one below, or keep the money in cash for now.
                      </Trans>
                    ) : (
                      <Trans id="contribute.tooSmall">
                        This amount does not buy a whole share of the assets
                        furthest from their target. Add it to the next one.
                      </Trans>
                    )}
                  </p>
                ) : (
                  <OrderList
                    plan={plan}
                    rowByTicker={rowByTicker}
                    displayCurrency={currency}
                    reserveGoal={data.reserve?.goal ?? null}
                  />
                )}
                {Number(plan.change) >= 0.01 && plan.orders.length > 0 ? (
                  <p className="mt-4 text-xs text-muted-foreground">
                    <Trans id="contribute.change">
                      {formatMoney(plan.change, currency)} do not complete
                      another share and stay in cash.
                    </Trans>
                  </p>
                ) : null}
              </CardContent>
            </Card>
          ) : null}

          <OnHoldCard rows={onHold} included={included} onToggle={toggle} />
          {plan ? <LeftOut plan={plan} /> : null}
        </div>

        {plan ? (
          <PlanSummary
            plan={plan}
            fx={data.fx}
            displayCurrency={currency}
            onStart={start}
          />
        ) : (
          <p className="rounded-xl border border-dashed px-5 py-8 text-center text-sm text-muted-foreground">
            <Trans id="contribute.waiting">
              Type an amount to see the split.
            </Trans>
          </p>
        )}
      </div>
    </>
  );
}
