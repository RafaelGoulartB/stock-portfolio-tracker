import { t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import {
  type AllocationRow,
  type AssetClass,
  CASH_TICKER,
  type Currency,
  weightRatio,
} from "@portifolio-tracker/shared";
import { SlidersHorizontal, Wallet } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { AssetClassLabel } from "@/components/asset-labels";
import { AssetLogo } from "@/components/asset-logo";
import type { AllocationData } from "@/components/contribute/use-contribution-plan";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTitleIcon,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { trpc } from "@/lib/api";
import { formatWeightPrecise } from "@/lib/format";
import { formatPercentInput, parsePercentInput } from "@/lib/numeric-input";
import { queryErrorMessage } from "@/lib/trpcErrors";
import { cn } from "@/lib/utils";
import {
  resizeTargets,
  type TargetRow,
  type TargetScope,
  targetClasses,
} from "../../../../api/src/domain/targets";
import { toDecimal } from "../../../../api/src/lib/decimal";
import { ClassTargets } from "./class-targets";
import { StockExposureDetails } from "./stock-exposure";
import { TargetScenario } from "./target-scenario";

function parsedTarget(text: string): string | null | undefined {
  if (text.trim() === "") return null;
  const value = parsePercentInput(text);

  return value !== null && weightRatio.safeParse(value).success
    ? value
    : undefined;
}

/** `2.5` and `2.50000000` are the same target. */
function sameWeight(a: string | null, b: string | null): boolean {
  return a === null || b === null ? a === b : toDecimal(a) === toDecimal(b);
}

/**
 * Edits the whole plan at once. Seeing what is left for cash while typing is
 * the point: every point given to an asset is taken from it.
 */
export function TargetsEditorButton({
  data,
  onSaved,
}: {
  /** Disabled until the allocation is loaded. */
  data: AllocationData | undefined;
  onSaved: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" disabled={!data}>
          <SlidersHorizontal aria-hidden="true" />
          <Trans id="targets.open">Adjust targets</Trans>
        </Button>
      </DialogTrigger>
      <DialogContent className="flex max-h-[calc(100svh-2rem)] flex-col gap-4 max-sm:p-4 sm:max-w-2xl">
        {open && data ? (
          <TargetsForm
            key={data.summary.displayCurrency}
            rows={data.rows}
            currency={data.summary.displayCurrency}
            onSaved={async () => {
              await onSaved();
              setOpen(false);
            }}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

/**
 * Says when more than the whole portfolio was assigned: targets are then read
 * as proportions, and nothing is left for cash.
 */
export function TargetsNotice({ data }: { data: AllocationData }) {
  const total = data.summary.totalTargetWeight;
  if (Number(total) <= 1) return null;

  return (
    <p className="rounded-xl border bg-card px-5 py-3 text-sm text-muted-foreground">
      <Trans id="contribute.targetsOver">
        Your targets add up to {formatWeightPrecise(total)}. Until they fit in
        100% they are read as proportions, and nothing is left for cash.
      </Trans>
    </p>
  );
}

function TargetsForm({
  rows: initialRows,
  currency,
  onSaved,
}: {
  rows: AllocationRow[];
  currency: Currency;
  onSaved: () => Promise<void>;
}) {
  const { i18n } = useLingui();
  const utils = trpc.useUtils();
  // Quotes or targets refreshed in another tab must not change the baseline
  // of a draft being edited. The server verifies these weights when saving.
  const [rows] = useState(initialRows);
  const cash = rows.find((row) => row.ticker === CASH_TICKER);
  const planned = useMemo(
    () =>
      rows
        .filter((row) => row.ticker !== CASH_TICKER)
        .sort(
          (a, b) =>
            Number(b.targetWeight ?? 0) - Number(a.targetWeight ?? 0) ||
            a.ticker.localeCompare(b.ticker),
        ),
    [rows],
  );
  const initial = useMemo(
    () =>
      Object.fromEntries(
        planned.map((row) => [
          row.ticker,
          formatPercentInput(row.targetWeight, i18n.locale),
        ]),
      ),
    [planned, i18n.locale],
  );
  const [texts, setTexts] = useState<Record<string, string>>(initial);
  const [tab, setTab] = useState(
    planned.some((row) => Number(row.targetWeight) > 0) ? "classes" : "assets",
  );
  const [stressTicker, setStressTicker] = useState<string | null>(null);
  const scenarioTab = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (tab === "scenario" && stressTicker) scenarioTab.current?.focus();
  }, [tab, stressTicker]);
  const [filter, setFilter] = useState<AssetClass | null>(null);
  const [showWatch, setShowWatch] = useState(
    !planned.some((row) => row.hasPosition || row.targetWeight !== null),
  );
  const setTargets = trpc.allocation.setTargets.useMutation();

  const parsed = planned.map((row) => ({
    row,
    value: parsedTarget(texts[row.ticker] ?? ""),
  }));
  const invalid = parsed.some((entry) => entry.value === undefined);
  const targets = parsed.flatMap(({ row, value }) =>
    value === undefined || sameWeight(value, row.targetWeight)
      ? []
      : [{ ticker: row.ticker, targetWeight: value }],
  );
  const entries: TargetRow[] = parsed.map(({ row, value }) => ({
    ticker: row.ticker,
    assetClass: row.assetClass,
    marketValue: row.hasPosition ? row.marketValue : "0",
    targetWeight: value ?? null,
  }));
  if (cash)
    entries.push({
      ticker: CASH_TICKER,
      assetClass: "cash",
      marketValue: cash.hasPosition ? cash.marketValue : "0",
      targetWeight: null,
    });
  const mix = targetClasses(entries);
  const { over, total, cash: left } = mix;
  const hasWatch = planned.some(
    (row) => !row.hasPosition && row.targetWeight === null,
  );
  const visible = parsed.filter(({ row, value }) =>
    filter
      ? row.assetClass === filter
      : showWatch ||
        row.hasPosition ||
        row.targetWeight !== null ||
        value !== null,
  );

  function resize(scope: TargetScope, weight: string) {
    const scaled = resizeTargets(entries, scope, weight);
    setTexts((current) => ({
      ...current,
      ...Object.fromEntries(
        scaled.map((entry) => [
          entry.ticker,
          formatPercentInput(entry.targetWeight, i18n.locale),
        ]),
      ),
    }));
  }

  async function save() {
    if (invalid || over || !targets.length || setTargets.isPending) return;
    const expected = planned.flatMap((row) =>
      row.targetWeight === null
        ? []
        : [{ ticker: row.ticker, targetWeight: row.targetWeight }],
    );
    try {
      await setTargets.mutateAsync({ targets, expected });
      toast.success(
        i18n._(t({ id: "targets.saved", message: "Plan updated" })),
      );
      await onSaved();
    } catch (error) {
      if (error instanceof Error && error.message === "STALE_TARGETS") {
        await utils.allocation.list.invalidate();
        toast.error(
          i18n._(
            t({
              id: "targets.stale",
              message:
                "Your targets changed elsewhere. Reopen the editor to review the current plan.",
            }),
          ),
        );
      } else toast.error(queryErrorMessage(error));
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-3">
          <DialogTitleIcon>
            <SlidersHorizontal aria-hidden="true" />
          </DialogTitleIcon>
          <Trans id="targets.title">Your plan</Trans>
        </DialogTitle>
        <DialogDescription>
          <Trans id="targets.descriptionV6">
            Set targets for future contributions. Cash takes the remainder.
            Nothing changes until you save.
          </Trans>
        </DialogDescription>
      </DialogHeader>

      <Tabs
        className="min-h-0 flex-1 gap-3"
        value={tab}
        onValueChange={(value) => {
          setFilter(null);
          setStressTicker(null);
          setTab(value);
        }}
      >
        <TabsList className="w-full shrink-0">
          <TabsTrigger value="classes" disabled={invalid}>
            <Trans id="targets.classes">Classes</Trans>
          </TabsTrigger>
          <TabsTrigger value="assets">
            <Trans id="targets.assets">Assets</Trans>
          </TabsTrigger>
          <TabsTrigger
            ref={scenarioTab}
            value="scenario"
            disabled={invalid || over}
          >
            <Trans id="targets.stress">Test a drop</Trans>
          </TabsTrigger>
        </TabsList>
        <div key={tab} className="min-h-0 overflow-y-auto px-1 py-1">
          {tab !== "scenario" && !invalid && !over ? (
            <div className="has-[details]:mb-3">
              <StockExposureDetails
                stocks={mix.stocks}
                onTest={(ticker) => {
                  setStressTicker(ticker);
                  setFilter(null);
                  setTab("scenario");
                }}
              />
            </div>
          ) : null}
          <TabsContent value="classes">
            <ClassTargets
              mix={mix}
              onResize={resize}
              onAssets={(assetClass) => {
                setFilter(assetClass);
                setTab("assets");
              }}
            />
          </TabsContent>
          <TabsContent value="scenario">
            <TargetScenario
              initialTicker={stressTicker}
              rows={entries}
              currency={currency}
              onResize={resize}
            />
          </TabsContent>
          <TabsContent value="assets" className="space-y-2">
            {filter ? (
              <div className="flex flex-wrap items-center justify-between text-sm font-medium">
                <AssetClassLabel assetClass={filter} />
                <Button
                  variant="ghost"
                  size="sm"
                  type="button"
                  onClick={() => {
                    setFilter(null);
                    setShowWatch(true);
                  }}
                >
                  <Trans id="targets.all">Show all</Trans>
                </Button>
              </div>
            ) : hasWatch ? (
              <Button
                size="sm"
                type="button"
                variant="outline"
                onClick={() => setShowWatch(!showWatch)}
                className="h-auto min-h-9 max-w-full whitespace-normal py-2"
                aria-pressed={showWatch}
              >
                <Trans id="targets.watch">
                  Include unassigned watchlist assets
                </Trans>
              </Button>
            ) : null}
            <div className="grid grid-cols-[minmax(0,1fr)_4rem_5.5rem] sm:grid-cols-[minmax(0,1fr)_5rem_6.5rem] gap-3 text-xs text-muted-foreground">
              <span>
                <Trans id="targets.colAsset">Asset</Trans>
              </span>
              <span className="text-right">
                <Trans id="targets.colToday">Today</Trans>
              </span>
              <span className="text-right">
                <Trans id="targets.colTarget">Target</Trans>
              </span>
            </div>
            <ul className="divide-y">
              <li className="grid grid-cols-[minmax(0,1fr)_4rem_5.5rem] sm:grid-cols-[minmax(0,1fr)_5rem_6.5rem] items-center gap-3 py-1.5">
                <span className="flex min-w-0 items-center gap-2 text-sm font-medium">
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-md border bg-background">
                    <Wallet
                      className="size-3.5 text-muted-foreground"
                      aria-hidden="true"
                    />
                  </span>
                  <Trans id="assetClass.cash">Cash</Trans>
                </span>
                <span className="text-right text-sm text-muted-foreground tabular-nums">
                  {mix.complete && cash?.plan.weight
                    ? formatWeightPrecise(cash.plan.weight)
                    : "—"}
                </span>
                <span
                  className="pr-2.5 text-right text-sm tabular-nums"
                  aria-live="polite"
                >
                  {invalid ? "—" : formatWeightPrecise(left)}
                </span>
              </li>
              {visible.map(({ row, value }) => (
                <li
                  key={row.ticker}
                  className="grid grid-cols-[minmax(0,1fr)_4rem_5.5rem] sm:grid-cols-[minmax(0,1fr)_5rem_6.5rem] items-center gap-3 py-1.5"
                >
                  <Label
                    htmlFor={`target-${row.ticker}`}
                    className="flex min-w-0 items-center gap-2"
                  >
                    <AssetLogo
                      ticker={row.ticker}
                      assetClass={row.assetClass}
                      currency={row.currency}
                      className="size-6"
                    />
                    <span className="truncate">{row.ticker}</span>
                  </Label>
                  <span className="text-right text-sm text-muted-foreground tabular-nums">
                    {!mix.complete || row.plan.weight === null
                      ? "—"
                      : formatWeightPrecise(row.plan.weight)}
                  </span>
                  <div className="relative">
                    <Input
                      id={`target-${row.ticker}`}
                      value={texts[row.ticker] ?? ""}
                      inputMode="decimal"
                      placeholder="—"
                      aria-invalid={value === undefined}
                      className={cn(
                        "h-8 pr-6 text-right tabular-nums",
                        value !== undefined &&
                          !sameWeight(value, row.targetWeight) &&
                          "bg-accent",
                      )}
                      onChange={(event) =>
                        setTexts((current) => ({
                          ...current,
                          [row.ticker]: event.target.value,
                        }))
                      }
                    />
                    <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-sm text-muted-foreground">
                      %
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </TabsContent>
        </div>
      </Tabs>
      {invalid ? (
        <p role="alert" className="text-xs text-destructive">
          <Trans id="targets.invalid">
            Use a percentage between 0 and 100.
          </Trans>
        </p>
      ) : null}
      {over && !invalid ? (
        <p role="alert" className="text-xs text-destructive">
          <Trans id="targets.excess">
            Targets exceed 100%. Lower a target or reduce the assigned amounts
            proportionally.
          </Trans>
        </p>
      ) : null}
      {!mix.complete && tab !== "scenario" ? (
        <p className="text-xs text-muted-foreground">
          <Trans id="overview.incompleteBook">
            Partial value. Some holdings have no price.
          </Trans>
        </p>
      ) : null}
      <DialogFooter className="items-center max-sm:-mx-4 max-sm:-mb-4 max-sm:flex-col max-sm:px-3 sm:justify-between">
        <div className="flex flex-wrap items-center gap-2" aria-live="polite">
          <p
            className={cn(
              "text-xs font-medium tabular-nums sm:text-sm",
              over && "text-destructive",
            )}
          >
            {invalid ? (
              "—"
            ) : (
              <Trans id="targets.assigned">
                Assets {formatWeightPrecise(total)} · cash{" "}
                {formatWeightPrecise(left)}
              </Trans>
            )}
          </p>
          {over && !invalid ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => resize({ kind: "non-cash" }, "1")}
            >
              <Trans id="targets.fit">Reduce to 100%</Trans>
            </Button>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          {targets.length || invalid ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={setTargets.isPending}
              onClick={() => setTexts(initial)}
            >
              <Trans id="targets.restore">Reset draft</Trans>
            </Button>
          ) : null}
          <Button
            type="button"
            size="sm"
            disabled={
              setTargets.isPending || invalid || over || !targets.length
            }
            onClick={() => void save()}
          >
            <Trans id="targets.save">Save plan</Trans>
          </Button>
        </div>
      </DialogFooter>
    </>
  );
}
