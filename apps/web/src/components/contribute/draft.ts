import {
  assetClassSchema,
  currencySchema,
  isoDate,
  nonNegativeDecimal,
  positiveDecimal,
  quoteObservationSchema,
} from "@portifolio-tracker/shared";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  plannedUsdBrlRate: positiveDecimal.optional(),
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
 * Check storage before an action, since a storage event may still be queued.
 * The API uses the line id to serialize retries of each confirmation.
 */
export function useContributionDraft(userId: string) {
  const key = `${DRAFT_KEY_PREFIX}${userId}`;
  const [seen, setSeen] = useState(() => ({
    key,
    text: read(key),
    temporary: false,
  }));
  // When storage is unavailable, this tab can still finish its own plan.
  const memory = useRef<{ key: string; text: string | null } | null>(null);
  const text = seen.key === key ? seen.text : read(key);
  const draft = useMemo(() => parseDraft(text), [text]);

  useEffect(() => {
    const sync = (event?: StorageEvent) => {
      if (event && event.key !== key && event.key !== null) return;
      memory.current = null;
      setSeen({ key, text: read(key), temporary: false });
    };
    sync();
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [key]);

  const latest = useCallback(
    () => (memory.current?.key === key ? memory.current.text : read(key)),
    [key],
  );

  const write = useCallback(
    (next: ContributionDraft | null) => {
      const text = next ? JSON.stringify(next) : null;
      try {
        if (text === null) localStorage.removeItem(key);
        else localStorage.setItem(key, text);
        memory.current = null;
      } catch {
        memory.current = { key, text };
      }
      setSeen({ key, text, temporary: memory.current !== null });
    },
    [key],
  );

  const store = useCallback(
    (next: ContributionDraft | null) => {
      // Do not overwrite a plan just started elsewhere, or discard an unseen receipt.
      const current = latest();
      if (current !== text) {
        setSeen({ key, text: current, temporary: false });
        return false;
      }
      write(next);
      return true;
    },
    [key, latest, text, write],
  );

  const setStatus = useCallback(
    (line: string, status: DraftStatus, receipt?: DraftReceipt) => {
      const current = parseDraft(latest());
      if (!current) return;
      const updated = withStatus(current, line, status, receipt);
      if (updated !== current) write(updated);
    },
    [latest, write],
  );

  const isPending = useCallback(
    (line: string) => {
      const raw = latest();
      if (raw !== text) setSeen({ key, text: raw, temporary: false });
      const current = parseDraft(raw);
      if (!current) return false;
      const status =
        line === current.cash?.id
          ? current.cash.status
          : current.orders.find((order) => order.id === line)?.status;
      return status === "pending";
    },
    [key, text, latest],
  );

  return {
    draft,
    store,
    setStatus,
    isPending,
    temporary: seen.key === key && seen.temporary,
  };
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
