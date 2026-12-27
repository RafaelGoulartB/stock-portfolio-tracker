import { t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import {
  CASH_TICKER,
  type Currency,
  weightRatio,
} from "@portifolio-tracker/shared";
import { useState } from "react";
import { assetClassText } from "@/components/asset-labels";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatMoney, formatWeightPrecise } from "@/lib/format";
import { parseMoneyInput, parsePercentInput } from "@/lib/numeric-input";
import {
  lossScenario,
  type TargetRow,
  type TargetScope,
} from "../../../../api/src/domain/targets";

export function TargetScenario({
  initialTicker,
  rows,
  currency,
  onResize,
}: {
  initialTicker: string | null;
  rows: TargetRow[];
  currency: Currency;
  onResize: (scope: TargetScope, weight: string) => void;
}) {
  const { i18n } = useLingui();
  const [selected, setSelected] = useState(
    initialTicker ? `asset-${initialTicker}` : "all",
  );
  const [text, setText] = useState("30");
  const [limit, setLimit] = useState("");
  const entries = rows.filter(
    (row) =>
      row.ticker !== CASH_TICKER &&
      (Number(row.marketValue) > 0 || row.targetWeight !== null),
  );
  const classes = [...new Set(entries.map((row) => row.assetClass))];
  const group = classes.find(
    (assetClass) => selected === `class-${assetClass}`,
  );
  const asset = entries.find((row) => selected === `asset-${row.ticker}`);
  const scope: TargetScope = group
    ? { kind: "class", assetClass: group }
    : asset
      ? { kind: "asset", ticker: asset.ticker }
      : { kind: "non-cash" };
  const shock = parsePercentInput(text);
  const budget = parseMoneyInput(limit, currency);
  const valid =
    !!shock && weightRatio.safeParse(shock).success && Number(shock) > 0;
  const invalidBudget =
    limit !== "" && (!budget || !/^\d{1,14}(\.\d{1,2})?$/.test(budget));
  const result = valid
    ? lossScenario(rows, scope, shock, invalidBudget ? null : budget)
    : null;
  const ceiling = result?.limit;
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        <Trans id="scenario.explain">
          What if the selected assets fell together? Everything else, including
          exchange rates, stays fixed. This is a stress test, not a forecast.
        </Trans>
      </p>
      <div className="grid grid-cols-[minmax(0,1fr)_6rem] items-end gap-2 sm:gap-4">
        <div className="min-w-0 space-y-2">
          <Label htmlFor="stress-scope">
            <Trans id="scenario.scope">What falls</Trans>
          </Label>
          <Select
            value={asset || group ? selected : "all"}
            onValueChange={setSelected}
          >
            <SelectTrigger id="stress-scope" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="max-h-72" position="popper">
              <SelectItem value="all">
                <Trans id="scenario.all">Everything except cash</Trans>
              </SelectItem>
              <SelectGroup>
                <SelectLabel>
                  <Trans id="targets.classes">Classes</Trans>
                </SelectLabel>
                {classes.map((c) => (
                  <SelectItem key={c} value={`class-${c}`}>
                    {assetClassText(c, i18n)}
                  </SelectItem>
                ))}
              </SelectGroup>
              <SelectGroup>
                <SelectLabel>
                  <Trans id="targets.assets">Assets</Trans>
                </SelectLabel>
                {entries.map(({ ticker }) => (
                  <SelectItem key={ticker} value={`asset-${ticker}`}>
                    {ticker}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="stress-drop">
            <Trans id="scenario.drop">Drop (%)</Trans>
          </Label>
          <Input
            id="stress-drop"
            autoComplete="off"
            inputMode="decimal"
            value={text}
            aria-invalid={!valid}
            onChange={(e) => setText(e.target.value)}
          />
        </div>
      </div>
      {!valid ? (
        <p role="alert" className="text-xs text-destructive">
          <Trans id="scenario.invalid">
            Use a drop greater than 0% and at most 100%.
          </Trans>
        </p>
      ) : null}
      {result ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2" aria-live="polite">
            {[result.current, result.planned].map((value, index) => (
              <div
                className="space-y-1.5 rounded-xl border bg-muted/25 p-3"
                key={index === 0 ? "current" : "planned"}
              >
                <p className="text-xs font-medium text-muted-foreground">
                  {index === 0 ? (
                    <Trans id="scenario.current">Loss at today's weights</Trans>
                  ) : (
                    <Trans id="scenario.planned">Loss at draft targets</Trans>
                  )}
                </p>
                {value ? (
                  <>
                    <div className="flex flex-wrap items-baseline justify-between gap-x-2 tabular-nums">
                      <p className="text-lg font-semibold">
                        {value.amount === null
                          ? "—"
                          : formatMoney(value.amount, currency)}
                      </p>
                      <span className="text-sm">
                        {formatWeightPrecise(value.loss)}
                      </span>
                    </div>
                    <div
                      aria-hidden="true"
                      className="h-1.5 overflow-hidden rounded-full bg-muted"
                    >
                      <div
                        className="h-full rounded-full bg-caution"
                        style={{ width: `${Number(value.loss) * 100}%` }}
                      />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      <Trans id="scenario.exposure">
                        {formatWeightPrecise(value.weight)} of the portfolio
                        exposed
                      </Trans>
                    </p>
                  </>
                ) : (
                  <p className="text-sm">
                    <Trans id="scenario.unavailable">
                      A positive, fully priced portfolio is needed for amounts.
                    </Trans>
                  </p>
                )}
              </div>
            ))}
          </div>
          {result.current ? (
            <div className="space-y-3">
              <div className="space-y-2">
                <Label htmlFor="stress-limit">
                  <Trans id="scenario.tolerance">
                    How much could you afford to lose here in {currency}?
                  </Trans>
                </Label>
                <Input
                  id="stress-limit"
                  className="max-w-60"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder={i18n._(
                    t({ id: "scenario.optional", message: "Optional amount" }),
                  )}
                  value={limit}
                  onChange={(e) => setLimit(e.target.value)}
                  aria-invalid={invalidBudget}
                />
                {invalidBudget ? (
                  <p role="alert" className="text-xs text-destructive">
                    <Trans id="scenario.invalidBudget">
                      Use zero or a positive amount with up to two decimals.
                    </Trans>
                  </p>
                ) : null}
              </div>
              {ceiling ? (
                <div className="space-y-2 rounded-lg border px-3 py-2.5 text-sm">
                  <p aria-live="polite">
                    {ceiling.exceeds ? (
                      <Trans id="scenario.exceeds">
                        The draft exceeds this loss budget. In this scenario,
                        the selected assets could make up at most{" "}
                        {formatWeightPrecise(ceiling.weight)} of the portfolio.
                      </Trans>
                    ) : (
                      <Trans id="scenario.within">
                        The draft fits your budget for this scenario. The
                        exposure limit here is{" "}
                        {formatWeightPrecise(ceiling.weight)}.
                      </Trans>
                    )}
                  </p>
                  {ceiling.exceeds ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-auto min-h-9 whitespace-normal py-2"
                      onClick={() => onResize(scope, ceiling.weight)}
                    >
                      <Trans id="scenario.reduce">
                        Try this limit and leave the rest in cash
                      </Trans>
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
          <p className="text-xs text-muted-foreground">
            <Trans id="scenario.limits">
              Both estimates use today's portfolio value. A larger drop,
              currency changes or losses in other assets could cost more. Saving
              targets never sells holdings.
            </Trans>
          </p>
        </>
      ) : null}
    </div>
  );
}
