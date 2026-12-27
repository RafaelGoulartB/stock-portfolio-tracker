import { Trans } from "@lingui/react/macro";
import { Target } from "lucide-react";
import {
  Callout,
  DocumentBody,
  Formula,
  Topic,
} from "@/components/documentation-primitives";

export function GoalDocumentation() {
  return (
    <DocumentBody>
      <Callout
        icon={Target}
        title={
          <Trans id="guideGoals.choose">Start with what you can sustain</Trans>
        }
      >
        <Trans id="guideGoals.assumptions">
          Use today's purchasing power. Enter the amount left after expenses and
          reserves. Try a lower return or a pause before changing the plan. A
          projection gives no probability of reaching the goal.
        </Trans>
      </Callout>
      <Topic
        title={
          <Trans id="guideGoals.budgetTitle">
            How much is left this month?
          </Trans>
        }
      >
        <p>
          <Trans id="guideGoals.budget">
            The estimate counts purchases and fees, subtracts net sale proceeds
            and includes confirmed cash movements. Using existing cash for a
            purchase reduces the new money counted. A net withdrawal never
            raises the suggested deposit above your monthly plan.
          </Trans>
        </p>
        <p>
          <Trans id="guideGoals.statement">
            Imports and reinvestments can distort the estimate. Compare it with
            deposits minus withdrawals on your statement. A correction adjusts
            that month, leaves transactions intact and can be undone. Check
            again after adding older trades.
          </Trans>
        </p>
      </Topic>
      <Topic
        title={
          <Trans id="guideGoals.accumulateTitle">
            Will you have enough by the target date?
          </Trans>
        }
      >
        <p>
          <Trans id="guideGoals.accumulate">
            Each scenario holds the annual return after inflation, costs and
            taxes constant. Each month the balance grows or shrinks, then the
            contribution arrives. A pause skips initial payments. With a
            negative real return you can reach a goal today and fall below it by
            the deadline.
          </Trans>
        </p>
        <p>
          <Trans id="guideGoals.required">
            The required payment is the smallest amount in whole cents that
            still covers the target on the chosen date under those assumptions.
            Missing holding prices prevent a reliable projection.
          </Trans>
        </p>
      </Topic>
      <Topic
        title={
          <Trans id="guideGoals.incomeTitle">
            How long could withdrawals last?
          </Trans>
        }
      >
        <Formula>
          <Trans id="guideGoals.incomeFormula">
            capital target = monthly income × 12 ÷ annual withdrawal rate
          </Trans>
        </Formula>
        <p>
          <Trans id="guideGoals.income">
            An income goal assumes an initial withdrawal from the portfolio. It
            can require selling assets. The example rate is editable and does
            not establish how much you can safely withdraw.
          </Trans>
        </p>
        <p>
          <Trans id="guideGoals.sequence">
            Compare the same loss at the start of the first or last year. Early
            withdrawals can leave less invested for recovery. Each trial pays a
            fixed real amount at month-end and stops at the first shortfall. A
            balance of zero at the end counts as completing the trial.
          </Trans>
        </p>
        <p>
          <Trans id="guideGoals.limits">
            The trial assumes the chosen duration and return. It cannot predict
            lifespan, taxes, future exchange rates or unexpected expenses.
            Trying a scenario does not change your saved plan.
          </Trans>
        </p>
      </Topic>
      <Topic
        title={<Trans id="guide.research">What the research can tell us</Trans>}
      >
        <p>
          <Trans id="guideGoals.research">
            Projection assumptions affected saving decisions in a field
            experiment. Retirement studies also show why the timing of losses
            and the markets studied matter. These results do not establish a
            universal withdrawal rate for Brazilian investors.
          </Trans>
        </p>
        <ul className="list-disc space-y-1 pl-5 text-foreground [&_a]:underline [&_a]:underline-offset-4">
          <li>
            <a
              href="https://doi.org/10.1016/j.jpubeco.2014.08.005"
              target="_blank"
              rel="noreferrer"
            >
              Goda, Manchester &amp; Sojourner (2014) · Journal of Public
              Economics
            </a>
          </li>
          <li>
            <a
              href="https://doi.org/10.2469/faj.v73.n4.5"
              target="_blank"
              rel="noreferrer"
            >
              Clare et al. (2017) · Financial Analysts Journal
            </a>
          </li>
          <li>
            <a
              href="https://doi.org/10.1017/S1474747225000010"
              target="_blank"
              rel="noreferrer"
            >
              Anarkulova et al. (2025) · Journal of Pension Economics &amp;
              Finance
            </a>
          </li>
        </ul>
      </Topic>
    </DocumentBody>
  );
}
