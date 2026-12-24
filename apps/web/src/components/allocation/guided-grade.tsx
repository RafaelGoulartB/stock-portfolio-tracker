import { Trans } from "@lingui/react/macro";
import { ListChecks } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

/** Points per answer; five questions of up to two points make a 0–10 grade. */
const ANSWERS = { yes: 2, partly: 1, no: 0 } as const;
type Answer = keyof typeof ANSWERS;

const QUESTIONS: { id: string; label: ReactNode }[] = [
  {
    id: "growth",
    label: (
      <Trans id="guidedGrade.growth">
        Did revenue and profit grow against the same quarter last year?
      </Trans>
    ),
  },
  {
    id: "margins",
    label: (
      <Trans id="guidedGrade.margins">Did profitability hold or improve?</Trans>
    ),
  },
  {
    id: "debt",
    label: (
      <Trans id="guidedGrade.debt">
        Is the debt comfortable for this business?
      </Trans>
    ),
  },
  {
    id: "cash",
    label: (
      <Trans id="guidedGrade.cash">
        Does the profit turn into cash, enough to pay dividends?
      </Trans>
    ),
  },
  {
    id: "thesis",
    label: (
      <Trans id="guidedGrade.thesis">
        Is the reason you own it still true?
      </Trans>
    ),
  },
];

/**
 * Five plain questions that add up to a starting grade. Asking the same
 * things every quarter is what makes one company's 8 comparable to
 * another's; the answers themselves are not stored, only the grade is.
 */
export function GuidedGrade({ onGrade }: { onGrade: (grade: string) => void }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [answers, setAnswers] = useState<Record<string, Answer>>({});

  function answer(question: string, value: Answer) {
    const next = { ...answers, [question]: value };
    setAnswers(next);

    if (QUESTIONS.every((entry) => next[entry.id] !== undefined)) {
      onGrade(
        String(
          Object.values(next).reduce((sum, entry) => sum + ANSWERS[entry], 0),
        ),
      );
    }
  }

  return (
    <div>
      <Button
        type="button"
        variant="link"
        size="sm"
        className="h-auto gap-1.5 px-0 text-xs has-[>svg]:px-0"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        <ListChecks className="size-3.5" aria-hidden="true" />
        <Trans id="guidedGrade.open">Help me choose the grade</Trans>
      </Button>
      {open ? (
        <div
          id={id}
          className="mt-2 space-y-3 rounded-lg border bg-muted/30 p-3"
        >
          {QUESTIONS.map((question) => (
            <div key={question.id} className="space-y-1.5">
              <p id={`${id}-${question.id}`} className="text-xs">
                {question.label}
              </p>
              <ToggleGroup
                type="single"
                size="sm"
                variant="outline"
                value={answers[question.id] ?? ""}
                aria-labelledby={`${id}-${question.id}`}
                onValueChange={(value) => {
                  if (value) answer(question.id, value as Answer);
                }}
              >
                <ToggleGroupItem value="yes" className="px-3 text-xs">
                  <Trans id="guidedGrade.yes">Yes</Trans>
                </ToggleGroupItem>
                <ToggleGroupItem value="partly" className="px-3 text-xs">
                  <Trans id="guidedGrade.partly">Partly</Trans>
                </ToggleGroupItem>
                <ToggleGroupItem value="no" className="px-3 text-xs">
                  <Trans id="guidedGrade.no">No</Trans>
                </ToggleGroupItem>
              </ToggleGroup>
            </div>
          ))}
          <p className="text-xs text-muted-foreground">
            <Trans id="guidedGrade.hint">
              Answer all five to fill in the grade. You can still change it.
            </Trans>
          </p>
        </div>
      ) : null}
    </div>
  );
}
