import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/experimental-ct-react";
import { PriceFixture } from "./price-fixture";

test("the price check separates missing, manual, expired and unchecked inputs", async ({
  mount,
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 805 });
  await mount(<PriceFixture />);
  const summary = page.locator("summary");
  await expect(summary).toContainText("Oldest quote Oct 21, 2026");
  for (const label of [
    "Manual (1)",
    "Expired (1)",
    "Missing (1)",
    "No 12-month check (1)",
  ]) {
    await expect(summary).toContainText(label);
  }
  await summary.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Manual price · date unknown")).toBeVisible();
  await expect(page.getByText(/Expired cache/)).toBeVisible();
  await expect(page.getByText(/Manual rate/)).toBeVisible();
  await expect(page.locator("dt")).toHaveCount(13);
  const prices = page.getByRole("region", { name: "Prices used" });
  await page.keyboard.press("Tab");
  await expect(prices).toBeFocused();
  await page.keyboard.press("End");
  await expect
    .poll(() => prices.evaluate((el) => el.scrollTop))
    .toBeGreaterThan(0);
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("button", { name: "Refresh prices" }),
  ).toBeFocused();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  const report = await new AxeBuilder({ page }).include("main").analyze();
  expect(report.violations).toEqual([]);
  await page.getByRole("button", { name: "Refresh prices" }).click();
  await expect(page.getByRole("alert")).toContainText("previous prices");
});

test("reference dates and native prices stay legible in Portuguese", async ({
  mount,
  page,
}) => {
  await mount(<PriceFixture locale="pt-BR" />);
  await page.locator("summary").click();
  await expect(page.getByText(/Cotação em cache vencida/)).toContainText(
    "21 de out. de 2026",
  );
  await expect(page.locator("dd").first()).toContainText("41,531");
  await expect(page.getByText(/Falta a variação de preço/)).toContainText(
    "de A.",
  );
});
