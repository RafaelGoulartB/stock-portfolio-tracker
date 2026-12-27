import { t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import {
  type AllocationRow,
  CASH_TICKER,
  weightRatio,
} from "@portifolio-tracker/shared";
import { SlidersHorizontal, Wallet } from "lucide-react";
import { useMemo, useState } from "react";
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
import { trpc } from "@/lib/api";
import { formatWeightPrecise } from "@/lib/format";
import { formatPercentInput, parsePercentInput } from "@/lib/numeric-input";
import { queryErrorMessage } from "@/lib/trpcErrors";
import { cn } from "@/lib/utils";
import { scaleTargets, sumWeights } from "../../../../api/src/domain/targets";
import { formatDecimal, sub, toDecimal } from "../../../../api/src/lib/decimal";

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
      <DialogContent className="flex max-h-[calc(100svh-2rem)] flex-col sm:max-w-2xl">
        {open && data ? (
          <TargetsForm
            rows={data.rows}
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
  rows,
  onSaved,
}: {
  rows: AllocationRow[];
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
  const [texts, setTexts] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      planned.map((row) => [
        row.ticker,
        formatPercentInput(row.targetWeight, i18n.locale),
      ]),
    ),
  );
  const setTargets = trpc.allocation.setTargets.useMutation();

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
  /** What the targets leave free, which is always the target of cash. */
  const left = over
    ? "0"
    : formatDecimal(sub(toDecimal("1"), toDecimal(total)), 8);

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
          <Trans id="targets.descriptionV5">
            Say how much of the portfolio each asset should be. What you leave
            free is the target of cash.
          </Trans>
        </DialogDescription>
      </DialogHeader>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-1">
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
            <li className="grid grid-cols-[minmax(0,1fr)_5rem_6.5rem] items-center gap-3 py-1.5">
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
                {formatWeightPrecise(cash?.plan.weight ?? "0")}
              </span>
              <span
                className="pr-2.5 text-right text-sm tabular-nums"
                aria-live="polite"
              >
                {invalid ? "—" : formatWeightPrecise(left)}
              </span>
            </li>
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
                  {row.plan.weight === null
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
            <Trans id="targets.assigned">
              Assets {formatWeightPrecise(total)} · cash{" "}
              {formatWeightPrecise(left)}
            </Trans>
          </p>
          {over && !invalid ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={scaleToFull}
            >
              <Trans id="targets.fit">Reduce to 100%</Trans>
            </Button>
          ) : null}
        </div>
        <Button
          type="button"
          disabled={setTargets.isPending || invalid || over}
          onClick={() => void save()}
        >
          <Trans id="targets.save">Save plan</Trans>
        </Button>
      </DialogFooter>
    </>
  );
}
