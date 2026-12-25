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

/** How often the fair values were right, once a year has passed. */
function FairValueRecord() {
  const { i18n } = useLingui();
  // Reads what the allocation already loaded; the docs never price the book.
  const allocation = trpc.allocation.list.useQuery(useAllocationListInput(), {
    enabled: false,
  });
  const skill = allocation.data?.valuationSkill;

  if (!skill) return null;

  if (skill.ic === null) {
    return (
      <p>
        <Trans id="documentation.plan.recordWaiting">
          Your record so far: {skill.pending} fair values still waiting for
          their first 12 months.
        </Trans>
      </p>
    );
  }

  const ic = formatDecimalInput(Number(skill.ic).toFixed(2), i18n.locale);

  return (
    <p>
      <Trans id="documentation.plan.recordReady">
        Your record so far: correlation {ic} between discount and the next 12
        months, over {skill.pairs} reviews in {skill.periods} quarters. Above
        zero your fair values pointed the right way; around zero they did not
        help.
      </Trans>
    </p>
  );
}

/** What the contribution plan does, what it ignores, and why. */
export function ContributionDocumentation() {
  const { i18n } = useLingui();
  const percent = (ratio: string) => formatPercentAxis(Number(ratio));
  const times = (value: string) => formatDecimalInput(value, i18n.locale);
  const reserveShare = percent(CONTRIBUTION_POLICY.reserveShare);
  const deepFall = percent(CONTRIBUTION_POLICY.deepFall);
  const gradePause = times(CONTRIBUTION_POLICY.gradePause);
  const premium = percent(String(Number(CONTRIBUTION_POLICY.pricePause) - 1));
  const trimAbove = times(CONTRIBUTION_POLICY.trimAbove);
  const trimTo = times(CONTRIBUTION_POLICY.trimTo);

  return (
    <DocumentBody>
      <Callout
        icon={Target}
        title={
          <Trans id="documentation.plan.title">
            Buy what is furthest below your target
          </Trans>
        }
      >
        <Trans id="documentation.plan.summary">
          You decide what to own and how much of each. The plan only answers
          where the next money closes the largest gap. It does not try to guess
          which asset will rise.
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
          term={<Trans id="documentation.plan.reserveTerm">1. Reserve</Trans>}
        >
          <Trans id="documentation.plan.reserveBody">
            If your cash is below the reserve goal, up to {reserveShare} of the
            contribution refills it. You can change that share for each
            contribution. Cash is never part of the ranking.
          </Trans>
        </Definition>
        <Definition
          term={
            <Trans id="documentation.plan.fillTerm">
              2. Emptiest target first
            </Trans>
          }
        >
          <Trans id="documentation.plan.fillBody">
            The rest goes to the asset with the smallest share of its target
            filled until it reaches the next one, then both rise together, like
            water filling cups. Targets are read as a division of the invested
            money, so they work even when they do not add up to 100%.
          </Trans>
        </Definition>
        <Formula>
          <Trans id="documentation.plan.fillFormula">
            filled = current weight ÷ target weight
          </Trans>
        </Formula>
        <Definition
          term={
            <Trans id="documentation.plan.ordersTerm">3. Real orders</Trans>
          }
        >
          <Trans id="documentation.plan.ordersBody">
            Brazilian assets become whole shares; assets abroad accept fractions
            and pay the exchange cost. Few orders by default, because twenty
            tiny ones do almost nothing that five do not. What does not complete
            a share stays in cash.
          </Trans>
        </Definition>
      </Topic>

      <Topic
        title={
          <Trans id="documentation.plan.pauseTitle">
            When it asks before buying
          </Trans>
        }
      >
        <p>
          <Trans id="documentation.plan.pauseBody">
            An asset waits for your word when it lost {deepFall} or more in 12
            months, when your latest grade is below {gradePause}, or when the
            price is {premium} or more above your own recent fair value. This is
            a checkpoint, not a forecast: some of these recover. It never sells,
            and one click includes the asset in the contribution.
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
          <Trans id="documentation.plan.sizeBody">
            Contributions correct most of the drift by themselves. Past{" "}
            {trimAbove} times its target, the app shows what it would take to
            bring the position back to {trimTo} times, using only what fits in
            the monthly tax exemption for Brazilian shares. Selling is your
            decision: in our simulations it helped when prices went sideways and
            cost money when winners kept winning.
          </Trans>
        </p>
      </Topic>

      <Topic
        title={
          <Trans id="documentation.plan.ignoredTitle">
            What does not move money, and why
          </Trans>
        }
      >
        <p>
          <Trans id="documentation.plan.ignoredBody">
            Fair values, grades, price trend and volatility do not change the
            split. Two independent simulation studies found the same thing:
            leaning on fair values pays only if they are right more often than
            not, and nobody knows that before a year of history. They inform
            your targets, which is where a conviction belongs.
          </Trans>
        </p>
        <FairValueRecord />
      </Topic>
    </DocumentBody>
  );
}
