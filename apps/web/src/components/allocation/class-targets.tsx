import { t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import { type AssetClass, weightRatio } from "@portifolio-tracker/shared";
import { Pencil } from "lucide-react";
import { useState } from "react";
import { AssetClassLabel, assetClassText } from "@/components/asset-labels";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { formatWeightPrecise } from "@/lib/format";
import { formatPercentInput, parsePercentInput } from "@/lib/numeric-input";
import type {
  TargetScope,
  targetClasses,
} from "../../../../api/src/domain/targets";

type Mix = ReturnType<typeof targetClasses>;
type OnResize = (scope: TargetScope, target: string) => void;

function ResizeClass({
  assetClass,
  target,
  onResize,
}: {
  assetClass: AssetClass;
  target: string;
  onResize: OnResize;
}) {
  const { i18n } = useLingui();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const value = parsePercentInput(text);
  const valid = value !== null && weightRatio.safeParse(value).success;
  const name = assetClassText(assetClass, i18n);
  return (
    <Popover
      modal
      open={open}
      onOpenChange={(next) => {
        if (next) setText(formatPercentInput(target, i18n.locale));
        setOpen(next);
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="w-full justify-between gap-1 px-2 tabular-nums"
          aria-label={i18n._(
            t({
              id: "targets.editClass",
              message: `Adjust ${name} from ${formatWeightPrecise(target)}`,
            }),
          )}
        >
          {formatWeightPrecise(target)}
          <Pencil aria-hidden="true" className="size-3 text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="max-w-[calc(100vw-2rem)]">
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (!valid) return;
            onResize({ kind: "class", assetClass }, value);
            setOpen(false);
          }}
        >
          <Label htmlFor="class-total">
            <Trans id="targets.classGoal">Target for {name} (%)</Trans>
          </Label>
          <Input
            id="class-total"
            inputMode="decimal"
            autoComplete="off"
            value={text}
            aria-invalid={!valid}
            onChange={(e) => setText(e.target.value)}
            onFocus={(e) => e.target.select()}
          />
          {!valid ? (
            <p role="alert" className="text-xs text-destructive">
              <Trans id="targets.invalid">
                Use a percentage between 0 and 100.
              </Trans>
            </p>
          ) : null}
          <p className="text-xs text-muted-foreground">
            {assetClass === "cash" ? (
              <Trans id="targets.classCash">
                All positive targets will resize proportionally. Cash is still
                the remainder.
              </Trans>
            ) : (
              <Trans id="targets.classOnly">
                Only positive targets in this class will change. Review the new
                split before saving.
              </Trans>
            )}
          </p>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setOpen(false)}
            >
              <Trans id="targets.abort">Cancel</Trans>
            </Button>
            <Button type="submit" size="sm" disabled={!valid}>
              <Trans id="targets.apply">Apply to draft</Trans>
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}

export function ClassTargets({
  mix,
  onResize,
  onAssets,
}: {
  mix: Mix;
  onResize: OnResize;
  onAssets: (assetClass: AssetClass) => void;
}) {
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        <Trans id="targets.classHint">
          Adjust a class to keep the proportions between its assets. Choose
          individual targets first for an empty class.
        </Trans>
      </p>
      <div className="grid grid-cols-[1fr_4rem_6rem] items-center gap-2 text-right text-xs text-muted-foreground">
        <span className="text-left">
          <Trans id="contribute.class">Class</Trans>
        </span>
        <span>
          <Trans id="targets.colToday">Today</Trans>
        </span>
        <span>
          <Trans id="targets.colTarget">Target</Trans>
        </span>
      </div>
      <ul className="divide-y">
        {mix.groups.map(({ assetClass, current, target, members }) => {
          const canResize =
            assetClass === "cash" ? Number(mix.total) > 0 : members > 0;
          return (
            <li
              key={assetClass}
              className="grid grid-cols-[minmax(0,1fr)_4rem_6rem] items-center gap-2 py-2.5 text-sm tabular-nums"
            >
              <div>
                <p className="font-medium">
                  <AssetClassLabel assetClass={assetClass} />
                </p>
                <div
                  aria-hidden="true"
                  className="relative mt-1.5 h-1.5 rounded-full bg-muted sm:mr-5"
                >
                  <div
                    className="h-full rounded-full bg-primary/55"
                    style={{
                      width: `${Math.min(100, Number(current) * 100)}%`,
                    }}
                  />
                  <span
                    className="absolute -top-0.5 h-2.5 w-0.5 -translate-x-1/2 bg-foreground"
                    style={{ left: `${Math.min(100, Number(target) * 100)}%` }}
                  />
                </div>
              </div>
              <span className="text-right text-muted-foreground">
                {current === null ? "—" : formatWeightPrecise(current)}
              </span>
              {canResize ? (
                <ResizeClass
                  assetClass={assetClass}
                  target={target}
                  onResize={onResize}
                />
              ) : assetClass === "cash" ? (
                <span className="text-right">
                  {formatWeightPrecise(target)}
                </span>
              ) : (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => onAssets(assetClass)}
                >
                  <Trans id="targets.choose">Choose</Trans>
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-muted-foreground">
        <Trans id="targets.lookThrough">
          Classes follow your asset labels. An ETF can hold the same companies
          as your other investments.
        </Trans>
      </p>
    </div>
  );
}
