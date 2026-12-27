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
      <Trans id="guidedGrade.funding">
        Can the company fund its operations and planned investments?
      </Trans>
    ),
  },
  {
    id: "thesis",
    label: (
      <Trans id="guidedGrade.thesisEvidence">
        After considering contrary evidence, does the investment case still
        hold?
      </Trans>
    ),
  },
];

/** An optional, subjective rubric. Applying it is a separate decision. */
export function GuidedGrade({ onGrade }: { onGrade: (grade: string) => void }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [answers, setAnswers] = useState<Record<string, Answer>>({});

  const complete = QUESTIONS.every(
    (question) => answers[question.id] !== undefined,
  );
  const suggested = Object.values(answers).reduce(
    (sum, answer) => sum + ANSWERS[answer],
    0,
  );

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
          <p className="text-xs text-muted-foreground">
            <Trans id="guidedGrade.scoreHint">
              Yes adds 2 points, partly 1 and no 0. Use your own grade if any
              question does not fit this business.
            </Trans>
          </p>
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
                  setAnswers((current) => {
                    const next = { ...current };
                    if (value) next[question.id] = value as Answer;
                    else delete next[question.id];
                    return next;
                  });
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
          <div className="flex flex-wrap items-center gap-2" aria-live="polite">
            {complete ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  onGrade(String(suggested));
                  setOpen(false);
                }}
              >
                <Trans id="guidedGrade.apply">Use grade {suggested}</Trans>
              </Button>
            ) : null}
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={!Object.keys(answers).length}
              onClick={() => setAnswers({})}
            >
              <Trans id="guidedGrade.reset">Clear answers</Trans>
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
