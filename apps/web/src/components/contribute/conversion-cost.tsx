import { Trans } from "@lingui/react/macro";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatPreciseMoney } from "@/lib/format";
import { formatPercentInput } from "@/lib/numeric-input";
import { defaultExecutionCost } from "../../../../api/src/domain/fx-execution";

export function ConversionCost({
  text,
  onChange,
  invalid,
  executionRate,
}: {
  text: string;
  onChange: (next: string) => void;
  invalid: boolean;
  executionRate: string;
}) {
  const example = formatPercentInput(defaultExecutionCost());
  return (
    <details className="rounded-lg border px-3 py-2">
      <summary className="cursor-pointer rounded text-sm focus-visible:outline-2">
        <Trans id="contribute.fxHeading">Buying dollars</Trans>
        {" · "}
        {invalid ? (
          <span className="text-caution">
            <Trans id="contribute.fxFix">Check conversion cost</Trans>
          </span>
        ) : (
          <span className="tabular-nums">
            {formatPreciseMoney(executionRate, "BRL")}/USD
          </span>
        )}
      </summary>
      <div className="mt-3 space-y-2">
        <Label htmlFor="funding-cost" className="text-xs leading-relaxed">
          <Trans id="contribute.fxRateLabel">
            Total cost above the reference rate (%)
          </Trans>
        </Label>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            className="h-9 w-28"
            inputMode="decimal"
            autoComplete="off"
            id="funding-cost"
            placeholder={example}
            value={text}
            aria-invalid={invalid}
            aria-describedby="funding-hint"
            onChange={(event) => onChange(event.target.value)}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onChange("0")}
          >
            <Trans id="contribute.fxFree">No conversion cost</Trans>
          </Button>
          {text && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onChange("")}
            >
              <Trans id="contribute.fxReset">Restore estimate</Trans>
            </Button>
          )}
        </div>
        {invalid && (
          <p role="alert" className="text-xs text-destructive">
            <Trans id="contribute.fxInvalid">
              Enter zero or a positive percentage with up to six decimal places.
            </Trans>
          </p>
        )}
        <p
          id="funding-hint"
          className="text-xs leading-relaxed text-muted-foreground"
        >
          <Trans id="contribute.fxAssumption">
            The default is an estimate of {example}%. Enter your broker’s total
            percentage including fees and taxes to replace it for this plan.
            Existing assets keep the reference rate.
          </Trans>
        </p>
      </div>
    </details>
  );
}
