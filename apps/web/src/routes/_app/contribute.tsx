import { t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import {
  CASH_TICKER,
  CONTRIBUTION_POLICY,
  type Currency,
  nonNegativeDecimal,
  positiveDecimal,
  unpricedHolding,
} from "@portifolio-tracker/shared";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import {
  TargetsEditorButton,
  TargetsNotice,
} from "@/components/allocation/targets-editor";
import { ContributionChecklist } from "@/components/contribute/checklist";
import { ConversionCost } from "@/components/contribute/conversion-cost";
import {
  type ContributionDraft,
  newId,
  useContributionDraft,
} from "@/components/contribute/draft";
import { fillPercent, OrderList } from "@/components/contribute/order-list";
import { PlanMix } from "@/components/contribute/plan-mix";
import { PlanSummary } from "@/components/contribute/plan-summary";
import { PriceCheck } from "@/components/contribute/price-check";
import {
  PurchaseLimit,
  purchaseCount,
} from "@/components/contribute/purchase-limit";
import { LeftOut, OnHoldCard } from "@/components/contribute/skipped-list";
import {
  ALL_ORDERS,
  cashAboveTarget,
  hasAssignedTargets,
  includedTickers,
  onHoldRows,
  type PauseReview,
  pauseKey,
  useContributionPlan,
  withExecutionCost,
} from "@/components/contribute/use-contribution-plan";
import { StatementDialog } from "@/components/goals/statement-dialog";
import {
  ErrorCard,
  PerformanceSkeleton,
} from "@/components/performance/performance-primitives";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { usePortfolioQueryInput } from "@/lib/allocation-query";
import { trpc } from "@/lib/api";
import { formatMoney } from "@/lib/format";
import { ledgerToday } from "@/lib/ledger-day";
import {
  formatMoneyInput,
  parseMoneyInput,
  parsePercentInput,
} from "@/lib/numeric-input";
import { prefetchPortfolio, trpcQueryUtils } from "@/lib/route-prefetch";
import { queryErrorMessage } from "@/lib/trpcErrors";
import { useRefreshQuotes } from "@/lib/use-refresh-quotes";

export const Route = createFileRoute("/_app/contribute")({
  // The overview hands over the amount typed there, as a plain decimal.
  validateSearch: (
    search: Record<string, unknown>,
  ): { amount?: string; currency?: Currency } =>
    /^\d{1,12}(\.\d{1,2})?$/.test(String(search.amount ?? ""))
      ? {
          amount: String(search.amount),
          currency:
            search.currency === "USD" || search.currency === "BRL"
              ? search.currency
              : undefined,
        }
      : {},
  loader: ({ preload }) =>
    prefetchPortfolio(preload, (input) => [
      trpcQueryUtils.allocation.list.prefetch(input),
      trpcQueryUtils.goals.overview.prefetch(input),
    ]),
  component: ContributePage,
});

const ORDER_LIMITS = [
  1,
  3,
  CONTRIBUTION_POLICY.maxOrders,
  8,
  ALL_ORDERS,
] as const;

function ContributePage() {
  const { user } = Route.useRouteContext();
  const navigate = Route.useNavigate();
  const input = usePortfolioQueryInput();
  const utils = trpc.useUtils();
  const allocation = trpc.allocation.list.useQuery(input);
  const { draft, store, setStatus, isPending, temporary } =
    useContributionDraft(user.id);
  const replaceDraft = (next: ContributionDraft | null) => {
    if (store(next)) return true;
    toast.info(
      t({
        id: "contribute.draftChanged",
        message:
          "The checklist changed in another tab. Check the latest version before continuing.",
      }),
    );
    return false;
  };
  const data = allocation.data;
  const refresh = () => utils.allocation.list.invalidate();

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">
            <Trans id="contribute.title">Contribute</Trans>
          </h1>
          <p className="max-w-2xl text-sm text-muted-foreground">
            <Trans id="contribute.subtitleV6">
              Start with what is furthest below target, including cash. Check
              the split before placing any orders.
            </Trans>
          </p>
        </div>
        {draft || !data || !hasAssignedTargets(data) ? null : (
          <TargetsEditorButton data={data} onSaved={refresh} />
        )}
      </header>

      {draft && temporary ? (
        <p
          role="alert"
          className="rounded-lg border border-caution/50 p-3 text-sm"
        >
          <Trans id="contribute.draftTemporary">
            This browser could not save the checklist. Keep this tab open until
            you finish. Confirmed trades and cash movements remain in your
            account.
          </Trans>
        </p>
      ) : null}
      {draft ? (
        <ContributionChecklist
          key={draft.cash?.id ?? draft.orders[0]?.id}
          draft={draft}
          queryInput={input}
          isPending={isPending}
          onStatus={setStatus}
          onClose={() => replaceDraft(null)}
        />
      ) : allocation.isPending ? (
        <PerformanceSkeleton />
      ) : allocation.error ? (
        <ErrorCard>{queryErrorMessage(allocation.error)}</ErrorCard>
      ) : data ? (
        <Planner
          key={data.summary.displayCurrency}
          data={data}
          fetching={allocation.isFetching}
          onRefresh={refresh}
          onStart={(next) => {
            if (!replaceDraft({ ...next, createdAt: ledgerToday() })) return;
            // Finishing this checklist should not preload the same deposit again.
            void navigate({ search: {}, replace: true });
          }}
        />
      ) : null}
    </div>
  );
}

