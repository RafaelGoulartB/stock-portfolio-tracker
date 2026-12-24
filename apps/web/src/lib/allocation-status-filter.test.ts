import { describe, expect, it } from "vitest";
import { matchesStatus } from "./allocation-status-filter";

const row = (targetWeight: string | null, hasPosition = false) => ({
  targetWeight,
  hasPosition,
});
const plan = { category: "all", status: "invested" } as const;
const radar = { category: "all", status: "radar" } as const;
const any = { category: "all", status: "any" } as const;

describe("allocation status filter", () => {
  it("keeps assets with a defined target in the plan, including zero", () => {
    expect(matchesStatus(plan, row("0.25"))).toBe(true);
    expect(matchesStatus(plan, row("0"))).toBe(true);
    expect(matchesStatus(plan, row(null))).toBe(false);
  });

  it("keeps a holding without a target in the plan", () => {
    expect(matchesStatus(plan, row(null, true))).toBe(true);
    expect(matchesStatus(radar, row(null, true))).toBe(false);
  });

  it("leaves only ideas without target or position on the radar", () => {
    expect(matchesStatus(radar, row(null))).toBe(true);
    expect(matchesStatus(radar, row("0.25"))).toBe(false);
    expect(matchesStatus(radar, row("0"))).toBe(false);
  });

  it("includes every asset when showing all", () => {
    expect(matchesStatus(any, row(null))).toBe(true);
    expect(matchesStatus(any, row("0.25"))).toBe(true);
  });
});
