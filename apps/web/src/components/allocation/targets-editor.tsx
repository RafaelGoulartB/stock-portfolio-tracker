import { t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import {
  type AllocationRow,
  CASH_TICKER,
  type Currency,
  positiveDecimal,
  weightRatio,
} from "@portifolio-tracker/shared";
import { SlidersHorizontal } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { toast } from "sonner";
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
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { trpc } from "@/lib/api";
import { formatMoney, formatWeightPrecise } from "@/lib/format";
import {
  formatDecimalInput,
  formatPercentInput,
  parseMoneyInput,
  parsePercentInput,
} from "@/lib/numeric-input";
import { queryErrorMessage } from "@/lib/trpcErrors";
import { cn } from "@/lib/utils";
import type { Reserve } from "../../../../api/src/domain/reserve";
import { scaleTargets, sumWeights } from "../../../../api/src/domain/targets";
import { formatDecimal } from "../../../../api/src/lib/decimal";

type ReserveKind = "none" | "amount" | "percent";

const FULL = "1.00000000";

function parsedTarget(text: string): string | null | undefined {
  if (text.trim() === "") return null;
  const value = parsePercentInput(text);

  return value !== null && weightRatio.safeParse(value).success
    ? value
    : undefined;
}

/** `2.5` and `2.50000000` are the same target. */
function sameWeight(a: string | null, b: string | null): boolean {
  return a === null || b === null ? a === b : Number(a) === Number(b);
}

/**
 * Edits the whole plan at once: what stays in cash and how the invested money
 * is divided. Seeing the total while typing is the point, since every point
 * given to one asset is taken from the others.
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
      <DialogContent className="flex max-h-[calc(100svh-2rem)] flex-col sm:max-w-2xl">
        {open && data ? (
          <TargetsForm
            rows={data.rows}
            displayCurrency={data.summary.displayCurrency}
            usdBrlRate={data.fx.usdBrlRate}
            reserve={data.reserve}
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
 * Says when the plan is unfinished: targets that miss 100% are read as
 * proportions, which changes every number compared with them.
 */
export function TargetsNotice({
  data,
  children,
}: {
  data: AllocationData;
  /** The way to fix it, where the page does not already offer one. */
  children?: ReactNode;
}) {
  const total = data.summary.totalTargetWeight;
  const incomplete = Number(total) > 0 && total !== FULL;

  if (!incomplete && data.reserve !== null) return null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-5 py-3 text-sm">
      <p className="min-w-0 flex-1 basis-72 text-muted-foreground">
        {incomplete ? (
          <Trans id="contribute.targetsIncomplete">
            Your targets add up to {formatWeightPrecise(total)}, so they are
            read as proportions of the invested money.
          </Trans>
        ) : null}{" "}
        {data.reserve === null ? (
          <Trans id="contribute.reserveUnset">
            You have not said how much to keep in cash, so nothing is set aside
            for it.
          </Trans>
        ) : null}
      </p>
      {children}
    </div>
  );
}

