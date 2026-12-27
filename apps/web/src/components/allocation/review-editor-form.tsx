import { t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import type { AssetReview } from "@portifolio-tracker/shared";
import {
  fairValueRefSchema,
  fairValueSchema,
  gradeSchema,
  REVIEW_NOTES_MAX,
} from "@portifolio-tracker/shared";
import { ExternalLink } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { GuidedGrade } from "@/components/allocation/guided-grade";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { formatDecimalInput, parseDecimalInput } from "@/lib/numeric-input";
import { cn } from "@/lib/utils";

export type ReviewSaveInput = {
  ticker: string;
  period: string;
  grade: string | null;
  notes: string | null;
  fairValue: string | null;
  fairValueRef: string | null;
  watchNext: boolean;
};

/** A cell stays open until the mutation confirms that the server saved it. */
export type SaveReview = (
  input: ReviewSaveInput,
  options?: { onSuccess: () => void },
) => void;
export type RemoveReview = (
  input: { ticker: string; period: string },
  options?: { onSuccess: () => void },
) => void;

export function ReviewEditorForm({
  ticker,
  period,
  review,
  saving = false,
  layout = "compact",
  showHint = true,
  guided = false,
  saveLabel,
  onSave,
  onRemove,
  onCancel,
  onDirtyChange,
}: {
  onDirtyChange?: (dirty: boolean) => void;
  ticker: string;
  period: string;
  review: AssetReview | undefined;
  saving?: boolean;
  layout?: "compact" | "wide";
  showHint?: boolean;
  /** Offers short questions that work out a starting grade. */
  guided?: boolean;
  saveLabel?: ReactNode;
  onSave: (input: ReviewSaveInput) => void;
  onRemove: (input: { ticker: string; period: string }) => void;
  onCancel?: () => void;
}) {
  const { i18n } = useLingui();
  const fieldId = `${ticker}-${period}`;
  const wide = layout === "wide";
  const [grade, setGrade] = useState(
    formatDecimalInput(review?.grade ?? null, i18n.locale),
  );
  const [notes, setNotes] = useState(review?.notes ?? "");
  const [fairValue, setFairValue] = useState(
    formatDecimalInput(review?.fairValue ?? null, i18n.locale),
  );
  const [fairValueRef, setFairValueRef] = useState(review?.fairValueRef ?? "");
  const [watchNext, setWatchNext] = useState(review?.watchNext ?? false);
  const [invalidGrade, setInvalidGrade] = useState(false);
  const [invalidFairValue, setInvalidFairValue] = useState(false);
  const [invalidFairValueRef, setInvalidFairValueRef] = useState(false);

  const [contrary, setContrary] = useState("");
  const [nextCheck, setNextCheck] = useState("");
  const counter = contrary.trim();
  const check = nextCheck.trim();
  const trimmedNotes = [
    notes.trim(),
    counter
      ? i18n._(
          t({
            id: "reviews.counterNote",
            message: `Contrary evidence — ${counter}`,
          }),
        )
      : "",
    check
      ? i18n._(t({ id: "reviews.nextNote", message: `Next check — ${check}` }))
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  const overLimit = trimmedNotes.length > REVIEW_NOTES_MAX;
  const [confirmClear, setConfirmClear] = useState(false);
  const empty = !(
    grade.trim() ||
    trimmedNotes ||
    fairValue.trim() ||
    fairValueRef.trim() ||
    watchNext
  );
  const hasFairValueRef = (review?.fairValueRef ?? "").trim().length > 0;

  const dirty =
    grade !== formatDecimalInput(review?.grade ?? null, i18n.locale) ||
    notes !== (review?.notes ?? "") ||
    counter !== "" ||
    check !== "" ||
    fairValue !== formatDecimalInput(review?.fairValue ?? null, i18n.locale) ||
    fairValueRef !== (review?.fairValueRef ?? "") ||
    watchNext !== (review?.watchNext ?? false);
  useEffect(() => onDirtyChange?.(dirty), [dirty, onDirtyChange]);

  function save() {
    if (empty || saving || overLimit) return;
    const parsedGrade =
      grade.trim().length === 0 ? null : parseDecimalInput(grade);
    const parsedFairValue =
      fairValue.trim().length === 0 ? null : parseDecimalInput(fairValue);
    const trimmedRef = fairValueRef.trim();
    const parsedFairValueRef = trimmedRef.length === 0 ? null : trimmedRef;

    let hasError = false;

    if (
      grade.trim().length > 0 &&
      !gradeSchema.safeParse(parsedGrade).success
    ) {
      setInvalidGrade(true);
      hasError = true;
    }

    if (
      fairValue.trim().length > 0 &&
      (parsedFairValue === null ||
        !fairValueSchema.safeParse(parsedFairValue).success)
    ) {
      setInvalidFairValue(true);
      hasError = true;
    }

    if (
      parsedFairValueRef !== null &&
      !fairValueRefSchema.safeParse(parsedFairValueRef).success
    ) {
      setInvalidFairValueRef(true);
      hasError = true;
    }

    if (hasError) {
      return;
    }

    onSave({
      ticker,
      period,
      grade: parsedGrade,
      notes: trimmedNotes.length === 0 ? null : trimmedNotes,
      fairValue: parsedFairValue,
      fairValueRef: parsedFairValueRef,
      watchNext,
    });
  }

  const fields = (
    <>
      <div className="space-y-1.5">
        <Label htmlFor={`grade-${fieldId}`} className="text-xs">
          <Trans id="allocation.reviewGrade">Grade (0–10)</Trans>
        </Label>
        <Input
          id={`grade-${fieldId}`}
          value={grade}
          inputMode="decimal"
          aria-invalid={invalidGrade}
          placeholder="—"
          className="h-8"
          onChange={(event) => {
            setGrade(event.target.value);
            setInvalidGrade(false);
          }}
        />
        {invalidGrade ? (
          <p className="text-xs text-destructive">
            <Trans id="allocation.reviewGradeInvalid">
              Use a grade between 0 and 10.
            </Trans>
          </p>
        ) : null}
        {guided ? (
          <GuidedGrade
            onGrade={(value) => {
              setGrade(formatDecimalInput(value, i18n.locale));
              setInvalidGrade(false);
            }}
          />
        ) : null}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor={`fair-value-${fieldId}`} className="text-xs">
          <Trans id="allocation.reviewFairValue">Fair value</Trans>
        </Label>
        <Input
          id={`fair-value-${fieldId}`}
          value={fairValue}
          inputMode="decimal"
          aria-invalid={invalidFairValue}
          placeholder="—"
          className="h-8"
          onChange={(event) => {
            setFairValue(event.target.value);
            setInvalidFairValue(false);
          }}
        />
        {invalidFairValue ? (
          <p className="text-xs text-destructive">
            <Trans id="allocation.reviewFairValueInvalid">
              Use a positive fair value.
            </Trans>
          </p>
        ) : null}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor={`fair-value-ref-${fieldId}`} className="text-xs">
          <Trans id="allocation.reviewFairValueRef">Reference link</Trans>
        </Label>
        <Input
          id={`fair-value-ref-${fieldId}`}
          value={fairValueRef}
          inputMode="url"
          type="url"
          aria-invalid={invalidFairValueRef}
          placeholder="https://…"
          className="h-8"
          onChange={(event) => {
            setFairValueRef(event.target.value);
            setInvalidFairValueRef(false);
          }}
        />
        {invalidFairValueRef ? (
          <p className="text-xs text-destructive">
            <Trans id="allocation.reviewFairValueRefInvalid">
              Use a full http(s) link.
            </Trans>
          </p>
        ) : null}
        {hasFairValueRef && review?.fairValueRef ? (
          <a
            href={review.fairValueRef}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
          >
            <ExternalLink className="size-3" aria-hidden="true" />
            <Trans id="allocation.reviewFairValueRefOpen">Open reference</Trans>
          </a>
        ) : null}
      </div>
    </>
  );

  const notesField = (
    <div className={cn("min-w-0 space-y-1.5", wide && "flex min-h-0 flex-col")}>
      <Label htmlFor={`notes-${fieldId}`} className="text-xs">
        <Trans id="allocation.reviewNotes">Notes</Trans>
      </Label>
      <Textarea
        id={`notes-${fieldId}`}
        value={notes}
        rows={wide ? 5 : 4}
        maxLength={REVIEW_NOTES_MAX}
        aria-invalid={overLimit}
        placeholder={i18n._(
          t({
            id: "reviews.reportPrompt",
            message:
              "Which facts in the report changed your view? What supports your assessment?",
          }),
        )}
        className={cn(
          "text-sm",
          wide ? "min-h-28 max-h-72 flex-1" : "max-h-56",
        )}
        onChange={(event) => setNotes(event.target.value)}
      />
      <details className="min-w-0 space-y-2 pt-1 text-xs">
        <summary className="cursor-pointer rounded-sm font-medium focus-visible:outline-ring">
          <Trans id="reviews.opposite">Consider the opposite case</Trans>
        </summary>
        <Label htmlFor={`risk-${fieldId}`} className="text-xs">
          <Trans id="reviews.counterQuestion">
            What evidence weakens your assessment?
          </Trans>
        </Label>
        <Textarea
          id={`risk-${fieldId}`}
          rows={2}
          className="max-h-32 min-h-14 text-sm"
          value={contrary}
          maxLength={REVIEW_NOTES_MAX}
          aria-invalid={overLimit}
          onChange={(event) => setContrary(event.target.value)}
        />
        <Label htmlFor={`next-${fieldId}`} className="text-xs">
          <Trans id="reviews.checkQuestion">
            What will you check in the next report?
          </Trans>
        </Label>
        <Textarea
          id={`next-${fieldId}`}
          rows={2}
          className="max-h-32 min-h-14 text-sm"
          value={nextCheck}
          maxLength={REVIEW_NOTES_MAX}
          aria-invalid={overLimit}
          onChange={(event) => setNextCheck(event.target.value)}
        />
        <p className="text-muted-foreground">
          <Trans id="reviews.appendNote">
            Answers are added to your notes when saved.
          </Trans>
        </p>
      </details>
      {overLimit ? (
        <p role="alert" className="text-xs text-destructive">
          <Trans id="reviews.notesOver">
            Notes and answers total {trimmedNotes.length} characters. Use at
            most {REVIEW_NOTES_MAX}.
          </Trans>
        </p>
      ) : null}
    </div>
  );

  return (
    <fieldset className="min-w-0 space-y-3" disabled={saving}>
      {showHint ? (
        <p className="text-xs text-muted-foreground">
          <Trans id="allocation.reviewHintV4">
            Grades and fair values are your record of the company. A low grade
            or a price well above your fair value puts new contributions on
            hold; neither changes the target.
          </Trans>
        </p>
      ) : null}

      {wide ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="space-y-3">{fields}</div>
          {notesField}
        </div>
      ) : (
        <>
          {fields}
          {notesField}
        </>
      )}

      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <Label htmlFor={`watch-next-${fieldId}`} className="text-xs">
            <Trans id="allocation.reviewWatchNext">Watch next quarter</Trans>
          </Label>
          <p className="text-[11px] leading-snug text-muted-foreground">
            <Trans id="allocation.reviewWatchNextHelp">
              Flags the next quarter so you remember to follow this thesis.
            </Trans>
          </p>
        </div>
        <Switch
          id={`watch-next-${fieldId}`}
          checked={watchNext}
          onCheckedChange={setWatchNext}
        />
      </div>

      {confirmClear ? (
        <div className="space-y-2 rounded-lg border p-3 text-xs">
          <p role="alert">
            <Trans id="reviews.confirmClear">
              Remove the grade, notes, fair value and reminder for {ticker} this
              quarter?
            </Trans>
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setConfirmClear(false)}
            >
              <Trans id="common.cancel">Cancel</Trans>
            </Button>
            <Button
              type="button"
              size="sm"
              variant="destructive"
              onClick={() => {
                setConfirmClear(false);
                onRemove({ ticker, period });
              }}
            >
              <Trans id="reviews.clearThisQuarter">Remove review</Trans>
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={!review || saving}
            onClick={() => setConfirmClear(true)}
          >
            <Trans id="allocation.reviewClear">Clear</Trans>
          </Button>
          <div className="flex items-center gap-2">
            {onCancel ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={saving}
                onClick={onCancel}
              >
                <Trans id="common.cancel">Cancel</Trans>
              </Button>
            ) : null}
            <Button
              type="button"
              size="sm"
              disabled={saving || empty || overLimit}
              onClick={save}
            >
              {grade.trim() && saveLabel ? (
                saveLabel
              ) : (
                <Trans id="allocation.reviewSave">Save</Trans>
              )}
            </Button>
          </div>
        </div>
      )}
    </fieldset>
  );
}
