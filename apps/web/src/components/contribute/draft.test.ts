import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  type ContributionDraft,
  isDraftSettled,
  newId,
  parseDraft,
  withStatus,
} from "./draft";

const order = (id: string): ContributionDraft["orders"][number] => ({
  id,
  ticker: "ITUB3",
  assetClass: "stock_br",
  currency: "BRL",
  amount: "300",
  units: "10",
  price: "30",
  reason: "",
  status: "pending",
});
const [first, second, cashId] = [newId(), newId(), newId()];
const draft: ContributionDraft = {
  createdAt: "2026-12-24",
  displayCurrency: "BRL",
  amount: "700",
  orders: [order(first), order(second)],
  cash: { id: cashId, amount: "100", status: "pending" },
};

describe("contribution draft", () => {
  it("survives a reload and rejects anything else in storage", () => {
    expect(parseDraft(JSON.stringify(draft))).toEqual(draft);
    expect(parseDraft(null)).toBeNull();
    expect(parseDraft("{")).toBeNull();
    expect(parseDraft(JSON.stringify({ ...draft, orders: [{}] }))).toBeNull();
  });

  it("retains the exact source and date of planned prices after reload", () => {
    const quoteObservation = {
      source: "yahoo",
      asOf: "2026-12-23",
      stale: true,
    };
    const frozen = {
      ...draft,
      orders: [
        { ...order(first), quoteObservation, plannedUsdBrlRate: "5.02000000" },
      ],
    };
    expect(parseDraft(JSON.stringify(frozen))).toEqual(frozen);
  });

  it("changes one line and keeps what another tab settled", () => {
    const elsewhere = withStatus(draft, second, "recorded");
    const here = withStatus(elsewhere, first, "skipped");

    expect(here.orders.map((entry) => entry.status)).toEqual([
      "skipped",
      "recorded",
    ]);
    expect(isDraftSettled(here)).toBe(false);
    expect(isDraftSettled(withStatus(here, cashId, "recorded"))).toBe(true);
  });

  it("retains the balance and exchange rate for withdrawals after a reload", () => {
    const debit = {
      ...draft,
      displayCurrency: "USD",
      cash: { ...draft.cash, expectedBalanceBrl: "3204.04", usdBrlRate: "5.1" },
    };
    expect(parseDraft(JSON.stringify(debit))).toEqual(debit);
    expect(
      parseDraft(
        JSON.stringify({
          ...debit,
          cash: { ...debit.cash, expectedBalanceBrl: "-1" },
        }),
      ),
    ).toBeNull();
  });

  it("separates the actual receipt from the frozen cash amount", () => {
    const receipt = { amount: "25.30", date: "2026-12-25" };
    const written = withStatus(draft, cashId, "recorded", receipt);
    const reopened = parseDraft(JSON.stringify(written));
    expect(reopened?.cash).toMatchObject({
      amount: "100",
      receipt,
      status: "recorded",
    });
  });

  it("ignores stale responses and cannot unrecord a confirmed line", () => {
    expect(withStatus(draft, newId(), "recorded")).toBe(draft);
    for (const id of [cashId, first]) {
      const recorded = withStatus(draft, id, "recorded");
      expect(withStatus(recorded, id, "skipped")).toBe(recorded);
      expect(withStatus(recorded, id, "pending")).toBe(recorded);
      expect(
        withStatus(withStatus(draft, id, "skipped"), id, "pending"),
      ).toEqual(draft);
    }
  });

  it("makes ids the API accepts as trade ids", () => {
    expect(z.uuid().safeParse(newId()).success).toBe(true);
    expect(newId()).not.toBe(newId());
  });
});
