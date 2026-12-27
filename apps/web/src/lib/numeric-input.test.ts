import { describe, expect, it } from "vitest";
import {
  formatDecimalInput,
  formatMoneyInput,
  formatPercentInput,
  multiplyToCents,
  parseDecimalInput,
  parseLedgerInput,
  parseMoneyInput,
  parsePercentInput,
  shiftDecimalPoint,
} from "./numeric-input";

describe("shiftDecimalPoint", () => {
  it("moves the point right and left without float error", () => {
    expect(shiftDecimalPoint("1.5", 2)).toBe("150");
    expect(shiftDecimalPoint("1.5", -2)).toBe("0.015");
    expect(shiftDecimalPoint("100", -2)).toBe("1");
  });

  it("preserves the sign", () => {
    expect(shiftDecimalPoint("-2.5", -2)).toBe("-0.025");
  });
});

describe("parseDecimalInput", () => {
  it("accepts both decimal separators", () => {
    expect(parseDecimalInput("23,55")).toBe("23.55");
    expect(parseDecimalInput("23.55")).toBe("23.55");
  });

  it("treats the rightmost separator as the decimal point", () => {
    expect(parseDecimalInput("1.234,56")).toBe("1234.56");
    expect(parseDecimalInput("1,234.56")).toBe("1234.56");
  });

  it("strips percent signs and whitespace", () => {
    expect(parseDecimalInput(" 1.5% ")).toBe("1.5");
  });

  it("keeps negatives and caps eight fraction digits", () => {
    expect(parseDecimalInput("-23,55")).toBe("-23.55");
    expect(parseDecimalInput("0.123456789")).toBe("0.12345678");
  });

  it("returns null for empty or non-numeric input", () => {
    expect(parseDecimalInput("")).toBeNull();
    expect(parseDecimalInput("abc")).toBeNull();
    expect(parseDecimalInput("-")).toBeNull();
  });
});

describe("parsePercentInput", () => {
  it("turns a typed percent into its ratio", () => {
    expect(parsePercentInput("1,5")).toBe("0.015");
    expect(parsePercentInput("100")).toBe("1");
    expect(parsePercentInput("−2,5%")).toBe("-0.025");
    expect(parsePercentInput("--5%")).toBeNull();
  });

  it("returns null for invalid input", () => {
    expect(parsePercentInput("abc")).toBeNull();
    expect(parsePercentInput("10%0")).toBeNull();
    expect(parsePercentInput("50%%")).toBeNull();
    expect(parsePercentInput("0,125 %")).toBe("0.00125");
  });
});

describe("formatPercentInput", () => {
  it("renders a ratio as an editable percent in the given locale", () => {
    expect(formatPercentInput("0.015", "en")).toBe("1.5");
    expect(formatPercentInput("0.015", "pt-BR")).toBe("1,5");
  });

  it("returns an empty string for null", () => {
    expect(formatPercentInput(null, "en")).toBe("");
  });
});

describe("formatDecimalInput", () => {
  it("renders a decimal with the locale separator", () => {
    expect(formatDecimalInput("8.5", "en")).toBe("8.5");
    expect(formatDecimalInput("8.5", "pt-BR")).toBe("8,5");
  });

  it("returns an empty string for null", () => {
    expect(formatDecimalInput(null, "en")).toBe("");
  });
});

describe("multiplyToCents", () => {
  it("converts exactly and rounds half up to cents", () => {
    expect(multiplyToCents("12.34", "5.5018")).toBe("67.89");
    expect(multiplyToCents("0.1", "0.05")).toBe("0.01");
    expect(multiplyToCents("1000", "5.50180000")).toBe("5501.80");
    expect(multiplyToCents("0", "5.5")).toBe("0.00");
  });
});

describe("parseMoneyInput", () => {
  it.each([
    ["5.000", "5000"],
    ["5,000", "5000"],
    ["1.234.567", "1234567"],
    ["R$ 12.500", "12500"],
    ["5.000,50", "5000.5"],
    ["5,000.50", "5000.5"],
    ["5000", "5000"],
    ["1500,5", "1500.5"],
    ["12.50", "12.5"],
    ["0.500", "0.5"],
    ["", null],
    ["abc", null],
  ])("reads %j as %j", (typed, value) => {
    expect(parseMoneyInput(typed, "BRL")).toBe(value);
  });
});

describe("financial entry precision and currency", () => {
  it("accepts broker money in the selected currency only", () => {
    expect(parseMoneyInput("R$ 1.000,50", "BRL")).toBe("1000.5");
    expect(parseMoneyInput("US$ 1,000.50", "USD")).toBe("1000.5");
    expect(parseMoneyInput("$ 12.05", "USD")).toBe("12.05");
    expect(parseMoneyInput("R$ 1.000,50", "USD")).toBeNull();
    expect(parseMoneyInput("US$ 1,000.50", "BRL")).toBeNull();
    expect(parseMoneyInput("$ 12.05", "BRL")).toBeNull();
    expect(parseMoneyInput("2 000,20", "BRL")).toBe("2000.2");
  });
  it.each([
    "4%",
    "12%5",
    "1 2",
    "1,23.50",
    "1.234,56.3",
    "0.123456789",
    "12,000000001",
  ])("never silently rewrites %j", (text) => {
    expect(parseMoneyInput(text, "BRL")).toBeNull();
    expect(parseLedgerInput(text)).toBeNull();
  });
  it("separates a quantity from a grouped money amount", () => {
    expect(parseLedgerInput("1,234")).toBe("1.234");
    expect(parseLedgerInput("1.200,12345678")).toBe("1200.12345678");
    expect(parseMoneyInput("1,234", "USD")).toBe("1234");
  });
});

describe("formatMoneyInput", () => {
  it.each([
    ["10000", "10.000", "10,000"],
    ["1234567.5", "1.234.567,50", "1,234,567.50"],
    ["950.00", "950", "950"],
  ])("groups %j and reads it back", (value, pt, en) => {
    expect(formatMoneyInput(value, "pt-BR")).toBe(pt);
    expect(formatMoneyInput(value, "en")).toBe(en);
    expect(Number(parseMoneyInput(pt, "BRL"))).toBe(Number(value));
    expect(Number(parseMoneyInput(en, "USD"))).toBe(Number(value));
  });
});
