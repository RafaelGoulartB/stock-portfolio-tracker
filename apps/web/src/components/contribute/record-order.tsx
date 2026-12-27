import { t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import { positiveDecimal } from "@portifolio-tracker/shared";
import { Check } from "lucide-react";
import { type FormEvent, useId, useState } from "react";
import { toast } from "sonner";
import { AssetLink } from "@/components/asset-link";
import { AssetLogo } from "@/components/asset-logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { trpc } from "@/lib/api";
import { formatMoney, formatQuantity } from "@/lib/format";
import { ledgerToday } from "@/lib/ledger-day";
import {
  formatDecimalInput,
  multiplyToCents,
  parseDecimalInput,
} from "@/lib/numeric-input";
import { createTradeErrorMessage, isAlreadyRecorded } from "@/lib/trpcErrors";
import type { DraftOrder } from "./draft";

/** Longest note a trade stores. */
const NOTE_MAX = 280;

function positive(text: string): string | null {
  const parsed = parseDecimalInput(text);

  return parsed !== null && positiveDecimal.safeParse(parsed).success
    ? parsed
    : null;
}

/**
 * One line of the checklist: what was planned, and the quantity and price the
 * broker actually filled, which is what goes to the ledger.
 */
export function RecordOrder({
  order,
  displayCurrency,
  onRecorded,
  onSkip,
  onUndoSkip,
  isPending,
}: {
  order: DraftOrder;
  displayCurrency: "BRL" | "USD";
  onRecorded: () => Promise<void>;
  onSkip: () => void;
  onUndoSkip: () => void;
  isPending: () => boolean;
}) {
  const { i18n } = useLingui();
  const id = useId();
  const [quantityText, setQuantityText] = useState(
    formatDecimalInput(order.units, i18n.locale),
  );
  const [priceText, setPriceText] = useState(
    formatDecimalInput(order.price, i18n.locale),
  );
  const [tradedAt, setTradedAt] = useState(() => ledgerToday());
  const create = trpc.transactions.create.useMutation({
    onSuccess: async () => {
      toast.success(
        i18n._(
          t({
            id: "contribute.recorded",
            message: `${order.ticker} recorded`,
          }),
        ),
      );
      await onRecorded();
    },
    onError: async (error) => {
      if (!isAlreadyRecorded(error)) {
        toast.error(createTradeErrorMessage(error));
        return;
      }
      toast.error(
        i18n._(
          t({
            id: "contribute.alreadyRecorded",
            message: `${order.ticker} was already recorded with other values. Check it in Transactions.`,
          }),
        ),
      );
      await onRecorded();
    },
  });
  const quantity = positive(quantityText);
  const price = positive(priceText);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!isPending() || quantity === null || price === null || create.isPending)
      return;

    create.mutate({
      id: order.id,
      ticker: order.ticker,
      assetClass: order.assetClass,
      currency: order.currency,
      side: "buy",
      quantity,
      price,
      fees: "0",
      tradedAt,
      notes: order.reason.slice(0, NOTE_MAX),
    });
  }

  return (
    <li className="py-4 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-3">
        <AssetLogo
          ticker={order.ticker}
          assetClass={order.assetClass}
          currency={order.currency}
        />
        <div className="min-w-0 flex-1">
          <AssetLink ticker={order.ticker} className="text-sm font-medium" />
          <p className="text-xs text-muted-foreground tabular-nums">
            {order.units === null ? (
              formatMoney(order.amount, displayCurrency)
            ) : (
              <Trans id="contribute.plannedOrder">
                Planned: {formatQuantity(order.units)} for about{" "}
                {formatMoney(order.amount, displayCurrency)}
              </Trans>
            )}
          </p>
        </div>
        {order.status === "recorded" ? (
          <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
            <Check className="size-4 text-gain" aria-hidden="true" />
            <Trans id="contribute.statusRecorded">Recorded</Trans>
          </span>
        ) : order.status === "skipped" ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onUndoSkip}
          >
            <Trans id="contribute.undoSkip">Undo skip</Trans>
          </Button>
        ) : null}
      </div>
      {order.status === "pending" && order.units === null ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <p className="min-w-0 flex-1 basis-56 text-xs text-muted-foreground">
            <Trans id="contribute.byValueHint">
              Fixed income has no unit price. After investing, update its value
              in Allocation, or register a new balance in Transactions.
            </Trans>
          </p>
          <div className="flex items-center gap-1">
            <Button type="button" variant="ghost" size="sm" onClick={onSkip}>
              <Trans id="contribute.skip">Skip</Trans>
            </Button>
            <Button type="button" size="sm" onClick={() => void onRecorded()}>
              <Trans id="contribute.byValueDone">Done</Trans>
            </Button>
          </div>
        </div>
      ) : order.status === "pending" ? (
        <form
          onSubmit={submit}
          className="mt-3 grid grid-cols-2 items-end gap-3 sm:grid-cols-[1fr_1fr_1fr_auto]"
        >
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-quantity`} className="text-xs">
              <Trans id="contribute.quantity">Quantity bought</Trans>
            </Label>
            <Input
              id={`${id}-quantity`}
              value={quantityText}
              inputMode="decimal"
              className="h-9"
              aria-invalid={quantityText !== "" && quantity === null}
              onChange={(event) => setQuantityText(event.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-price`} className="text-xs">
              <Trans id="contribute.price">Price in {order.currency}</Trans>
            </Label>
            <Input
              id={`${id}-price`}
              value={priceText}
              inputMode="decimal"
              className="h-9"
              aria-invalid={priceText !== "" && price === null}
              onChange={(event) => setPriceText(event.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-date`} className="text-xs">
              <Trans id="contribute.date">Date</Trans>
            </Label>
            <Input
              id={`${id}-date`}
              type="date"
              value={tradedAt}
              max={ledgerToday()}
              required
              className="h-9"
              onChange={(event) => setTradedAt(event.target.value)}
            />
          </div>
          <div className="flex items-center justify-end gap-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={create.isPending}
              onClick={onSkip}
            >
              <Trans id="contribute.skip">Skip</Trans>
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={quantity === null || price === null || create.isPending}
            >
              <Trans id="contribute.record">Record</Trans>
            </Button>
          </div>
          {quantity !== null && price !== null ? (
            <p className="col-span-full text-xs text-muted-foreground tabular-nums">
              <Trans id="contribute.orderTotal">
                Total{" "}
                {formatMoney(multiplyToCents(quantity, price), order.currency)},
                without brokerage. Import the broker note instead if you have
                it.
              </Trans>
            </p>
          ) : null}
        </form>
      ) : null}
    </li>
  );
}
