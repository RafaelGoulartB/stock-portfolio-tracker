import { Trans } from "@lingui/react/macro";
import {
  RISK_MONTH_WEEKS,
  RISK_WINDOW_WEEKS,
} from "@portifolio-tracker/shared";
import { ShieldCheck } from "lucide-react";
import {
  Callout,
  DocumentBody,
  Topic,
} from "@/components/documentation-primitives";

export function RiskDocumentation() {
  const weeks = RISK_WINDOW_WEEKS;
  const month = RISK_MONTH_WEEKS;
  return (
    <DocumentBody>
      <Callout
        icon={ShieldCheck}
        title={
          <Trans id="guideRisk.question">
            What if you had held today's mix?
          </Trans>
        }
      >
        <Trans id="guideRisk.window">
          Risk applies today's weights to the last {weeks} complete weeks of
          prices. It assumes weekly rebalancing and excludes dividends. Use
          Performance to study your actual transaction history.
        </Trans>
      </Callout>
      <Topic
        title={
          <Trans id="guideRisk.measureTitle">
            Check the amount measured first
          </Trans>
        }
      >
        <p>
          <Trans id="guideRisk.coverage">
            The figures cover only assets with usable weekly prices. Look for
            exclusions, including fixed income and short price histories. If any
            holding lacks a current price, the share of the whole portfolio
            covered is unknown.
          </Trans>
        </p>
        <p>
          <Trans id="guideRisk.cash">
            This test keeps cash flat in reais. In dollars its value moves with
            the exchange rate. A manual rate hides currency movements and
            prevents the exchange rate shock calculation.
          </Trans>
        </p>
      </Topic>
      <Topic
        title={
          <Trans id="guideRisk.readTitle">What made the portfolio move?</Trans>
        }
      >
        <p>
          <Trans id="guideRisk.fall">
            The worst fall runs from a prior high to a later low. The worst
            month is the weakest stretch of {month} consecutive weeks. A future
            fall can be deeper or last longer.
          </Trans>
        </p>
        <p>
          <Trans id="guideRisk.swings">
            A small position can drive a large share of weekly fluctuations. A
            negative share means it softened them in this window. Several
            tickers that moved together may provide less diversification than
            their count suggests.
          </Trans>
        </p>
      </Topic>
      <Topic
        title={
          <Trans id="guideRisk.shocksTitle">
            Compare two kinds of stress test
          </Trans>
        }
      >
        <p>
          <Trans id="guideRisk.factors">
            Risk estimates historical sensitivity to available market indexes
            and the dollar together. A missing factor can change the others'
            estimates. The calculation assumes a linear response. Relationships
            can change in a crisis.
          </Trans>
        </p>
        <p>
          <Trans id="guideRisk.targets">
            In Adjust targets, choose a class or a ticker and test a drop. Only
            that selection falls. Compare the loss at current weights with the
            loss at draft targets, using the same portfolio value. Neither
            exercise predicts the next decline.
          </Trans>
        </p>
      </Topic>
    </DocumentBody>
  );
}
