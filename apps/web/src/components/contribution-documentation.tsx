import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import { CONTRIBUTION_POLICY } from "@portifolio-tracker/shared";
import { Target } from "lucide-react";
import {
  Callout,
  Definition,
  DocumentBody,
  Formula,
  Topic,
} from "@/components/documentation-primitives";
import { useAllocationListInput } from "@/lib/allocation-query";
import { trpc } from "@/lib/api";
import { formatPercentAxis } from "@/lib/format";
import { formatDecimalInput } from "@/lib/numeric-input";

/** A descriptive association after a year of observations. */
function FairValueRecord() {
  const { i18n } = useLingui();
  // Reads what the allocation already loaded; the docs never price the book.
  const allocation = trpc.allocation.list.useQuery(useAllocationListInput(), {
    enabled: false,
  });
  const skill = allocation.data?.valuationSkill;

  if (!skill) return null;

  if (skill.ic === null) {
    if (skill.pending === 0 && skill.missing === 0) return null;
    return (
      <p>
        <Trans id="guide.historyUnavailable">
          A fair value comparison needs enough quotes and a full year of
          results. Waiting for 12 months · {skill.pending}. Without usable
          prices · {skill.missing}.
        </Trans>
      </p>
    );
  }

  const ic = formatDecimalInput(Number(skill.ic).toFixed(2), i18n.locale);

  return (
    <p>
      <Trans id="guide.recordReady">
        The correlation between your estimates of discount and subsequent
        12-month price changes was {ic} across {skill.pairs} observations in{" "}
        {skill.periods} quarters. Observations can overlap. This history cannot
        establish forecasting skill.
      </Trans>
    </p>
  );
}

