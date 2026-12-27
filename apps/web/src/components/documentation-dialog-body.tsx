import { msg } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import { useRouterState } from "@tanstack/react-router";
import {
  BookOpen,
  Calculator,
  ChartLine,
  type LucideIcon,
  Search,
  ShieldCheck,
  Target,
  WalletCards,
} from "lucide-react";
import { useId, useState } from "react";
import { ContributionDocumentation } from "@/components/contribution-documentation";
import {
  Callout,
  Definition,
  DocumentBody,
  Formula,
  Topic,
} from "@/components/documentation-primitives";
import { GoalDocumentation } from "@/components/goal-documentation";
import { RiskDocumentation } from "@/components/risk-documentation";
import {
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTitleIcon,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

type DocumentationSection =
  | "contributions"
  | "goals"
  | "risk"
  | "positions"
  | "performance"
  | "comparisons";

type SectionDefinition = {
  id: DocumentationSection;
  icon: LucideIcon;
};

const SECTIONS: readonly SectionDefinition[] = [
  {
    id: "contributions",
    icon: Calculator,
  },
  { id: "goals", icon: Target },
  { id: "risk", icon: ShieldCheck },
  {
    id: "positions",
    icon: WalletCards,
  },
  {
    id: "performance",
    icon: ChartLine,
  },
  {
    id: "comparisons",
    icon: Search,
  },
];

function topicFor(pathname: string): DocumentationSection {
  switch (pathname.split("/")[1]) {
    case "goals":
      return "goals";
    case "risk":
      return "risk";
    case "performance":
      return "performance";
    case "daily":
    case "deep-finder":
    case "dividends":
      return "comparisons";
    case "transactions":
    case "positions":
    case "detailed-positions":
      return "positions";
    default:
      return "contributions";
  }
}

/** Loaded on demand. Reopening the dialog starts on the active page's topic. */
export function DocumentationDialogBody() {
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });
  const [section, setSection] = useState<DocumentationSection>(() =>
    topicFor(pathname),
  );
  const title = useId();
  const active =
    SECTIONS.find((candidate) => candidate.id === section) ?? SECTIONS[0];

  return (
    <>
      <DocumentationSidebar section={section} onSectionChange={setSection} />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <DialogHeader className="gap-1.5 border-b bg-muted/20 px-4 py-3 text-left md:px-6 md:py-5 md:pr-12">
          <DialogTitle className="flex items-center gap-3 max-md:text-base">
            <DialogTitleIcon>
              <active.icon aria-hidden="true" />
            </DialogTitleIcon>
            <span id={title}>
              <span className="max-md:sr-only">
                <Trans id="documentation.title">Documentation</Trans>
                <span className="text-muted-foreground"> / </span>
              </span>
              <DocumentationSectionLabel section={active.id} />
            </span>
          </DialogTitle>
          <DialogDescription>
            <DocumentationSectionDescription section={active.id} />
          </DialogDescription>
        </DialogHeader>
        <section
          key={section}
          aria-labelledby={title}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: Allow keyboard scrolling even when a topic contains no links.
          tabIndex={0}
          className="min-h-0 flex-1 overflow-y-auto p-4 [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:-outline-offset-2 md:px-6 md:py-5"
        >
          {section === "contributions" ? (
            <ContributionDocumentation />
          ) : section === "goals" ? (
            <GoalDocumentation />
          ) : section === "risk" ? (
            <RiskDocumentation />
          ) : section === "positions" ? (
            <PositionDocumentation />
          ) : section === "performance" ? (
            <PerformanceDocumentation />
          ) : (
            <ComparisonDocumentation />
          )}
        </section>
      </div>
    </>
  );
}

