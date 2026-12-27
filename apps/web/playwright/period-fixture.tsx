import { I18nProvider } from "@lingui/react";
import { useEffect, useState } from "react";
import {
  HistoryCoverage,
  MeasurementPeriod,
} from "@/components/performance/measurement-period";
import { type AppLocale, activateLocale, i18n } from "@/i18n";

export function PeriodFixture({
  locale = "en",
  newAccount = false,
}: {
  locale?: AppLocale;
  newAccount?: boolean;
}) {
  const [ready, setReady] = useState(false);
  const [afterMonth, setAfterMonth] = useState<string>();
  useEffect(() => {
    void activateLocale(locale).then(() => setReady(true));
  }, [locale]);
  if (!ready) return null;
  const windowBaseline = "2025-12-31";
  return (
    <I18nProvider i18n={i18n}>
      <main className="space-y-4 p-4">
        <MeasurementPeriod
          data={{
            measurement: {
              firstDay: newAccount ? "2026-03-04" : "2026-01-03",
              firstDayAssets: 9,
              closingMonths: newAccount ? [] : ["2026-01", "2026-02"],
              windowBaseline,
              baselineAsOf:
                afterMonth === "2026-01"
                  ? "2026-01-31"
                  : afterMonth
                    ? "2026-02-28"
                    : windowBaseline,
            },
            opening: { marketValue: afterMonth ? "1000.00" : "0.00" },
            summary: {
              asOf: "2026-03-26",
              displayCurrency: "BRL",
            },
          }}
          afterMonth={afterMonth}
          onChange={setAfterMonth}
          pending={false}
        />
        <HistoryCoverage
          quotes={{ missing: ["CST3"], manual: ["MANU"], carried: ["PREV"] }}
        />
      </main>
    </I18nProvider>
  );
}
