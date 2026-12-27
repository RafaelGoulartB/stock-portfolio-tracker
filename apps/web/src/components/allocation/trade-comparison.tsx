import { t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import {
  type AllocationRow,
  CONTRIBUTION_POLICY,
  positiveDecimal,
  weightRatio,
} from "@portifolio-tracker/shared";
import { Link } from "@tanstack/react-router";
import { Scale } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { AssetClassLabel } from "@/components/asset-labels";
import { PriceSource } from "@/components/contribute/price-check";
import {
  type AllocationData,
  contributionInput,
} from "@/components/contribute/use-contribution-plan";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  formatMoney,
  formatPreciseMoney,
  formatQuantity,
  formatWeightPrecise,
} from "@/lib/format";
import {
  formatPercentInput,
  parseDecimalInput,
  parseMoneyInput,
  parsePercentInput,
} from "@/lib/numeric-input";
import { compareTrade } from "../../../../api/src/domain/trade-comparison";
import { pauseReason } from "./table/plan-reason";

type Props = { data: AllocationData; row: AllocationRow };
type Comparison = Extract<ReturnType<typeof compareTrade>, { status: "ok" }>;

export function TradeComparison({ data, row }: Props) {
  if (row.assetClass === "cash" || row.assetClass === "fixed_income")
    return null;
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          <Scale aria-hidden="true" />
          <Trans id="decision.open">Compare a trade</Trans>
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100svh-2rem)] min-w-0 overflow-y-auto p-4 sm:max-w-2xl sm:p-6">
        <ComparisonForm
          key={`${row.ticker}-${row.displayCurrency}`}
          row={row}
          data={data}
        />
      </DialogContent>
    </Dialog>
  );
}

function ComparisonForm({ data, row }: Props) {
  const id = useId();
  const { i18n } = useLingui();
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [budget, setBudget] = useState("");
  const [units, setUnits] = useState("");
  const [shock, setShock] = useState("20");
  const buy = side === "buy";
  const currency = row.displayCurrency;
  const ticker = row.ticker;
  const amount = parseMoneyInput(budget);
  const quantity = parseDecimalInput(units);
  const move = parsePercentInput(shock);
  const validMove =
    move && weightRatio.safeParse(move).success && Number(move) > 0;
  const validBuy =
    amount &&
    !budget.includes("%") &&
    /^\d{1,12}(\.\d{1,2})?$/.test(amount) &&
    Number(amount) > 0;
  const validSell =
    quantity &&
    positiveDecimal.safeParse(quantity).success &&
    !units.includes("%") &&
    !/[.,]\d{9}/.test(units);
  const intent = buy
    ? validBuy
      ? { side, amount }
      : null
    : validSell
      ? { side, quantity, heldQuantity: row.quantity }
      : null;
  const result =
    validMove && intent
      ? compareTrade({
          ...contributionInput(data, {
            amount: amount ?? "0",
            ignoreCash: false,
            maxOrders: CONTRIBUTION_POLICY.maxOrders,
            included: new Set(),
          }),
          ticker,
          shock: move,
          intent,
        })
      : null;
  const invalid =
    !!(buy ? budget : units).trim() &&
    (!intent || result?.status === "invalid-quantity");
  const nativePrice = row.marketPrice
    ? formatPreciseMoney(row.marketPrice, row.currency)
    : null;
  const quoteMissing =
    !nativePrice ||
    !row.executionPrice ||
    data.rows.some((item) => item.hasPosition && item.marketValue === null);

  return (
    <>
      <DialogHeader className="pr-6 text-left">
        <DialogTitle>
          <Trans id="decision.title">Before trading {ticker}</Trans>
        </DialogTitle>
        <DialogDescription>
          <Trans id="decision.intro">
            Compare two choices at the same prices. This exercise does not place
            or save a trade.
          </Trans>
        </DialogDescription>
      </DialogHeader>
      {row.hasPosition ? (
        <ToggleGroup
          type="single"
          size="sm"
          variant="outline"
          value={side}
          aria-label={t({
            id: "decision.side",
            message: "Hypothetical transaction",
          })}
          onValueChange={(value) => {
            if (value === "buy" || value === "sell") setSide(value);
          }}
        >
          <ToggleGroupItem value="buy" className="px-4">
            <Trans id="decision.buy">Buy</Trans>
          </ToggleGroupItem>
          <ToggleGroupItem value="sell" className="px-4">
            <Trans id="decision.sell">Sell</Trans>
          </ToggleGroupItem>
        </ToggleGroup>
      ) : null}
      {quoteMissing || result?.status === "missing-price" ? (
        <p role="status" className="text-sm text-muted-foreground">
          <Trans id="decision.missing">
            Complete the prices and exchange rates for this asset and all
            holdings to compare choices.
          </Trans>
        </p>
      ) : (
        <>
          <div className="grid min-w-0 grid-cols-[1.3fr_1fr] items-end gap-3">
            <div className="min-w-0 space-y-2">
              <Label htmlFor={`${id}-size`}>
                {buy ? (
                  <Trans id="decision.budget">New money ({currency})</Trans>
                ) : (
                  <Trans id="decision.units">Units to sell</Trans>
                )}
              </Label>
              <Input
                id={`${id}-size`}
                inputMode="decimal"
                value={buy ? budget : units}
                aria-invalid={invalid}
                onChange={(event) =>
                  buy
                    ? setBudget(event.target.value)
                    : setUnits(event.target.value)
                }
              />
            </div>
            <div className="min-w-0 space-y-2">
              <Label htmlFor={`${id}-move`}>
                <Trans id="decision.move">Price move (±%)</Trans>
              </Label>
              <Input
                id={`${id}-move`}
                inputMode="decimal"
                value={shock}
                aria-invalid={!validMove}
                onChange={(event) => setShock(event.target.value)}
              />
            </div>
          </div>
          <p className="-mt-2 text-xs text-muted-foreground">
            <Trans id="decision.price">
              Price {nativePrice} · Held {formatQuantity(row.quantity)}
            </Trans>
            {row.quoteObservation ? (
              <>
                {" "}
                · <PriceSource quote={row.quoteObservation} />
              </>
            ) : null}
          </p>
          {!validMove || invalid || result?.status === "lot" ? (
            <p role="alert" className="text-sm text-destructive">
              {!validMove ? (
                <Trans id="decision.moveError">
                  Use a change above 0% and up to 100%.
                </Trans>
              ) : invalid ? (
                buy ? (
                  <Trans id="contribute.invalidAmount">
                    Enter a positive amount with up to two decimal places.
                  </Trans>
                ) : (
                  <Trans id="decision.invalidUnits">
                    Enter a valid lot within your current holdings.
                  </Trans>
                )
              ) : (
                <Trans id="decision.lot">
                  This amount is too small for a trade at the available
                  precision.
                </Trans>
              )}
            </p>
          ) : null}
          {buy && row.plan.pause ? (
            <p className="rounded-lg border p-3 text-sm">
              <Trans id="decision.paused">
                New purchases are paused in your plan. This comparison leaves
                the pause in place.
              </Trans>{" "}
              {pauseReason(row.plan.pause, i18n)}
            </p>
          ) : null}
          {result?.status === "ok" && move ? (
            <ComparisonTable row={row} result={result} buy={buy} move={move} />
          ) : null}
        </>
      )}
      <DecisionPrompt row={row} />
      <div className="flex flex-wrap justify-end gap-2">
        <DialogClose asChild>
          <Button variant="outline" size="sm">
            <Trans id="decision.close">Close</Trans>
          </Button>
        </DialogClose>
        {buy &&
        amount &&
        result?.status === "ok" &&
        result.hasTargets &&
        !quoteMissing ? (
          <Button asChild size="sm">
            <Link to="/contribute" search={{ amount, currency }}>
              <Trans id="decision.comparePlan">Open contribution plan</Trans>
            </Link>
          </Button>
        ) : null}
      </div>
    </>
  );
}

