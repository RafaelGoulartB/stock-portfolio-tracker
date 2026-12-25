import {
  assetClassSchema,
  currencySchema,
  nonNegativeDecimal,
  positiveDecimal,
} from "@portifolio-tracker/shared";
import { useCallback, useState } from "react";
import { z } from "zod";

const DRAFT_KEY = "portfolio.contribution.draft.v1";

const draftOrderSchema = z.object({
  ticker: z.string(),
  assetClass: assetClassSchema,
  currency: currencySchema,
  /** Planned money, in the draft's display currency. */
  amount: positiveDecimal,
  /** Planned units and native price; `null` when the asset had no price. */
  units: positiveDecimal.nullable(),
  price: positiveDecimal.nullable(),
  /** Why the plan chose it, saved with the trade as its note. */
  reason: z.string(),
  status: z.enum(["pending", "recorded", "skipped"]),
});

const draftSchema = z.object({
  userId: z.string(),
  createdAt: z.string(),
  displayCurrency: currencySchema,
  amount: positiveDecimal,
  orders: z.array(draftOrderSchema),
  /** Money the plan keeps in cash, `null` when it keeps none. */
  reserve: z
    .object({
      amount: nonNegativeDecimal,
      status: z.enum(["pending", "recorded", "skipped"]),
    })
    .nullable(),
});

export type DraftOrder = z.infer<typeof draftOrderSchema>;
export type ContributionDraft = z.infer<typeof draftSchema>;
export type DraftStatus = DraftOrder["status"];

function readDraft(userId: string): ContributionDraft | null {
  try {
    const parsed = draftSchema.safeParse(
      JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "null"),
    );

    return parsed.success && parsed.data.userId === userId ? parsed.data : null;
  } catch {
    return null;
  }
}

/**
 * The contribution being carried out. Placing orders takes minutes or days
 * and every recorded trade moves the book, so the plan is frozen here
 * instead of being recalculated under the user's feet. It is a checklist for
 * this browser, not a record: what counts is each trade in the ledger.
 */
export function useContributionDraft(userId: string) {
  const [draft, setDraft] = useState(() => readDraft(userId));

  const store = useCallback((next: ContributionDraft | null) => {
    setDraft(next);
    try {
      if (next) localStorage.setItem(DRAFT_KEY, JSON.stringify(next));
      else localStorage.removeItem(DRAFT_KEY);
    } catch {
      // The checklist still works until this page is closed.
    }
  }, []);

  return [draft, store] as const;
}

/** Whether every line was recorded or skipped. */
export function isDraftSettled(draft: ContributionDraft): boolean {
  return (
    draft.orders.every((order) => order.status !== "pending") &&
    draft.reserve?.status !== "pending"
  );
}
