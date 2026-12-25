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
const [first, second] = [newId(), newId()];
const draft: ContributionDraft = {
  createdAt: "2026-12-24",
  displayCurrency: "BRL",
  amount: "700",
  orders: [order(first), order(second)],
  reserve: { id: newId(), amount: "100", status: "pending" },
};

describe("contribution draft", () => {
  it("survives a reload and rejects anything else in storage", () => {
    expect(parseDraft(JSON.stringify(draft))).toEqual(draft);
    expect(parseDraft(null)).toBeNull();
    expect(parseDraft("{")).toBeNull();
    expect(parseDraft(JSON.stringify({ ...draft, orders: [{}] }))).toBeNull();
  });

  it("changes one line and keeps what another tab settled", () => {
    const elsewhere = withStatus(draft, second, "recorded");
    const here = withStatus(elsewhere, first, "skipped");

    expect(here.orders.map((entry) => entry.status)).toEqual([
      "skipped",
      "recorded",
    ]);
    expect(isDraftSettled(here)).toBe(false);
    expect(isDraftSettled(withStatus(here, "reserve", "recorded"))).toBe(true);
  });

  it("makes ids the API accepts as trade ids", () => {
    expect(z.uuid().safeParse(newId()).success).toBe(true);
    expect(newId()).not.toBe(newId());
  });
});