function ComparisonTable({
  result,
  row,
  buy,
  move,
}: {
  result: Comparison;
  row: AllocationRow;
  buy: boolean;
  move: string;
}) {
  const { reference, proposed } = result;
  const ticker = row.ticker;
  const money = (value: string) => formatMoney(value, row.displayCurrency);
  const ratio = (value: string | null) =>
    value === null ? "—" : formatWeightPrecise(value);
  const percent = formatPercentInput(move);
  const change = (
    label: ReactNode,
    key: keyof Comparison["reference"],
    format: (value: string | null) => string,
  ) => (
    <tr>
      <th
        scope="row"
        className="pr-1 text-left font-normal text-muted-foreground"
      >
        {label}
      </th>
      <td>{format(reference[key])}</td>
      <td className="font-medium">{format(proposed[key])}</td>
    </tr>
  );
  const cash = (value: string | null) => (value === null ? "—" : money(value));
  return (
    <div className="min-w-0 space-y-3 text-sm" aria-live="polite">
      <p>
        {buy ? (
          <Trans id="decision.purchase">
            Quantity · {formatQuantity(result.units)}. Cost ·{" "}
            {money(result.amount)}. Unspent money stays in cash.
          </Trans>
        ) : (
          <Trans id="decision.proceeds">
            Gross proceeds of {money(result.amount)} stay in cash. Taxes, fees
            and currency conversion costs are excluded.
          </Trans>
        )}
      </p>
      {buy && result.hasTargets && (result.assetLimit || result.classLimit) ? (
        <p className="rounded-lg border border-caution/50 p-2 text-sm">
          {result.assetLimit && result.classLimit ? (
            <Trans id="decision.both">
              This purchase exceeds the budget for both the asset and its class.
            </Trans>
          ) : result.assetLimit ? (
            <Trans id="decision.asset">
              This purchase exceeds the budget for the asset.
            </Trans>
          ) : (
            <Trans id="decision.class">
              Other holdings leave too little room in this class for this
              purchase.
            </Trans>
          )}
        </p>
      ) : null}
      <table className="w-full table-fixed text-right text-xs tabular-nums sm:text-sm [&_tr]:border-b [&_tr:last-child]:border-0 [&_td]:py-1.5 [&_td]:[overflow-wrap:anywhere]">
        <caption className="sr-only">
          <Trans id="decision.table">Portfolio after each choice</Trans>
        </caption>
        <thead>
          <tr>
            <td className="w-[34%]" />
            <th scope="col">
              {buy ? (
                result.hasTargets ? (
                  <Trans id="decision.planned">Follow plan</Trans>
                ) : (
                  <Trans id="decision.keepCash">Keep cash</Trans>
                )
              ) : (
                <Trans id="decision.hold">Hold</Trans>
              )}
            </th>
            <th scope="col" className="[overflow-wrap:anywhere]">
              {buy ? (
                <Trans id="decision.only">Only {ticker}</Trans>
              ) : (
                <Trans id="decision.sell">Sell</Trans>
              )}
            </th>
          </tr>
        </thead>
        <tbody>
          {change(
            <>
              {ticker}
              {result.target ? (
                <small className="block">
                  <Trans id="decision.target">
                    Target {ratio(result.target)}
                  </Trans>
                </small>
              ) : null}
            </>,
            "weight",
            ratio,
          )}
          {change(
            <>
              <AssetClassLabel assetClass={row.assetClass} />
              {result.classTarget ? (
                <small className="block">
                  <Trans id="decision.target">
                    Target {ratio(result.classTarget)}
                  </Trans>
                </small>
              ) : null}
            </>,
            "classWeight",
            ratio,
          )}
          {change(<Trans id="contribute.cashTitle">Cash</Trans>, "cash", cash)}
          {buy && (Number(reference.fxCost) > 0 || Number(proposed.fxCost) > 0)
            ? change(<Trans id="limit.fees">FX cost</Trans>, "fxCost", cash)
            : null}
          {result.hasTargets
            ? change(
                <Trans id="contribute.drift">Distance from targets</Trans>,
                "distance",
                ratio,
              )
            : null}
          {change(
            <Trans id="decision.down">After −{percent}%</Trans>,
            "down",
            cash,
          )}
          {change(
            <Trans id="decision.up">After +{percent}%</Trans>,
            "up",
            cash,
          )}
        </tbody>
      </table>
      <p className="text-xs leading-relaxed text-muted-foreground">
        <Trans id="decision.hypothesis">
          The last two rows show the total portfolio if only {ticker} moves.
          Other prices and FX stay fixed. Neither outcome is a forecast.
        </Trans>
      </p>
    </div>
  );
}