function DocumentationSidebar({
  section,
  onSectionChange,
}: {
  section: DocumentationSection;
  onSectionChange: (section: DocumentationSection) => void;
}) {
  const { i18n } = useLingui();
  const navLabel = i18n._(
    msg({
      id: "documentation.topics",
      message: "Documentation topics",
    }),
  );

  return (
    <>
      <div className="shrink-0 border-b p-2 pr-12 md:hidden">
        <Select
          value={section}
          onValueChange={(value) => {
            const selected = SECTIONS.find((item) => item.id === value);
            if (selected) onSectionChange(selected.id);
          }}
        >
          <SelectTrigger aria-label={navLabel} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {SECTIONS.map((item) => (
              <SelectItem key={item.id} value={item.id}>
                <DocumentationSectionLabel section={item.id} />
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <aside className="hidden w-60 shrink-0 flex-col overflow-y-auto border-r bg-muted/40 md:flex">
        <div className="flex items-center gap-2.5 border-b px-4 py-5 font-semibold">
          <BookOpen className="size-4" aria-hidden="true" />
          <Trans id="documentation.methodology">Methodology</Trans>
        </div>
        <nav className="flex flex-col gap-1 p-3" aria-label={navLabel}>
          {SECTIONS.map((item) => (
            <SectionButton
              key={item.id}
              item={item}
              active={section === item.id}
              onSelect={() => onSectionChange(item.id)}
            />
          ))}
        </nav>
      </aside>
    </>
  );
}

function SectionButton({
  item,
  active,
  onSelect,
}: {
  item: SectionDefinition;
  active: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex shrink-0 items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm font-medium text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring",
        active && "bg-accent text-accent-foreground",
      )}
    >
      <item.icon className="size-4 shrink-0" aria-hidden="true" />
      <DocumentationSectionLabel section={item.id} />
    </button>
  );
}

function DocumentationSectionLabel({
  section,
}: {
  section: DocumentationSection;
}) {
  switch (section) {
    case "contributions":
      return (
        <Trans id="documentation.section.contributionPlan">
          Contribution plan
        </Trans>
      );
    case "goals":
      return (
        <Trans id="documentation.section.goals">Goals and withdrawals</Trans>
      );
    case "risk":
      return <Trans id="documentation.section.risk">Portfolio risk</Trans>;
    case "positions":
      return (
        <Trans id="documentation.section.positions">
          Cost basis and P&amp;L
        </Trans>
      );
    case "performance":
      return <Trans id="documentation.section.performance">Performance</Trans>;
    case "comparisons":
      return (
        <Trans id="documentation.section.comparisons">
          Comparisons and income
        </Trans>
      );
  }
}

function DocumentationSectionDescription({
  section,
}: {
  section: DocumentationSection;
}) {
  switch (section) {
    case "contributions":
      return (
        <Trans id="documentation.section.contributionPlanDescription">
          How a contribution is split, when it asks before buying, and what it
          ignores on purpose.
        </Trans>
      );
    case "goals":
      return (
        <Trans id="documentation.section.goalsDescription">
          What changes your monthly plan and how to read the retirement
          scenarios.
        </Trans>
      );
    case "risk":
      return (
        <Trans id="documentation.section.riskDescription">
          Which holdings are measured and what a simulated loss means.
        </Trans>
      );
    case "positions":
      return (
        <Trans id="documentation.section.positionsDescription">
          Moving average cost, fees, sales, and currency consolidation.
        </Trans>
      );
    case "performance":
      return (
        <Trans id="documentation.section.performanceDescription">
          Time-weighted returns, compounding, and missing-price policy.
        </Trans>
      );
    case "comparisons":
      return (
        <Trans id="documentation.section.comparisonsDescription">
          Daily FX-inclusive change, Deep Finder baselines, and estimated
          dividend entitlement.
        </Trans>
      );
  }
}

function PositionDocumentation() {
  return (
    <DocumentBody>
      <Callout
        icon={WalletCards}
        title={
          <Trans id="documentation.positions.movingAverageTitle">
            Moving average, never FIFO
          </Trans>
        }
      >
        <Trans id="documentation.positions.movingAverageDescription">
          Every ticker is consolidated chronologically with moving average cost.
          Transactions on the same day use their creation order. Each ticker can
          use only one native currency, and currencies are never averaged
          together.
        </Trans>
      </Callout>

      <Topic
        title={
          <Trans id="documentation.positions.buysTitle">
            Buys and average price
          </Trans>
        }
      >
        <p>
          <Trans id="documentation.positions.buysDescription">
            A buy adds its gross value and fees to the cost still held. Average
            price is always the remaining cost basis divided by the remaining
            quantity.
          </Trans>
        </p>
        <Formula>
          <Trans id="documentation.formula.buyCost">
            buy cost = quantity × price + fees
          </Trans>
        </Formula>
        <Formula>
          <Trans id="documentation.formula.averagePrice">
            average price = remaining cost basis / remaining quantity
          </Trans>
        </Formula>
      </Topic>

      <Topic
        title={
          <Trans id="documentation.positions.salesTitle">
            Sales and realized P&amp;L
          </Trans>
        }
      >
        <p>
          <Trans id="documentation.positions.salesDescription">
            A sale releases cost at the moving average that existed immediately
            before that sale. Fees reduce the proceeds. Selling does not reprice
            the units that remain.
          </Trans>
        </p>
        <Formula>
          <Trans id="documentation.formula.releasedCost">
            released cost = sold quantity × current average price
          </Trans>
        </Formula>
        <Formula>
          <Trans id="documentation.formula.realizedPnl">
            realized P&amp;L = quantity × sale price - fees - released cost
          </Trans>
        </Formula>
        <p>
          <Trans id="documentation.positions.zeroQuantity">
            When quantity reaches zero, the remaining cost basis is reset to
            zero. Unrealized P&amp;L on an open position is current market value
            minus its remaining cost basis.
          </Trans>
        </p>
        <p>
          <Trans id="documentation.positions.splits">
            A recorded split or reverse split restates every earlier trade in
            today&apos;s share units, the same units the quote provider uses for
            historical prices and dividends. The money of each trade never
            changes, so the cost basis stays what you paid and the average price
            follows the new units. The asset page suggests splits Yahoo
            published, but nothing is applied until you record it.
          </Trans>
        </p>
      </Topic>

      <Topic
        title={
          <Trans id="documentation.positions.currencyTitle">
            Currency consolidation
          </Trans>
        }
      >
        <p>
          <Trans id="documentation.positions.currencyTradeFx">
            Native amounts remain in the asset&apos;s currency. Market value
            converts to the selected BRL or USD display currency at the current
            spot rate, while cost basis and realized P&amp;L use the USD/BRL of
            each trade date (the BCB PTAX sell rate unless you typed another
            rate). The moving average is kept in both currencies, so a sale
            releases the same fraction of each.
          </Trans>
        </p>
        <p>
          <Trans id="documentation.positions.fxResult">
            The open result in the display currency therefore includes the FX
            move since each purchase. FX result isolates that part: cost at
            today&apos;s rate minus cost at the trade-date rates. Trades still
            without a trade-date rate convert at today&apos;s rate until you
            fill them from Transactions.
          </Trans>
        </p>
        <p>
          <Trans id="documentation.positions.missingQuoteV6">
            Allocation weights use quoted market values. If a holding lacks a
            live or manual quote, its value is unknown. Complete the prices to
            resume contribution planning and goal projections.
          </Trans>
        </p>
      </Topic>
    </DocumentBody>
  );
}

function PerformanceDocumentation() {
  return (
    <DocumentBody>
      <Callout
        icon={ChartLine}
        title={
          <Trans id="documentation.performance.monthlyTitle">
            Monthly time-weighted performance
          </Trans>
        }
      >
        <Trans id="documentation.performance.monthlyDescription">
          The performance page uses Modified Dietz so deposits and withdrawals
          do not masquerade as investment return. Each month is calculated
          separately and then compounded.
        </Trans>
      </Callout>

      <Topic
        title={
          <Trans id="documentation.performance.cashFlowsTitle">
            Cash flows and timing
          </Trans>
        }
      >
        <p>
          <Trans id="documentation.performance.cashFlowsDescription">
            Buys are positive invested cash, including fees. Sales are negative
            invested cash, using proceeds after fees. Each flow is weighted by
            the fraction of calendar days left in that month, so a contribution
            on the last day barely affects the month&apos;s return base.
          </Trans>
        </p>
        <Formula>
          <Trans id="documentation.formula.flowWeight">
            flow weight = days remaining in period / days in period
          </Trans>
        </Formula>
        <Formula>
          <Trans id="documentation.formula.monthlyReturn">
            monthly return = (end value - start value - net flows) / (start
            value + weighted flows)
          </Trans>
        </Formula>
      </Topic>

      <Topic
        title={
          <Trans id="documentation.performance.compoundingTitle">
            Compounding, annualization, and drawdown
          </Trans>
        }
      >
        <Definition
          term={
            <Trans id="documentation.performance.cumulativeReturn">
              Cumulative return
            </Trans>
          }
        >
          <Trans id="documentation.performance.cumulativeReturnDescription">
            Multiply one plus each valid monthly return, then subtract one.
          </Trans>
        </Definition>
        <Definition
          term={
            <Trans id="documentation.performance.annualizedReturn">
              Annualized return
            </Trans>
          }
        >
          <Trans id="documentation.performance.annualizedReturnDescription">
            Restate cumulative growth to a 12-month rate. It is intentionally
            not shown for windows shorter than 6 months.
          </Trans>
        </Definition>
        <Definition
          term={
            <Trans id="documentation.performance.moneyWeightedReturn">
              Your money&apos;s return (XIRR)
            </Trans>
          }
        >
          <Trans id="documentation.performance.moneyWeightedReturnDescription">
            The yearly rate at which the value at the start of the window and
            every buy and sale, each compounded from its own day, add up to
            today&apos;s value. Unlike the time-weighted return it includes the
            timing and size of each contribution: a large deposit right before a
            fall lowers it. The gap between the two is the effect of timing. Not
            shown for windows shorter than 6 months.
          </Trans>
        </Definition>
        <Definition
          term={<Trans id="documentation.performance.drawdown">Drawdown</Trans>}
        >
          <Trans id="documentation.performance.drawdownDescription">
            The percentage distance of the compounded return index from its
            previous peak. Maximum drawdown is the deepest such decline.
          </Trans>
        </Definition>
      </Topic>

      <Topic
        title={
          <Trans id="documentation.performance.historyTitle">
            Historical prices, FX, and gaps
          </Trans>
        }
      >
        <p>
          <Trans id="documentation.performance.openingClose">
            When an import puts years of purchases on one day, choose a
            completed opening month. The next month starts from the value of the
            positions at that close. That month and earlier trades still
            determine holdings and cost. You cannot recover unrecorded returns
            or dates this way. Changing the window resets this choice.
          </Trans>
        </p>
        <p>
          <Trans id="documentation.performance.historyTradeFx">
            Month ends use the last available market close on or before the
            snapshot day. Market values are converted with the USD/BRL rate of
            that snapshot; cost basis and transaction flows use the rate of
            their own trade day. A manual FX rate has no history, so the same
            manual rate is applied to every month.
          </Trans>
        </p>
        <p>
          <Trans id="documentation.performance.liveOnly">
            Today’s portfolio value and cost include cash. Fixed income counts
            only in today’s value. Both stay out of monthly flows, returns and
            drawdowns because their balances and interest cannot be
            reconstructed from transactions alone.
          </Trans>
        </p>
        <p>
          <Trans id="documentation.performance.fallbackDescription">
            If a position has no historical price, it is carried at its
            remaining cost basis to keep the portfolio curve continuous. The
            page counts and discloses these cost-fallback positions. A month
            with a non-positive return base has no calculated return.
          </Trans>
        </p>
      </Topic>

      <Topic
        title={
          <Trans id="documentation.performance.contributionTitle">
            Result contribution
          </Trans>
        }
      >
        <p>
          <Trans id="documentation.performance.contributionDescription">
            The contribution shown for an asset or class is its unrealized
            P&amp;L divided by the entire portfolio&apos;s invested cost. It
            answers how many percentage points that item adds to the
            portfolio&apos;s open result; it is not the item&apos;s own return
            percentage.
          </Trans>
        </p>
      </Topic>
    </DocumentBody>
  );
}

function ComparisonDocumentation() {
  return (
    <DocumentBody>
      <Callout
        icon={Search}
        title={
          <Trans id="documentation.comparisons.missingDataTitle">
            Comparisons preserve missing data
          </Trans>
        }
      >
        <Trans id="documentation.comparisons.missingDataDescription">
          Deep Finder and income estimates report unavailable observations
          explicitly. A missing quote, baseline, FX rate, or provider event is
          never silently converted to zero.
        </Trans>
      </Callout>

      <Topic
        title={
          <Trans id="documentation.comparisons.dailyTitle">
            Daily performance
          </Trans>
        }
      >
        <p>
          <Trans id="documentation.comparisons.dailyDescription">
            Daily change is today&apos;s converted wealth minus yesterday&apos;s
            converted wealth. The previous close is converted at the previous
            weekday&apos;s USD/BRL rate, and today uses the live rate, so a
            foreign-currency holding includes both the asset move and the
            dollar. Switching the display currency inverts that conversion. Cash
            has no market previous close; in USD it still moves with the rate. A
            manual FX rate has no history, so both days share it.
          </Trans>
        </p>
        <Formula>
          <Trans id="documentation.formula.dailyChange">
            daily change = today (fx today) - previous close (fx yesterday)
          </Trans>
        </Formula>
        <p>
          <Trans id="documentation.comparisons.dailyPercent">
            The portfolio percentage is that change divided by yesterday&apos;s
            comparable value, including cash. It is not the same as each
            ticker&apos;s native-currency return, and it is not the open result
            against moving-average cost.
          </Trans>
        </p>
      </Topic>

      <Topic
        title={
          <Trans id="documentation.comparisons.deepFinder">Deep Finder</Trans>
        }
      >
        <Definition
          term={
            <Trans id="documentation.comparisons.costView">Cost view</Trans>
          }
        >
          <Trans id="documentation.comparisons.costViewDescription">
            Change is the open position&apos;s market value minus moving-average
            cost.
          </Trans>
        </Definition>
        <Definition
          term={
            <Trans id="documentation.comparisons.periodViews">
              Period views
            </Trans>
          }
        >
          <Trans id="documentation.comparisons.periodViewsDescription">
            The app compares today&apos;s open quantity at today&apos;s price
            with that same quantity at the baseline close. This isolates price
            movement and is not the realized performance of trades made during
            the period.
          </Trans>
        </Definition>
        <Formula>
          <Trans id="documentation.formula.periodChange">
            period change = current quantity × (current price - baseline price)
          </Trans>
        </Formula>
        <p>
          <Trans id="documentation.comparisons.baselineDescription">
            The baseline is the last available close on or before the nominal
            window start. Year to date starts from December 31 of the prior
            year. The summary percentage is value-weighted: total change divided
            by total baseline value, not an average of ticker percentages.
          </Trans>
        </p>
      </Topic>

      <Topic
        title={
          <Trans id="documentation.comparisons.dividendTitle">
            Dividend entitlement
          </Trans>
        }
      >
        <p>
          <Trans id="documentation.comparisons.dividendDescription">
            Estimated eligible quantity is the consolidated position from trades
            strictly before the ex-date. Trades on the ex-date are excluded
            because that session no longer carries the entitlement.
          </Trans>
        </p>
        <Formula>
          <Trans id="documentation.formula.estimatedIncome">
            estimated gross income = eligible quantity × amount per share
          </Trans>
        </Formula>
        <p>
          <Trans id="documentation.comparisons.dividendStatus">
            Amounts are gross estimates: withholding, broker adjustments, and
            confirmed settlement are not modeled. Future ex-dates are announced;
            a past ex-date with a future payment date is scheduled; otherwise
            the event is labeled estimated paid. That last status is an
            inference, not payment confirmation.
          </Trans>
        </p>
        <p>
          <Trans id="documentation.comparisons.dividendFx">
            Mixed-currency totals use the currently selected USD/BRL rate, not a
            historical payment-date rate. When no conversion rate is available,
            the native amount remains visible and the event is excluded from the
            converted total.
          </Trans>
        </p>
      </Topic>
    </DocumentBody>
  );
}