function TargetsForm({
  rows,
  displayCurrency,
  usdBrlRate,
  reserve,
  onSaved,
}: {
  rows: AllocationRow[];
  displayCurrency: Currency;
  usdBrlRate: string | null;
  /** Stored goal, amounts already in the display currency. */
  reserve: Reserve | null;
  onSaved: () => Promise<void>;
}) {
  const { i18n } = useLingui();
  const cash = rows.find((row) => row.ticker === CASH_TICKER);
  const planned = useMemo(
    () =>
      rows
        .filter(
          (row) =>
            row.ticker !== CASH_TICKER &&
            (row.hasPosition || row.targetWeight !== null),
        )
        .sort(
          (a, b) =>
            Number(b.targetWeight ?? 0) - Number(a.targetWeight ?? 0) ||
            a.ticker.localeCompare(b.ticker),
        ),
    [rows],
  );
  const invested = planned.reduce(
    (sum, row) => sum + Number(row.marketValue ?? 0),
    0,
  );
  const [texts, setTexts] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      planned.map((row) => [
        row.ticker,
        formatPercentInput(row.targetWeight, i18n.locale),
      ]),
    ),
  );
  const [reserveKind, setReserveKind] = useState<ReserveKind>(
    reserve?.kind ?? "none",
  );
  const [storedReserveText] = useState(() =>
    reserve === null
      ? ""
      : reserve.kind === "amount"
        ? formatDecimalInput(reserve.goal, i18n.locale)
        : formatPercentInput(reserve.share, i18n.locale),
  );
  const [reserveText, setReserveText] = useState(storedReserveText);
  const setTargets = trpc.allocation.setTargets.useMutation();
  const setReserve = trpc.allocation.setReserve.useMutation();
  const saving = setTargets.isPending || setReserve.isPending;

  const parsed = planned.map((row) => ({
    row,
    value: parsedTarget(texts[row.ticker] ?? ""),
  }));
  const invalid = parsed.some((entry) => entry.value === undefined);
  const total = formatDecimal(
    sumWeights(parsed.map((entry) => entry.value ?? null)),
    8,
  );
  const over = Number(total) > 1;
  const complete = total === FULL;

  const reserveValue =
    reserveKind === "none"
      ? null
      : reserveKind === "amount"
        ? parseMoneyInput(reserveText)
        : parsePercentInput(reserveText);
  const reserveInvalid =
    reserveKind !== "none" &&
    (reserveValue === null ||
      !positiveDecimal.safeParse(reserveValue).success ||
      (reserveKind === "percent" && Number(reserveValue) >= 1));

  function scaleToFull() {
    const scaled = scaleTargets(
      parsed.flatMap(({ row, value }) =>
        value ? [{ ticker: row.ticker, targetWeight: value }] : [],
      ),
      "1",
    );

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
    const targets = parsed.flatMap(({ row, value }) =>
      value === undefined || sameWeight(value, row.targetWeight)
        ? []
        : [{ ticker: row.ticker, targetWeight: value }],
    );

    try {
      if (targets.length > 0) await setTargets.mutateAsync({ targets });
      // An untouched reserve is left alone: writing back the rounded value on
      // screen would move a BRL goal every time it is seen in dollars.
      if (
        reserveKind !== (reserve?.kind ?? "none") ||
        (reserveKind !== "none" && reserveText !== storedReserveText)
      ) {
        await setReserve.mutateAsync({
          goal:
            reserveKind === "none" || reserveValue === null
              ? null
              : reserveKind === "amount"
                ? {
                    kind: "amount",
                    amount: reserveValue,
                    displayCurrency,
                    usdBrlRate: usdBrlRate ?? undefined,
                  }
                : { kind: "percent", percent: reserveValue },
        });
      }
      toast.success(
        i18n._(t({ id: "targets.saved", message: "Plan updated" })),
      );
      await onSaved();
    } catch (error) {
      toast.error(queryErrorMessage(error));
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
          <Trans id="targets.description">
            First decide what stays in cash. Then divide the money you invest;
            the targets should add up to 100%.
          </Trans>
        </DialogDescription>
      </DialogHeader>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-1">
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">
            <Trans id="targets.reserveTitle">Cash reserve</Trans>
          </legend>
          <p className="text-xs text-muted-foreground">
            <Trans id="targets.reserveHint">
              You have {formatMoney(cash?.marketValue ?? "0", displayCurrency)}{" "}
              today. Below the goal, part of each contribution refills it.
            </Trans>
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              value={reserveKind}
              aria-label={i18n._(
                t({ id: "targets.reserveTitle", message: "Cash reserve" }),
              )}
              onValueChange={(value) => {
                if (!value) return;
                setReserveKind(value as ReserveKind);
                setReserveText("");
              }}
            >
              <ToggleGroupItem value="none" className="flex-none px-3">
                <Trans id="targets.reserveNone">No goal</Trans>
              </ToggleGroupItem>
              <ToggleGroupItem value="amount" className="flex-none px-3">
                <Trans id="targets.reserveAmount">Amount</Trans>
              </ToggleGroupItem>
              <ToggleGroupItem value="percent" className="flex-none px-3">
                <Trans id="targets.reservePercent">% of portfolio</Trans>
              </ToggleGroupItem>
            </ToggleGroup>
            {reserveKind === "none" ? null : (
              <div className="relative">
                <Label htmlFor="targets-reserve" className="sr-only">
                  <Trans id="targets.reserveValue">Reserve goal</Trans>
                </Label>
                {reserveKind === "amount" ? (
                  <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-muted-foreground">
                    {displayCurrency === "BRL" ? "R$" : "$"}
                  </span>
                ) : null}
                <Input
                  id="targets-reserve"
                  value={reserveText}
                  inputMode="decimal"
                  aria-invalid={reserveText !== "" && reserveInvalid}
                  className={cn(
                    "h-8 w-36",
                    reserveKind === "amount" ? "pl-10" : "pr-8",
                  )}
                  onChange={(event) => setReserveText(event.target.value)}
                />
                {reserveKind === "percent" ? (
                  <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-sm text-muted-foreground">
                    %
                  </span>
                ) : null}
              </div>
            )}
          </div>
        </fieldset>

        <div className="space-y-2">
          <div className="grid grid-cols-[minmax(0,1fr)_5rem_6.5rem] gap-3 text-xs text-muted-foreground">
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
            {parsed.map(({ row, value }) => (
              <li
                key={row.ticker}
                className="grid grid-cols-[minmax(0,1fr)_5rem_6.5rem] items-center gap-3 py-1.5"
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
                  {row.marketValue === null
                    ? "—"
                    : formatWeightPrecise(
                        String(
                          invested > 0 ? Number(row.marketValue) / invested : 0,
                        ),
                      )}
                </span>
                <div className="relative">
                  <Input
                    id={`target-${row.ticker}`}
                    value={texts[row.ticker] ?? ""}
                    inputMode="decimal"
                    placeholder="—"
                    aria-invalid={value === undefined}
                    className="h-8 pr-7 text-right tabular-nums"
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
        </div>
      </div>

      <DialogFooter className="items-center border-t pt-4 sm:justify-between">
        <div className="flex flex-wrap items-center gap-3" aria-live="polite">
          <p
            className={cn(
              "text-sm font-medium tabular-nums",
              over && "text-destructive",
            )}
          >
            <Trans id="targets.total">Total {formatWeightPrecise(total)}</Trans>
          </p>
          {!complete && !invalid && Number(total) > 0 ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={scaleToFull}
            >
              <Trans id="targets.scale">Scale to 100%</Trans>
            </Button>
          ) : null}
        </div>
        <Button
          type="button"
          disabled={saving || invalid || over || reserveInvalid}
          onClick={() => void save()}
        >
          <Trans id="targets.save">Save plan</Trans>
        </Button>
      </DialogFooter>
    </>
  );
}