/** What the contribution plan does, what it ignores, and why. */
export function ContributionDocumentation() {
  const { i18n } = useLingui();
  const percent = (ratio: string) => formatPercentAxis(Number(ratio));
  const times = (value: string) => formatDecimalInput(value, i18n.locale);
  const deepFall = percent(CONTRIBUTION_POLICY.deepFall);
  const gradePause = times(CONTRIBUTION_POLICY.gradePause);
  const premium = percent(String(Number(CONTRIBUTION_POLICY.pricePause) - 1));
  const trimAbove = times(CONTRIBUTION_POLICY.trimAbove);
  const trimTo = times(CONTRIBUTION_POLICY.trimTo);

  const { gradeMaxAge, fairValueMaxAge, maxOrders } = CONTRIBUTION_POLICY;
  return (
    <DocumentBody>
      <Callout
        icon={Target}
        title={
          <Trans id="guide.title">Use the targets you chose in advance</Trans>
        }
      >
        <Trans id="guide.summary">
          Start with what you can set aside after expenses and emergency
          savings. The planner ranks the gaps in your allocation. Your choices
          of assets and targets still determine your exposure to losses.
        </Trans>
      </Callout>

      <Topic
        title={
          <Trans id="documentation.plan.stepsTitle">
            How a contribution is split
          </Trans>
        }
      >
        <Definition
          term={<Trans id="documentation.plan.cashTerm">1. Cash counts</Trans>}
        >
          <Trans id="guide.cash">
            Cash includes liquid investments such as Tesouro Selic. Its target
            is whatever your other targets leave up to 100%. You can exclude it
            once. Reusing existing cash is off by default and can only draw on
            the surplus above the target after the deposit.
          </Trans>
          <p className="mt-2">
            <Trans id="guide.keep">
              Enter a maximum to use or the balance you want to keep for this
              deposit. Check the estimated cash left after the purchases.
              Changing this limit leaves future targets alone.
            </Trans>
          </p>
        </Definition>
        <Definition
          term={
            <Trans id="documentation.plan.fillTerm">
              2. Emptiest target first
            </Trans>
          }
        >
          <Trans id="guide.fill">
            An asset at 3% with a target of 6% is halfway there. It gets
            priority over one at 8% with a target of 10%. When both reach the
            same fraction of their targets they share new money proportionally.
          </Trans>
        </Definition>
        <Formula>
          <Trans id="documentation.plan.fillFormula">
            filled = current weight ÷ target weight
          </Trans>
        </Formula>
        <Definition
          term={
            <Trans id="guide.boundsTitle">
              3. Check the asset and its class
            </Trans>
          }
        >
          <Trans id="guide.bounds">
            The purchase must fit the gap for both the asset and its class,
            using the portfolio value after the deposit. A large holding can use
            up the whole class budget. Exposure inside funds may overlap. A
            missing price on any holding puts the entire plan on hold.
          </Trans>
        </Definition>
        <Definition
          term={
            <Trans id="guide.ordersTitle">4. Check what you can place</Trans>
          }
        >
          <Trans id="guide.orders">
            The default prefers {maxOrders} orders. A large deposit may need
            more. A firm cap counts purchases separately from cash and can move
            you further from your targets. Compare the cost of exchanging
            currency, cash and distance before choosing.
          </Trans>
        </Definition>
        <Formula>
          <Trans id="guide.distance">
            Distance = half the sum of absolute gaps between portfolio weights
            and target weights
          </Trans>
        </Formula>
        <p>
          <Trans id="guide.reconcile">
            The checklist records only what you confirm. Enter the broker’s
            actual units, price, fees and exchange rate. Skip a purchase if you
            import the same trade from a broker note. Check the monthly estimate
            against your statement when sales, transfers or imports distort it.
          </Trans>
        </p>
      </Topic>

      <Topic
        title={
          <Trans id="documentation.plan.pauseTitle">
            When it asks before buying
          </Trans>
        }
      >
        <p>
          <Trans id="guide.pause">
            New purchases wait after a fall of at least {deepFall} over 12
            months, a grade below {gradePause} up to {gradeMaxAge} quarters old,
            or a price at least {premium} above a fair value up to{" "}
            {fairValueMaxAge} quarters old. These cutoffs are product rules.
            Missing history leaves that check unavailable.
          </Trans>
        </p>
        <p>
          <Trans id="guide.exception">
            For a one-time exception, compare the proposed purchase with the
            evidence against it. Record your reason. The original target and
            class limits still apply. The app never places orders.
          </Trans>
        </p>
      </Topic>

      <Topic
        title={
          <Trans id="documentation.plan.sizeTitle">
            When a position is too large
          </Trans>
        }
      >
        <p>
          <Trans id="guide.leaders">
            The summary compares your largest direct stock or BDR and up to
            three leading tickers across current, projected and target weights.
            Each code counts separately. Use Adjust targets to test a drop in a
            leading position.
          </Trans>
        </p>
        <p>
          <Trans id="guide.size">
            Above {trimAbove} times the target, compare how regular deposits
            could dilute a position with a hypothetical sale to {trimTo} times
            the target. The first estimate holds prices and FX constant. The
            second does not establish what taxes you owe.
          </Trans>
        </p>
      </Topic>

      <Topic
        title={<Trans id="guide.research">What the research can tell us</Trans>}
      >
        <p>
          <Trans id="guide.evidence">
            Brokerage studies document purchases driven by attention, reluctance
            to realize losses and lower net returns among very active traders.
            That motivates reviewing evidence before price changes and avoiding
            automatic sales. Rebalancing can control exposure without improving
            returns.
          </Trans>
        </p>
        <p>
          <Trans id="guide.defaults">
            Studies of US investors have documented concentrated portfolios and
            a tendency to keep preset choices. The planner shows leading
            positions and leaves cash reuse blank. It sets no universal
            concentration limit.
          </Trans>
        </p>
        <ul className="list-disc space-y-1 pl-5 text-foreground [&_a]:underline [&_a]:underline-offset-4">
          <li>
            <a
              href="https://doi.org/10.1093/rfs/hhm079"
              target="_blank"
              rel="noreferrer"
            >
              Barber &amp; Odean (2008) · The Review of Financial Studies
            </a>
          </li>
          <li>
            <a
              href="https://doi.org/10.1111/0022-1082.00072"
              target="_blank"
              rel="noreferrer"
            >
              Odean (1998) · The Journal of Finance
            </a>
          </li>
          <li>
            <a
              href="https://doi.org/10.1111/0022-1082.00226"
              target="_blank"
              rel="noreferrer"
            >
              Barber &amp; Odean (2000) · The Journal of Finance
            </a>
          </li>
          <li>
            <a
              href="https://doi.org/10.1057/s41260-020-00183-0"
              target="_blank"
              rel="noreferrer"
            >
              Horn &amp; Oehler (2020) · Journal of Asset Management
            </a>
          </li>
          <li>
            <a
              href="https://doi.org/10.1093/rof/rfn005"
              target="_blank"
              rel="noreferrer"
            >
              Goetzmann &amp; Kumar (2008) · Review of Finance
            </a>
          </li>
          <li>
            <a
              href="https://doi.org/10.1162/003355301753265543"
              target="_blank"
              rel="noreferrer"
            >
              Madrian &amp; Shea (2001) · The Quarterly Journal of Economics
            </a>
          </li>
        </ul>
        <p>
          <Trans id="guide.uncertainty">
            These studies did not test this planner. A high grade, a fair value
            estimate or a recent price gain never earns an asset extra money.
          </Trans>
        </p>
        <FairValueRecord />
      </Topic>
    </DocumentBody>
  );
}
