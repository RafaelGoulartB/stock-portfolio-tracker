import { t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import {
  nonNegativeDecimal,
  positiveDecimal,
  TRANSACTION_NOTES_MAX,
} from "@portifolio-tracker/shared";
import { Check } from "lucide-react";
import { type FormEvent, useId, useState } from "react";
import { toast } from "sonner";
import { AssetLink } from "@/components/asset-link";
import { AssetLogo } from "@/components/asset-logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { trpc } from "@/lib/api";
import {
  formatMoney,
  formatQuantity,
  formatSignedMoney,
  formatTradeDate,
} from "@/lib/format";
import { ledgerToday } from "@/lib/ledger-day";
import { formatDecimalInput, parseLedgerInput } from "@/lib/numeric-input";
import { createTradeErrorMessage, isAlreadyRecorded } from "@/lib/trpcErrors";
import { compareOrderCost } from "../../../../api/src/domain/contribution";
import type { DraftOrder, DraftReceipt } from "./draft";
import { PriceSource } from "./price-check";

function positive(text: string): string | null {
  const parsed = parseLedgerInput(text);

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
  onRecorded: (receipt?: DraftReceipt) => Promise<void>;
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
  const [feeText, setFeeText] = useState("");
  const [rateText, setRateText] = useState("");
  const create = trpc.transactions.create.useMutation({
    onSuccess: async (result) => {
      toast.success(
        i18n._(
          t({
            id: "contribute.recorded",
            message: `${order.ticker} recorded`,
          }),
        ),
      );
      const paid = compareOrderCost({
        ...result,
        planned: order.amount,
        displayCurrency,
      });
      await onRecorded(
        positiveDecimal.safeParse(result.total).success
          ? {
              amount: result.total,
              date: result.tradedAt,
              displayAmount: nonNegativeDecimal.safeParse(paid.converted)
                .success
                ? (paid.converted ?? undefined)
                : undefined,
            }
          : undefined,
      );
    },
    onError: (error) => {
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
    },
  });
  const quantity = positive(quantityText);
  const price = positive(priceText);
  const fees = feeText.trim() === "" ? "0" : parseLedgerInput(feeText);
  const invalidFees = !nonNegativeDecimal.safeParse(fees).success;
  const rate = positive(rateText);
  const invalidRate = rateText.trim() !== "" && !rate;
  const cost =
    quantity && price && fees && !invalidFees && !invalidRate
      ? compareOrderCost({
          planned: order.amount,
          currency: order.currency,
          displayCurrency,
          quantity,
          price,
          fees,
          usdBrlRate: rate,
        })
      : null;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (
      !isPending() ||
      !cost ||
      !fees ||
      quantity === null ||
      price === null ||
      create.isPending
    )
      return;

    create.mutate({
      id: order.id,
      ticker: order.ticker,
      assetClass: order.assetClass,
      currency: order.currency,
      side: "buy",
      quantity,
      price,
      fees,
      usdBrlRate: rate ?? undefined,
      tradedAt,
      notes: order.reason.slice(0, TRANSACTION_NOTES_MAX),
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
        <div className="min-w-0 flex-1 basis-44">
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
          {order.plannedUsdBrlRate && (
            <p className="text-xs text-muted-foreground tabular-nums">
              <Trans id="contribute.plannedFx">
                Planned rate {formatQuantity(order.plannedUsdBrlRate)} BRL/USD
              </Trans>
            </p>
          )}
          {order.quoteObservation && order.status === "pending" ? (
            <p className="text-xs text-muted-foreground">
              <PriceSource quote={order.quoteObservation} />
            </p>
          ) : null}
        </div>
        {order.status === "recorded" ? (
          <span className="inline-flex max-w-full items-center gap-1.5 text-sm text-muted-foreground tabular-nums">
            <Check className="size-4 text-gain" aria-hidden="true" />
            {order.receipt ? (
              <span>
                {formatMoney(order.receipt.amount, order.currency)}
                {displayCurrency !== order.currency &&
                order.receipt.displayAmount ? (
                  <>
                    {" "}
                    ·{" "}
                    {formatMoney(order.receipt.displayAmount, displayCurrency)}
                  </>
                ) : null}{" "}
                · {formatTradeDate(order.receipt.date)}
              </span>
            ) : (
              <Trans id="contribute.statusRecorded">Recorded</Trans>
            )}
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
      {order.reviewedPause ? (
        <p className="mt-2 rounded-lg bg-muted/50 px-3 py-2 text-xs wrap-anywhere">
          {order.reason}
        </p>
      ) : null}
      {order.status === "pending" && order.units === null ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <p className="min-w-0 flex-1 basis-56 text-xs text-muted-foreground">
            <Trans id="contribute.manualBalance">
              After investing, update the fixed-income balance in Allocation, or
              record a new balance in Transactions. A balance edit alone does
              not count as a contribution. Check the month against your
              statement in Goals.
            </Trans>
          </p>
          <div className="flex items-center gap-1">
            <Button type="button" variant="ghost" size="sm" onClick={onSkip}>
              <Trans id="contribute.skip">Skip</Trans>
            </Button>
            <Button type="button" size="sm" onClick={() => void onRecorded()}>
              <Trans id="contribute.updatedOutside">Updated separately</Trans>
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
              disabled={!cost || create.isPending}
            >
              <Trans id="contribute.record">Record</Trans>
            </Button>
          </div>
          <details className="col-span-full text-xs">
            <summary className="w-fit cursor-pointer rounded-sm font-medium text-muted-foreground focus-visible:outline-ring">
              <Trans id="contribute.costs">Broker fees and exchange rate</Trans>
            </summary>
            <div className="mt-2 grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs" htmlFor={`${id}-fees`}>
                  <Trans id="contribute.fees">Fees in {order.currency}</Trans>
                </Label>
                <Input
                  className="h-9"
                  id={`${id}-fees`}
                  value={feeText}
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="0"
                  aria-invalid={invalidFees}
                  onChange={(event) => setFeeText(event.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs" htmlFor={`${id}-fx`}>
                  <Trans id="contribute.brokerRate">BRL per USD</Trans>
                </Label>
                <Input
                  className="h-9"
                  id={`${id}-fx`}
                  value={rateText}
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="—"
                  aria-invalid={invalidRate}
                  onChange={(event) => setRateText(event.target.value)}
                />
              </div>
            </div>
            <p className="mt-2 text-muted-foreground">
              <Trans id="contribute.rateHint">
                Enter the actual rate once, without repeating exchange costs in
                fees. Leave blank to let the ledger look up the reference rate
                for this date.
              </Trans>
            </p>
          </details>
          {invalidFees || invalidRate ? (
            <p role="alert" className="col-span-full text-xs text-destructive">
              <Trans id="contribute.invalidCosts">
                Check fees and FX. Fees can be zero and the optional rate must
                be positive.
              </Trans>
            </p>
          ) : null}
          {cost ? (
            <div className="col-span-full space-y-1 text-xs text-muted-foreground tabular-nums">
              <p>
                <Trans id="contribute.actualCost">
                  Total with fees {formatMoney(cost.native, order.currency)}
                </Trans>
                {order.currency !== displayCurrency && cost.converted ? (
                  <> · {formatMoney(cost.converted, displayCurrency)}</>
                ) : null}
                {cost.difference !== null && Number(cost.difference) !== 0 ? (
                  <>
                    {" "}
                    ·{" "}
                    <Trans id="contribute.costDifference">
                      {formatSignedMoney(cost.difference, displayCurrency)} vs
                      plan
                    </Trans>
                  </>
                ) : null}
              </p>
              {Number(cost.difference) > 0 ? (
                <p role="status" className="text-caution">
                  <Trans id="contribute.checkRemaining">
                    This costs more than planned. Check what remains before
                    placing other orders.
                  </Trans>
                </p>
              ) : null}
              <p>
                <Trans id="contribute.brokerNoteInstead">
                  If you import a broker note for this purchase, skip this line
                  to avoid recording it twice.
                </Trans>
              </p>
            </div>
          ) : null}
        </form>
      ) : null}
    </li>
  );
}
