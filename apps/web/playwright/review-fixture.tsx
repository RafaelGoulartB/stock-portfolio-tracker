import { I18nProvider } from "@lingui/react";
import { useEffect, useState } from "react";
import {
  ReviewEditorForm,
  type ReviewSaveInput,
} from "@/components/allocation/review-editor-form";
import { type AppLocale, activateLocale, i18n } from "@/i18n";

export function ReviewFixture({ locale = "en" }: { locale?: AppLocale }) {
  const [ready, setReady] = useState(false);
  const [saved, setSaved] = useState<ReviewSaveInput | null>(null);
  const [removed, setRemoved] = useState(false);
  useEffect(() => {
    void activateLocale(locale).then(() => setReady(true));
  }, [locale]);
  if (!ready) return null;
  return (
    <I18nProvider i18n={i18n}>
      <main className="p-4">
        <ReviewEditorForm
          ticker="DEMO3"
          period="2026Q2"
          review={{
            period: "2026Q2",
            grade: "6.5",
            notes: "Earlier notes",
            fairValue: null,
            fairValueRef: null,
            watchNext: false,
          }}
          layout="wide"
          guided
          onSave={setSaved}
          onRemove={() => setRemoved(true)}
        />
        <output>{removed ? "removed" : saved?.notes}</output>
      </main>
    </I18nProvider>
  );
}