function DecisionPrompt({ row }: { row: AllocationRow }) {
  const id = useId();
  const [reason, setReason] = useState("none");
  const last = row.reviews
    .filter((review) => review.notes?.trim())
    .sort((a, b) => b.period.localeCompare(a.period))[0];
  return (
    <section className="min-w-0 space-y-2 rounded-lg bg-muted/45 p-3 text-sm">
      <Label htmlFor={id}>
        <Trans id="decision.reason">What prompted the decision?</Trans>
      </Label>
      <Select value={reason} onValueChange={setReason}>
        <SelectTrigger id={id} className="w-full bg-background">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="none">
            <Trans id="decision.undecided">Still deciding</Trans>
          </SelectItem>
          <SelectItem value="price">
            <Trans id="decision.news">Prices or headlines</Trans>
          </SelectItem>
          <SelectItem value="evidence">
            <Trans id="decision.new">New evidence</Trans>
          </SelectItem>
          <SelectItem value="liquidity">
            <Trans id="decision.need">I need cash</Trans>
          </SelectItem>
          <SelectItem value="mix">
            <Trans id="decision.rebalance">Rebalancing</Trans>
          </SelectItem>
        </SelectContent>
      </Select>
      <p className="leading-relaxed">
        {reason === "price" ? (
          <Trans id="decision.askPrice">
            If you could hide the recent price move and your purchase price,
            what facts would still support this decision?
          </Trans>
        ) : reason === "evidence" ? (
          <Trans id="decision.askFacts">
            What changed since your last review? Which piece of evidence would
            make you reconsider?
          </Trans>
        ) : reason === "liquidity" ? (
          <Trans id="decision.askCash">
            How much do you need, and by when? Compare the cash you can actually
            access with the settlement date and costs of a sale.
          </Trans>
        ) : reason === "mix" ? (
          <Trans id="decision.askMix">
            Could planned deposits bring the position closer to target? Check
            the change in concentration and any costs first.
          </Trans>
        ) : (
          <Trans id="decision.ask">
            What would make keeping the current position the better choice? What
            would make you change it?
          </Trans>
        )}
      </p>
      {last ? (
        <details>
          <summary className="cursor-pointer text-xs font-medium">
            <Trans id="decision.last">Last note · {last.period}</Trans>
          </summary>
          <p className="mt-2 max-h-36 overflow-y-auto whitespace-pre-wrap text-xs text-muted-foreground [overflow-wrap:anywhere]">
            {last.notes}
          </p>
        </details>
      ) : null}
    </section>
  );
}