function Planner({
  data: book,
  fetching,
  onRefresh,
  onStart,
}: {
  data: NonNullable<Parameters<typeof useContributionPlan>[0]>;
  fetching: boolean;
  onRefresh: () => Promise<void>;
  onStart: (draft: Omit<ContributionDraft, "createdAt">) => void;
}) {
  const { i18n } = useLingui();
  const input = usePortfolioQueryInput();
  const goals = trpc.goals.overview.useQuery(input);
  const { refreshQuotes, isRefreshingQuotes, refreshFailed } =
    useRefreshQuotes(input);
  const updatingPrices = fetching || isRefreshingQuotes;
  const currency: Currency = book.summary.displayCurrency;
  const [conversion, setConversion] = useState("");
  const showConversion =
    currency === "BRL" &&
    !!book.fx.usdBrlRate &&
    book.rows.some(
      (row) => row.executionFxApplied && Number(row.targetWeight) > 0,
    );
  const custom = showConversion && conversion.trim() !== "";
  const parsedCost = custom
    ? nonNegativeDecimal.safeParse(parsePercentInput(conversion)).data
    : undefined;
  const data = useMemo(
    () => withExecutionCost(book, parsedCost),
    [book, parsedCost],
  );
  const invalidCost =
    custom &&
    (parsedCost === undefined ||
      !positiveDecimal.safeParse(data.fx.executionUsdBrlRate).success);
  const search = Route.useSearch();
  const [amountText, setAmountText] = useState(() =>
    search.amount && (!search.currency || search.currency === currency)
      ? formatMoneyInput(search.amount, i18n.locale)
      : "",
  );
  const [maxOrders, setMaxOrders] = useState<number>(
    CONTRIBUTION_POLICY.maxOrders,
  );
  // Chosen for one contribution and never remembered, so cash cannot stay
  // left out without anyone noticing.
  const [enforceOrderLimit, setEnforceOrderLimit] = useState(false);
  const [ignoreCash, setIgnoreCash] = useState(false);
  const [reviews, setReviews] = useState<ReadonlyMap<string, PauseReview>>(
    new Map(),
  );
  const included = useMemo(
    () => includedTickers(data.rows, reviews),
    [data.rows, reviews],
  );
  const [reuseText, setReuseText] = useState<string | null>(null);
  const limit =
    reuseText === null ? null : parseMoneyInput(reuseText, currency);
  const reuseCash =
    limit && /^\d{1,14}(\.\d{1,2})?$/.test(limit) && Number(limit) > 0
      ? limit
      : undefined;
  function changeReuse(value: string | null) {
    setReuseText(value);
    setReviews(new Map());
  }
  function changeAmount(value: string) {
    setAmountText(value);
    setReuseText(null);
    setIgnoreCash(false);
    setReviews(new Map());
  }
  const parsed = parseMoneyInput(amountText, currency);
  const valid =
    parsed !== null &&
    /^\d{1,12}(\.\d{1,2})?$/.test(parsed) &&
    Number(parsed) > 0;
  const amount = valid ? parsed : "0";
  const options = { amount, reuseCash, maxOrders, ignoreCash, included };
  const flexible = useContributionPlan(invalidCost ? undefined : data, options);
  const compare =
    flexible &&
    maxOrders !== ALL_ORDERS &&
    (enforceOrderLimit || purchaseCount(flexible) > maxOrders);
  const limited = useContributionPlan(compare ? data : undefined, {
    ...options,
    enforceOrderLimit: true,
  });
  const plan = enforceOrderLimit && limited ? limited : flexible;
  const rowByTicker = useMemo(
    () => new Map(data.rows.map((row) => [row.ticker, row])),
    [data.rows],
  );
  const onHold = useMemo(
    () =>
      onHoldRows(data, {
        amount,
        maxOrders,
        enforceOrderLimit,
        ignoreCash,
        included,
        reuseCash,
      }),
    [
      data,
      amount,
      maxOrders,
      enforceOrderLimit,
      ignoreCash,
      included,
      reuseCash,
    ],
  );
  const remaining = goals.isError
    ? null
    : (goals.data?.remainingMonthlyContribution ?? null);
  const history = goals.data?.contributions;
  const withinBudget =
    remaining !== null && valid && Number(amount) <= Number(remaining);
  const hasTargets = hasAssignedTargets(data);
  const cash = rowByTicker.get(CASH_TICKER);
  const unpriced =
    plan?.unpriced ??
    data.rows.filter(unpricedHolding).map((row) => row.ticker);
  const surplus = useMemo(
    () => (!plan && !unpriced.length ? cashAboveTarget(data) : null),
    [plan, data, unpriced.length],
  );
  const canReuse = plan && Number(plan.cashAvailable) > 0 && !ignoreCash;
  const invalidLimit = !!canReuse && reuseText !== null && !reuseCash;

  function reviewPause(row: (typeof data.rows)[number], note: string | null) {
    setReviews((current) => {
      const next = new Map(current);
      if (!note) next.delete(row.ticker);
      else next.set(row.ticker, { key: pauseKey(row), note });
      return next;
    });
  }

  function start() {
    if (
      !plan ||
      plan.unpriced.length ||
      invalidLimit ||
      invalidCost ||
      updatingPrices
    )
      return;
    const debit = Number(plan.cashUsed) > 0;

    onStart({
      displayCurrency: currency,
      amount,
      orders: plan.orders.flatMap((order) => {
        const row = rowByTicker.get(order.ticker);
        if (!row || order.ticker === CASH_TICKER) return [];
        const note = included.has(row.ticker)
          ? reviews.get(row.ticker)?.note
          : undefined;

        return [
          {
            id: newId(),
            ticker: order.ticker,
            assetClass: row.assetClass,
            currency: order.currency,
            amount: order.amount,
            units: order.units,
            price: row.marketPrice,
            quoteObservation: row.quoteObservation,
            plannedUsdBrlRate: row.executionFxApplied
              ? (data.fx.executionUsdBrlRate ?? undefined)
              : undefined,
            reviewedPause: !!note,
            reason: note
              ? i18n._(
                  t({
                    id: "contribute.exceptionNote",
                    message: `Reviewed exception · ${note}`,
                  }),
                )
              : i18n._(
                  t({
                    id: "contribute.tradeNoteV6",
                    message: `Planned contribution. Target fill before allocation ${fillPercent(order.fillAtDeposit)}, after the plan ${fillPercent(order.fillAfter)}.`,
                  }),
                ),
            status: "pending" as const,
          },
        ];
      }),
      cash:
        (debit || Number(plan.cashTotal) > 0) && !ignoreCash
          ? {
              id: newId(),
              amount: debit ? plan.cashUsed : plan.cashTotal,
              status: "pending",
              expectedBalanceBrl: debit ? data.cashBalanceBrl : undefined,
              usdBrlRate: data.fx.usdBrlRate ?? undefined,
            }
          : null,
    });
  }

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
          <TargetsEditorButton data={data} onSaved={onRefresh} />
        </CardContent>
      </Card>
    );
  }

  return (
    <>
      <TargetsNotice data={data} />

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_19rem] lg:grid-rows-[auto_1fr]">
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
                    aria-invalid={amountText !== "" && !valid}
                    className="h-14 pl-14 text-2xl font-semibold tabular-nums md:text-2xl"
                    onChange={(event) => changeAmount(event.target.value)}
                  />
                </div>
                {amountText !== "" && !valid ? (
                  <p role="alert" className="text-xs text-destructive">
                    <Trans id="contribute.invalidCurrencyAmount">
                      Enter a positive amount in {currency} with up to two
                      decimal places.
                    </Trans>
                  </p>
                ) : null}
                {Number(remaining) > 0 || surplus !== null ? (
                  <div className="flex flex-wrap gap-2">
                    {remaining && Number(remaining) > 0 ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-auto max-w-full whitespace-normal text-left"
                        onClick={() =>
                          changeAmount(formatMoneyInput(remaining, i18n.locale))
                        }
                      >
                        <Trans id="contribute.useBudget">
                          Use the estimated {formatMoney(remaining, currency)}{" "}
                          left this month
                        </Trans>
                      </Button>
                    ) : null}
                    {surplus !== null ? (
                      <p className="self-center text-xs text-muted-foreground">
                        <Trans id="contribute.surplusV5">
                          You also hold {formatMoney(surplus, currency)} in cash
                          above its target.
                        </Trans>
                      </p>
                    ) : null}
                  </div>
                ) : null}
                {history?.currentMonthIncomplete ||
                goals.data?.budget?.amount === null ? (
                  <p role="status" className="text-xs text-muted-foreground">
                    <Trans id="contribute.incomplete">
                      Missing FX rates make this month incomplete. Enter an
                      amount you can afford.
                    </Trans>
                  </p>
                ) : remaining !== null && valid && !withinBudget ? (
                  <p role="status" className="text-sm text-caution">
                    <Trans id="contribute.overPlan">
                      This exceeds the remaining monthly plan. Check your
                      expenses and reserve before using extra money.
                    </Trans>
                  </p>
                ) : history?.currentMonthEstimated ||
                  goals.data?.budget?.estimated ? (
                  <p className="text-xs text-muted-foreground">
                    <Trans id="contribute.estimatedRate">
                      Some entries this month use today’s exchange rate.
                    </Trans>
                  </p>
                ) : (
                    goals.data?.budget?.amount ?? history?.currentMonth
                  )?.startsWith("-") && remaining ? (
                  <p className="text-xs text-muted-foreground">
                    <Trans id="contribute.negativeMonth">
                      Net withdrawals do not increase your monthly savings plan.
                    </Trans>
                  </p>
                ) : null}
                {goals.data && !goals.isError ? (
                  <StatementDialog overview={goals.data} compact />
                ) : null}
              </div>
              {canReuse ? (
                <div className="space-y-2 rounded-lg border px-3 py-3">
                  <div className="flex items-start gap-2">
                    <Checkbox
                      id="contribute-reuse"
                      className="mt-0.5"
                      checked={reuseText !== null}
                      onCheckedChange={(checked) =>
                        changeReuse(
                          checked === true
                            ? formatMoneyInput(plan.cashAvailable, i18n.locale)
                            : null,
                        )
                      }
                    />
                    <Label
                      htmlFor="contribute-reuse"
                      className="text-sm leading-5"
                    >
                      <Trans id="contribute.reuse">
                        Use part of the{" "}
                        {formatMoney(plan.cashAvailable, currency)} above the
                        cash target
                      </Trans>
                    </Label>
                  </div>
                  <p className="pl-6 text-xs text-muted-foreground">
                    <Trans id="contribute.reuseHint">
                      Calculated after this deposit. Leave emergency funds and
                      upcoming expenses untouched.
                    </Trans>
                  </p>
                  {reuseText !== null ? (
                    <div className="space-y-2 pl-6">
                      <Label htmlFor="reuse-limit" className="text-xs">
                        <Trans id="contribute.limit">
                          Maximum to use in {currency}
                        </Trans>
                      </Label>
                      <Input
                        id="reuse-limit"
                        className="max-w-48 tabular-nums"
                        autoComplete="off"
                        inputMode="decimal"
                        value={reuseText}
                        aria-invalid={invalidLimit}
                        onChange={(e) => changeReuse(e.target.value)}
                      />
                      {invalidLimit ? (
                        <p role="alert" className="text-xs text-destructive">
                          <Trans id="contribute.invalidCurrencyAmount">
                            Enter a positive amount in {currency} with up to two
                            decimal places.
                          </Trans>
                        </p>
                      ) : (
                        <p
                          className="text-xs text-muted-foreground"
                          aria-live="polite"
                        >
                          <Trans id="contribute.needed">
                            Only {formatMoney(plan.cashUsed, currency)} of
                            existing cash is needed for these orders. Nothing is
                            withdrawn here.
                          </Trans>
                        </p>
                      )}
                    </div>
                  ) : null}
                </div>
              ) : null}
              <details>
                <summary className="cursor-pointer rounded-sm text-sm text-muted-foreground focus-visible:outline-ring">
                  {ignoreCash ? (
                    <Trans id="contribute.customCash">
                      Cash target skipped this time
                    </Trans>
                  ) : enforceOrderLimit ||
                    maxOrders !== CONTRIBUTION_POLICY.maxOrders ? (
                    <Trans id="contribute.customCount">
                      Custom order count
                    </Trans>
                  ) : (
                    <Trans id="contribute.options">
                      Order and cash options
                    </Trans>
                  )}
                </summary>
                <div className="mt-3 flex flex-wrap gap-x-6 gap-y-3">
                  <div className="space-y-1.5">
                    <p
                      id="contribute-orders"
                      className="text-xs text-muted-foreground"
                    >
                      <Trans id="contribute.preferredOrders">
                        Preferred order count
                      </Trans>
                    </p>
                    <ToggleGroup
                      type="single"
                      variant="outline"
                      size="sm"
                      value={String(maxOrders)}
                      aria-labelledby="contribute-orders"
                      onValueChange={(value) => {
                        if (value && Number(value) !== maxOrders) {
                          setMaxOrders(Number(value));
                          if (Number(value) === ALL_ORDERS)
                            setEnforceOrderLimit(false);
                          setReviews(new Map());
                        }
                      }}
                    >
                      {ORDER_LIMITS.map((limit) => (
                        <ToggleGroupItem
                          key={limit}
                          value={String(limit)}
                          className="flex-none px-2 sm:px-3"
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
                  {Number(cash?.targetWeight ?? 0) > 0 &&
                  Number(data.summary.totalTargetWeight) > 0 ? (
                    <div className="flex items-center gap-2 self-end pb-1.5">
                      <Checkbox
                        id="contribute-ignore-cash"
                        checked={ignoreCash}
                        onCheckedChange={(checked) => {
                          setIgnoreCash(checked === true);
                          changeReuse(null);
                        }}
                      />
                      <Label
                        htmlFor="contribute-ignore-cash"
                        className="text-sm font-normal"
                      >
                        <Trans id="contribute.ignoreCash">
                          Leave cash out of this contribution
                        </Trans>
                      </Label>
                    </div>
                  ) : null}
                </div>
              </details>
              {showConversion && data.fx.executionUsdBrlRate && (
                <ConversionCost
                  text={conversion}
                  invalid={invalidCost}
                  executionRate={data.fx.executionUsdBrlRate}
                  onChange={(value) => {
                    setConversion(value);
                    setReviews(new Map());
                  }}
                />
              )}
              {plan || unpriced.length ? (
                <PriceCheck
                  data={data}
                  manualFx={input.fxSource === "manual"}
                  busy={updatingPrices}
                  failed={refreshFailed}
                  onRefresh={() => void refreshQuotes()}
                />
              ) : null}
              {flexible && limited && !flexible.unpriced.length ? (
                <PurchaseLimit
                  flexible={flexible}
                  limited={limited}
                  currency={currency}
                  limit={maxOrders}
                  checked={enforceOrderLimit}
                  onChange={(value) => {
                    setEnforceOrderLimit(value);
                    setReviews(new Map());
                  }}
                />
              ) : null}
            </CardContent>
          </Card>

          {plan && !unpriced.length ? (
            <Card>
              <CardHeader>
                <CardTitle>
                  <h2>
                    <Trans id="contribute.ordersV6">Suggested orders</Trans>
                  </h2>
                </CardTitle>
              </CardHeader>
              <CardContent>
                {plan.orders.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    {Number(plan.undeployed) > 0 ? (
                      <Trans id="contribute.noRoom">
                        No purchase fits your targets and current pauses. You
                        can keep this amount in cash and review the limits
                        below.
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
                  />
                )}
                {plan.orders.length > 0 &&
                (Number(plan.undeployed) > 0 || Number(plan.change) > 0) ? (
                  <p className="mt-4 rounded-lg bg-muted/55 px-3 py-2 text-xs text-muted-foreground">
                    {Number(plan.undeployed) > 0 ? (
                      <Trans id="contribute.limitRemainder">
                        Cash includes {formatMoney(plan.undeployed, currency)}{" "}
                        left by purchase limits.
                      </Trans>
                    ) : null}{" "}
                    {Number(plan.change) > 0 ? (
                      <Trans id="contribute.roundingRemainder">
                        Rounding leaves {formatMoney(plan.change, currency)} in
                        cash.
                      </Trans>
                    ) : null}
                  </p>
                ) : null}
              </CardContent>
            </Card>
          ) : null}
        </div>

        <div className="lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:h-full">
          {unpriced.length ? (
            <Card>
              <CardHeader>
                <CardTitle>
                  <h2>
                    <Trans id="contribute.unpricedTitle">
                      Check missing prices first
                    </Trans>
                  </h2>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <p>
                  <Trans id="contribute.unpriced">
                    The plan needs a value for every holding to check
                    concentration. Update the prices for {unpriced.join(", ")}.
                  </Trans>
                </p>
                <Button asChild variant="outline" size="sm">
                  <Link to="/allocation">
                    <Trans id="contribute.fixPrices">Review prices</Trans>
                  </Link>
                </Button>
              </CardContent>
            </Card>
          ) : plan ? (
            <PlanSummary
              freshAmount={amount}
              disabled={invalidLimit || updatingPrices}
              ignoreCash={ignoreCash}
              plan={plan}
              fx={data.fx}
              displayCurrency={currency}
              onStart={start}
            />
          ) : (
            <p className="rounded-xl border border-dashed px-5 py-8 text-center text-sm text-muted-foreground">
              {invalidCost ? (
                <Trans id="contribute.fxFix">Check conversion cost</Trans>
              ) : (
                <Trans id="contribute.waiting">
                  Type an amount to see the split.
                </Trans>
              )}
            </p>
          )}
        </div>

        <div className="space-y-5 lg:col-start-1">
          {plan && !plan.unpriced.length ? (
            <PlanMix plan={plan} currency={currency} />
          ) : null}
          {!unpriced.length && !invalidCost && (
            <OnHoldCard
              rows={onHold}
              data={data}
              options={{ ...options, enforceOrderLimit }}
              reviews={reviews}
              onReview={reviewPause}
            />
          )}
          {plan && !plan.unpriced.length ? <LeftOut plan={plan} /> : null}
        </div>
      </div>
    </>
  );
}
