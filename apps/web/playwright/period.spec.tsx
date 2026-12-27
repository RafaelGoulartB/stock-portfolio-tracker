import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/experimental-ct-react";
import { PeriodFixture } from "./period-fixture";

test("an apparent opening batch offers a reversible closing month and named price gaps", async ({
  mount,
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 805 });
  await mount(<PeriodFixture />);
  const start = page.getByRole("combobox", { name: "Opening close" });
  await expect(start).toHaveText("Full window");
  const skip = page.getByRole("button", { name: "Exclude the first month" });
  await skip.click();
  await expect(start).toHaveText("January 2026");
  await expect(page.getByText(/1,000.00 on Jan 31/)).toBeVisible();
  await expect(skip).toHaveCount(0);
  await start.focus();
  await page.keyboard.press("Enter");
  const list = page.getByRole("listbox");
  const option = (name: string) => page.getByRole("option", { name });
  await expect(option("January 2026")).toBeFocused();
  await page.keyboard.press("End");
  await expect(option("February 2026")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(start).toHaveText("February 2026");
  await expect(list).toHaveCount(0);
  await expect(start).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(option("February 2026")).toBeFocused();
  await page.keyboard.press("Home");
  await expect(option("Full window")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(list).toHaveCount(0);
  await expect(skip).toBeVisible();
  await page.locator("summary").click();
  await expect(page.getByText(/Cost used/)).toContainText("CST3");
  await expect(page.getByText(/manual price/)).toContainText("MANU");
  await expect(page.getByText(/earlier month/)).toContainText("PREV");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  const report = await new AxeBuilder({ page }).include("main").analyze();
  expect(report.violations).toEqual([]);
});
test("a new portfolio has no completed closing month to pick", async ({
  mount,
  page,
}) => {
  await mount(<PeriodFixture locale="pt-BR" newAccount />);
  await expect(page.getByText(/após o fim desse mês/)).toBeVisible();
  await expect(page.getByRole("combobox")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Excluir o primeiro mês" }),
  ).toHaveCount(0);
});
