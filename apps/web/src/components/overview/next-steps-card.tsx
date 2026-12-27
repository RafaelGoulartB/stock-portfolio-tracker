import { plural, t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import type { NextStep } from "@portifolio-tracker/shared";
import { Link, type LinkProps } from "@tanstack/react-router";
import {
  Calculator,
  ChevronRight,
  CircleCheck,
  Flag,
  GraduationCap,
  type LucideIcon,
  RefreshCw,
  ShieldAlert,
  TrendingDown,
  TriangleAlert,
} from "lucide-react";
import type { ReactNode } from "react";
import { AssetLink } from "@/components/asset-link";
import { fillPercent } from "@/components/contribute/order-list";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatMoney, formatSignedPercent, formatWeight } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Tickers named on one step before the rest is only counted. */
const MAX_TICKERS = 5;

function TickerList({
  items,
}: {
  items: { ticker: string; detail?: string }[];
}) {
  const hidden = items.length - MAX_TICKERS;

  return (
    <ul className="mt-2 flex flex-wrap gap-1.5">
      {items.slice(0, MAX_TICKERS).map((item) => (
        <li key={item.ticker}>
          <AssetLink
            ticker={item.ticker}
            className="inline-flex items-center gap-1 rounded-md border bg-background px-2 py-0.5 text-xs font-medium hover:bg-accent"
          >
            {item.ticker}
            {item.detail ? (
              <span className="font-normal text-muted-foreground tabular-nums">
                {item.detail}
              </span>
            ) : null}
          </AssetLink>
        </li>
      ))}
      {hidden > 0 ? (
        <li className="px-1 py-0.5 text-xs text-muted-foreground">
          <Trans id="overview.moreTickers">+{hidden} more</Trans>
        </li>
      ) : null}
    </ul>
  );
}

function Step({
  icon: Icon,
  tone,
  title,
  children,
  to,
  params,
  action,
}: {
  icon: LucideIcon;
  tone: "alert" | "primary" | "default";
  title: ReactNode;
  children?: ReactNode;
  to: LinkProps["to"];
  params?: LinkProps["params"];
  action: ReactNode;
}) {
  return (
    <li className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-start">
      <span
        className={cn(
          "flex size-8 shrink-0 items-center justify-center rounded-lg border",
          tone === "alert" && "border-caution/30 bg-caution/10 text-caution",
          tone === "primary" &&
            "border-transparent bg-primary text-primary-foreground",
          tone === "default" && "bg-muted text-muted-foreground",
        )}
      >
        <Icon className="size-4" aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <h3 className="text-sm font-medium">{title}</h3>
        <div className="mt-0.5 text-sm text-muted-foreground">{children}</div>
      </div>
      <Button
        asChild
        size="sm"
        variant={tone === "primary" ? "default" : "outline"}
        className="shrink-0 self-start"
      >
        <Link to={to} params={params}>
          {action}
          <ChevronRight aria-hidden="true" />
        </Link>
      </Button>
    </li>
  );
}

