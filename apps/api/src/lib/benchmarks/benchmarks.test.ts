import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearQuoteCache } from "../quotes";
import { parseSgsRates } from "./bcb-sgs";
import { BENCHMARK_PROVIDERS, clearSgsCache } from "./index";

const RANGE = { start: "2026-01-19", end: "2026-02-03" };
const CDI = [
  { data: "30/01/2026", valor: "0.055131" },
  { data: "02/02/2026", valor: "0.055131" },
];

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  clearSgsCache();
  clearQuoteCache();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("parseSgsRates", () => {
  it("turns percentages into exact fractions, negative months included", () => {
    expect(
      parseSgsRates("ipca", [
        { data: "01/09/2026", valor: "0.82" },
        { data: "01/08/2026", valor: "-0.32" },
      ]),
    ).toEqual([
      { asOf: "2026-08-01", rate: "-0.00320000" },
      { asOf: "2026-09-01", rate: "0.00820000" },
    ]);
  });

  it.each([
    ["an error object", { error: "refused" }],
    ["a missing value", [CDI[0], { data: "02/02/2026", valor: "" }]],
    ["another date format", [{ data: "2026-02-02", valor: "0.05" }]],
  ])("rejects %s instead of counting a 0%% day", (_name, body) => {
    expect(() => parseSgsRates("cdi", body)).toThrowError(
      expect.objectContaining({ reason: "invalid_data" }),
    );
  });
});

describe("BCB SGS benchmarks", () => {
  it("shares one request between callers and later windows", async () => {
    fetchMock.mockImplementation(async () => json(CDI));

    const [first] = await Promise.all([
      BENCHMARK_PROVIDERS.cdi.getSeries(RANGE),
      BENCHMARK_PROVIDERS.cdi.getSeries({ ...RANGE, start: "2025-06-19" }),
    ]);
    await BENCHMARK_PROVIDERS.cdi.getSeries({ ...RANGE, start: "2024-06-19" });

    expect(first).toEqual({
      currency: "BRL",
      kind: "daily_rate",
      points: [
        { asOf: "2026-01-30", rate: "0.00055131" },
        { asOf: "2026-02-02", rate: "0.00055131" },
      ],
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain(
      "bcdata.sgs.12/dados?formato=json&dataInicial=01%2F01%2F2023&dataFinal=03%2F02%2F2026",
    );
  });

  it("includes the whole first month of a monthly series", async () => {
    fetchMock.mockImplementation(async () =>
      json([{ data: "01/01/2026", valor: "0.33" }]),
    );

    const { points } = await BENCHMARK_PROVIDERS.ipca.getSeries(RANGE);

    expect(points).toEqual([{ asOf: "2026-01-01", rate: "0.00330000" }]);
  });

  it("retries an outage once and does not cache the failure", async () => {
    fetchMock.mockImplementation(async () => new Response("<html>"));

    await expect(
      BENCHMARK_PROVIDERS.cdi.getSeries(RANGE),
    ).rejects.toMatchObject({ benchmark: "cdi", reason: "provider" });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    fetchMock.mockImplementation(async () => json(CDI));
    await expect(
      BENCHMARK_PROVIDERS.cdi.getSeries(RANGE),
    ).resolves.toBeDefined();
  });

  it("reports an empty range as no data", async () => {
    fetchMock.mockImplementation(async () => json({ erro: {} }, 404));

    await expect(
      BENCHMARK_PROVIDERS.cdi.getSeries(RANGE),
    ).rejects.toMatchObject({ reason: "no_data" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("Yahoo index benchmarks", () => {
  it("reads the total-return index closes in their own currency", async () => {
    fetchMock.mockImplementation(async () =>
      json({
        chart: {
          result: [
            {
              timestamp: [Date.UTC(2026, 0, 30, 14, 30) / 1_000],
              indicators: { quote: [{ close: [15000.5] }] },
            },
          ],
        },
      }),
    );

    await expect(BENCHMARK_PROVIDERS.sp500.getSeries(RANGE)).resolves.toEqual({
      currency: "USD",
      kind: "level",
      points: [{ asOf: "2026-01-30", close: "15000.50000000" }],
    });
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("%5ESP500TR");
  });

  it("types an unknown symbol and an outage differently", async () => {
    fetchMock.mockImplementation(async () => json({}, 503));
    await expect(
      BENCHMARK_PROVIDERS.ibovespa.getSeries(RANGE),
    ).rejects.toMatchObject({ benchmark: "ibovespa", reason: "provider" });

    fetchMock.mockImplementation(async () => json({}, 404));
    await expect(
      BENCHMARK_PROVIDERS.ibovespa.getSeries(RANGE),
    ).rejects.toMatchObject({ reason: "no_data" });
  });
});
