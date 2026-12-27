import {
  assetClassSchema,
  currencySchema,
  isoDate,
  nonNegativeDecimal,
  positiveDecimal,
  quoteObservationSchema,
} from "@portifolio-tracker/shared";
import { useCallback, useEffect, useMemo, useState } from "react";
import { z } from "zod";

const DRAFT_KEY_PREFIX = "portfolio.contribution.draft.v2.";

const statusSchema = z.enum(["pending", "recorded", "skipped"]);

const receiptSchema = z.object({
  amount: positiveDecimal,
  date: isoDate,
  displayAmount: nonNegativeDecimal.optional(),
});
export type DraftReceipt = z.infer<typeof receiptSchema>;

const draftOrderSchema = z.object({
  /** Becomes the trade's id, so recording a line twice makes one trade. */
  id: z.uuid(),
  ticker: z.string(),
  assetClass: assetClassSchema,
  currency: currencySchema,
  /** Planned money, in the draft's display currency. */
  amount: positiveDecimal,
  /** Planned units, `null` for an asset bought by value. */
  units: positiveDecimal.nullable(),
  /** Native price when the plan was made. */
  price: positiveDecimal.nullable(),
  /** The original source stays with the frozen price across reloads. */
  quoteObservation: quoteObservationSchema.optional(),
  /** Why the plan chose it, saved with the trade as its note. */
  reason: z.string(),
  reviewedPause: z.boolean().optional(),
  status: statusSchema,
  receipt: receiptSchema.optional(),
});

const draftSchema = z.object({
  createdAt: z.string(),
  displayCurrency: currencySchema,
  amount: positiveDecimal,
  orders: z.array(draftOrderSchema),
  /** A deposit by default. A debit always carries the frozen BRL balance. */
  cash: z
    .object({
      id: z.uuid(),
      amount: positiveDecimal,
      expectedBalanceBrl: nonNegativeDecimal.optional(),
      usdBrlRate: positiveDecimal.optional(),
      status: statusSchema,
      receipt: receiptSchema.optional(),
    })
    .nullable(),
});

export type DraftOrder = z.infer<typeof draftOrderSchema>;
export type ContributionDraft = z.infer<typeof draftSchema>;
export type DraftStatus = z.infer<typeof statusSchema>;

export function parseDraft(text: string | null): ContributionDraft | null {
  try {
    const parsed = draftSchema.safeParse(JSON.parse(text ?? "null"));

    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** One line's new status over whatever the others are by now. */
export function withStatus(
  draft: ContributionDraft,
  /** The UUID also keeps delayed cash responses out of a newer plan. */
  line: string,
  status: DraftStatus,
  receipt?: DraftReceipt,
): ContributionDraft {
  if (draft.cash?.id === line) {
    if (draft.cash.status === "recorded") return draft;
    return { ...draft, cash: { ...draft.cash, status, receipt } };
  }
  if (
    !draft.orders.some(
      (order) => order.id === line && order.status !== "recorded",
    )
  )
    return draft;
  return {
    ...draft,
    orders: draft.orders.map((order) =>
      order.id === line ? { ...order, status, receipt } : order,
    ),
  };
}

/** Whether every line was recorded or skipped. */
export function isDraftSettled(draft: ContributionDraft): boolean {
  return (
    draft.orders.every((order) => order.status !== "pending") &&
    draft.cash?.status !== "pending"
  );
}

/** A random UUID; `crypto.randomUUID` is missing on plain http. */
export function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0"));

  return [
    hex.slice(0, 4),
    hex.slice(4, 6),
    hex.slice(6, 8),
    hex.slice(8, 10),
    hex.slice(10),
  ]
    .map((part) => part.join(""))
    .join("-");
}

/**
 * The contribution being carried out. Placing orders takes minutes or days
 * and every recorded trade moves the book, so the plan is frozen here
 * instead of being recalculated under the user's feet. It is a checklist for
 * this browser, not a record: what counts is each trade in the ledger.
 *
 * Tabs share it. Each change starts from what is stored, not from what this
 * tab last drew, so two tabs never undo each other.
 */
export function useContributionDraft(userId: string) {
  const key = `${DRAFT_KEY_PREFIX}${userId}`;
  const [draft, setDraft] = useState(() => read(key));

  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === key || event.key === null) setDraft(read(key));
    };
    window.addEventListener("storage", sync);

    return () => window.removeEventListener("storage", sync);
  }, [key]);

  const store = useCallback(
    (next: ContributionDraft | null) => {
      setDraft(next);
      try {
        if (next) localStorage.setItem(key, JSON.stringify(next));
        else localStorage.removeItem(key);
      } catch {
        // The checklist still works until this page is closed.
      }
    },
    [key],
  );
  const setStatus = useCallback(
    (line: string, status: DraftStatus, receipt?: DraftReceipt) => {
      const current = read(key);
      if (current) store(withStatus(current, line, status, receipt));
      // Without storage there is a single tab, and its state is the truth.
      else
        setDraft((drawn) => drawn && withStatus(drawn, line, status, receipt));
    },
    [key, store],
  );
  /** The stored status, for a last look before something is added twice. */
  const isPending = useCallback(
    (line: string) => {
      const current = read(key);
      if (!current) return true;
      const status =
        line === current.cash?.id
          ? current.cash?.status
          : current.orders.find((order) => order.id === line)?.status;

      return status === "pending";
    },
    [key],
  );

  return useMemo(
    () => ({ draft, store, setStatus, isPending }),
    [draft, store, setStatus, isPending],
  );
}

function read(key: string): ContributionDraft | null {
  try {
    return parseDraft(localStorage.getItem(key));
  } catch {
    return null;
  }
}