function NextStepItem({ step }: { step: NextStep }) {
  const { i18n } = useLingui();

  switch (step.kind) {
    case "missing-quotes":
      return (
        <Step
          icon={TriangleAlert}
          tone="alert"
          title={i18n._(
            t({
              id: "overview.missingQuotesTitle",
              message: plural(
                { count: step.tickers.length },
                {
                  one: "# asset has no price today",
                  other: "# assets have no price today",
                },
              ),
            }),
          )}
          to="/allocation"
          action={<Trans id="overview.missingQuotesAction">Set a value</Trans>}
        >
          <Trans id="overview.missingQuotesBody">
            They are left out of the total and of every weight until a quote
            arrives or you type a value.
          </Trans>
          <TickerList items={step.tickers.map((ticker) => ({ ticker }))} />
        </Step>
      );
    case "oversized":
      return (
        <Step
          icon={ShieldAlert}
          tone="alert"
          title={i18n._(
            t({
              id: "overview.oversizedTitle",
              message: plural(
                { count: step.items.length },
                {
                  one: "# position is over twice its target",
                  other: "# positions are over twice their target",
                },
              ),
            }),
          )}
          to="/allocation"
          action={<Trans id="overview.oversizedAction">Review sizes</Trans>}
        >
          <Trans id="overview.oversizedBody">
            A single company now decides more of your result than you planned.
            Raise the target if that is what you want.
          </Trans>
          <TickerList
            items={step.items.map((item) => ({
              ticker: item.ticker,
              detail: i18n._(
                t({
                  id: "overview.oversizedDetail",
                  message: `${fillPercent(item.fill)} of target`,
                }),
              ),
            }))}
          />
        </Step>
      );
    case "contribute": {
      const remaining = formatMoney(step.remaining, step.currency);
      const planned = formatMoney(step.planned, step.currency);
      const done = formatMoney(step.done, step.currency);

      return (
        <Step
          icon={Calculator}
          tone="primary"
          title={
            <Trans id="overview.contributeTitle">
              {remaining} left of this month's contribution
            </Trans>
          }
          to="/contribute"
          action={<Trans id="overview.contributeAction">See where</Trans>}
        >
          <Trans id="overview.contributeBody">
            You planned {planned} and have added {done} so far.
          </Trans>
        </Step>
      );
    }
    case "set-goal":
      return (
        <Step
          icon={Flag}
          tone="default"
          title={<Trans id="overview.setGoalTitle">Set your goal</Trans>}
          to="/goals"
          action={<Trans id="overview.setGoalAction">Set goal</Trans>}
        >
          <Trans id="overview.setGoalBody">
            Say what income you want and how much you add each month. The app
            then tracks the month and shows when you get there.
          </Trans>
        </Step>
      );
    case "grade-results": {
      const weight = formatWeight(step.weight);

      return (
        <Step
          icon={GraduationCap}
          tone="default"
          title={i18n._(
            t({
              id: "overview.gradeTitle",
              message: plural(
                { count: step.items.length },
                {
                  one: "# company reported and has no grade",
                  other: "# companies reported and have no grade",
                },
              ),
            }),
          )}
          to="/reviews"
          action={<Trans id="overview.gradeAction">Start grading</Trans>}
        >
          <Trans id="overview.gradeBodyV4">
            They are {weight} of the portfolio. Reading the result while it is
            fresh is how you notice when the case for owning it has changed.
          </Trans>
          <TickerList items={step.items} />
        </Step>
      );
    }
    case "check-thesis": {
      const first = step.items[0];

      return (
        <Step
          icon={TrendingDown}
          tone="alert"
          title={i18n._(
            t({
              id: "overview.thesisTitle",
              message: plural(
                { count: step.items.length },
                {
                  one: "# company lost half its price in a year",
                  other: "# companies lost half their price in a year",
                },
              ),
            }),
          )}
          to="/assets/$ticker"
          params={{ ticker: first?.ticker ?? "" }}
          action={<Trans id="overview.thesisAction">Check the case</Trans>}
        >
          <Trans id="overview.thesisBody">
            Contributions wait until you say they still deserve money. A fall
            alone does not answer that.
          </Trans>
          <TickerList
            items={step.items.map((item) => ({
              ticker: item.ticker,
              detail: formatSignedPercent(item.change),
            }))}
          />
        </Step>
      );
    }
    case "revalue": {
      const first = step.items[0];

      return (
        <Step
          icon={RefreshCw}
          tone="default"
          title={i18n._(
            t({
              id: "overview.revalueTitle",
              message: plural(
                { count: step.items.length },
                {
                  one: "# fair value needs a new look",
                  other: "# fair values need a new look",
                },
              ),
            }),
          )}
          to="/assets/$ticker"
          params={{ ticker: first?.ticker ?? "" }}
          action={<Trans id="overview.revalueAction">Review value</Trans>}
        >
          <Trans id="overview.revalueBody">
            The price moved a lot since you wrote them.
          </Trans>
          <TickerList
            items={step.items.map((item) => ({
              ticker: item.ticker,
              detail: formatSignedPercent(item.change),
            }))}
          />
        </Step>
      );
    }
  }
}

/** The ordered to-do list, or a calm all-clear when nothing is pending. */
export function NextStepsCard({
  steps,
  incomplete,
}: {
  /** `null` while the portfolio is still loading. */
  steps: NextStep[] | null;
  /** True when a source failed, so an empty list proves nothing. */
  incomplete: boolean;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>
            <Trans id="overview.nextStepsTitle">What to do now</Trans>
          </h2>
        </CardTitle>
        <CardDescription>
          <Trans id="overview.nextStepsDescription">
            Most important first. Nothing here buys or sells by itself.
          </Trans>
        </CardDescription>
      </CardHeader>
      <CardContent>
        {steps === null ? (
          <div className="space-y-4">
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
        ) : steps.length > 0 ? (
          <ul className="divide-y">
            {steps.map((step) => (
              <NextStepItem key={step.kind} step={step} />
            ))}
          </ul>
        ) : incomplete ? null : (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <CircleCheck className="size-4 text-gain" aria-hidden="true" />
            <Trans id="overview.nextStepsEmpty">
              All caught up. Come back on your next payday or when a company
              reports.
            </Trans>
          </p>
        )}
        {incomplete ? (
          <p className="mt-4 text-xs text-muted-foreground first:mt-0">
            <Trans id="overview.nextStepsIncomplete">
              Some data could not be loaded, so this list may be missing items.
            </Trans>
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
