import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/experimental-ct-react";
import { GoalFixture } from "./goal-fixture";

test("changing tabs preserves assumptions and resets only the open trial", async ({
  mount,
  page,
}) => {
  await mount(<GoalFixture />);
  await expect(page.getByText("Saved projection")).toBeVisible();
  await page.getByRole("tab", { name: "Projection" }).focus();
  await page.keyboard.press("ArrowRight");
  const pause = page.getByLabel("Months on pause");
  await pause.fill("12");
  await expect(page.getByText("$4,620.26")).toBeVisible();
  await expect(page.getByText("Jan 2046")).toBeVisible();
  await page.getByRole("tab", { name: "Withdrawals" }).click();
  await expect(page.getByText("Month 306")).toBeVisible();
  const yearly = page.getByLabel("Annual real return (%)");
  await yearly.fill("-2.5");
  await expect(page.getByText("Month 195")).toBeVisible();
  await page.getByRole("button", { name: "Reset" }).click();
  await expect(yearly).toHaveValue("2");
  await page.getByRole("tab", { name: "Contributions" }).click();
  await expect(pause).toHaveValue("12");
  await pause.fill("720");
  await expect(page.getByText("No months left")).toHaveCount(3);
  await page.getByRole("button", { name: "Reset" }).click();
  await expect(pause).toHaveValue("0");
  await page.getByRole("tab", { name: "Projection" }).click();
  await expect(page.getByText("Saved projection")).toBeVisible();
});

test("invalid assumptions remove obsolete results and do not overflow on a phone", async ({
  mount,
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 820 });
  await mount(<GoalFixture locale="pt-BR" />);
  await page.getByRole("tab", { name: "Aportes" }).click();
  const amount = page.getByLabel("Aporte mensal (BRL)");
  await amount.fill("-1");
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(
    page.getByText("Aporte necessário", { exact: true }),
  ).toHaveCount(0);
  await amount.fill("5.000,12");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.getByText(/4\.293,37/)).toBeVisible();
  expect(
    await page
      .locator("main")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true);
  await page.getByRole("tab", { name: "Retiradas" }).click();
  const loss = page.getByLabel("Queda extra (%)");
  await loss.fill("101");
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.getByText("Mês 306")).toHaveCount(0);
  await loss.fill("20,00");
  await expect(page.getByText("Mês 306")).toBeVisible();
  await page.getByRole("combobox", { name: "Saldo inicial" }).click();
  await page.getByRole("option", { name: /Hoje/ }).click();
  await expect(page.getByText("Mês 306")).toHaveCount(0);
  expect(
    await page
      .locator("main")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true);
  const report = await new AxeBuilder({ page }).include("main").analyze();
  expect(report.violations).toEqual([]);
});

test("distinguishes today's funded goal from a loss of purchasing power at the deadline", async ({
  mount,
  page,
}) => {
  await mount(<GoalFixture loss />);
  await page.getByRole("tab", { name: "Contributions" }).click();
  const scenario = page.locator("section").filter({ hasText: "Conservative" });
  await expect(scenario.getByText("Below target on this date")).toBeVisible();
  await expect(scenario.getByText("$88.00")).toBeVisible();
  await expect(scenario.getByText("$1.06")).toBeVisible();
  await page.getByLabel("Monthly amount (USD)").fill("1.05");
  await expect(scenario.getByText("Below target on this date")).toBeVisible();
  await page.getByLabel("Monthly amount (USD)").fill("1.06");
  await expect(scenario.getByText("Below target on this date")).toHaveCount(0);
  await page.getByRole("tab", { name: "Withdrawals" }).click();
  await expect(page.getByLabel("Annual real return (%)")).toHaveValue("-12");
});

test("a narrow goal summary keeps deadline amounts in view with accessible table headers", async ({
  mount,
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await mount(<GoalFixture loss summary locale="pt-BR" />);
  const table = page.getByRole("table");
  await expect(table.getByRole("columnheader")).toHaveCount(5);
  const conservative = table
    .getByRole("row")
    .filter({ hasText: "Conservador" });
  await expect(
    conservative.getByText("Abaixo da meta nessa data"),
  ).toBeVisible();
  await expect(conservative.getByText(/1,06/)).toBeVisible();
  const layout = await table.evaluate((el) => ({
    tableOverflow: el.scrollWidth - el.clientWidth,
    parentOverflow: el.parentElement
      ? el.parentElement.scrollWidth - el.parentElement.clientWidth
      : -1,
    pageOverflow: document.documentElement.scrollWidth - innerWidth,
  }));
  expect(layout).toEqual({
    tableOverflow: 0,
    parentOverflow: 0,
    pageOverflow: 0,
  });
  const report = await new AxeBuilder({ page }).include("table").analyze();
  expect(report.violations).toEqual([]);
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(
    table.getByText("Aporte necessário", { exact: true }).first(),
  ).toBeHidden();
  await expect(table.getByRole("row")).toHaveCount(4);
});
