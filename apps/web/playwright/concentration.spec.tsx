import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/experimental-ct-react";
import { ConcentrationFixture } from "./concentration-fixture";

test("a first deposit distinguishes an unavailable starting weight and one actual stock", async ({
  mount,
  page,
}) => {
  await mount(<ConcentrationFixture />);
  const summary = page.locator("summary");
  await expect(summary).toContainText("Largest stock or BDR after the deposit");
  await expect(summary).toContainText("ONLY · 7.00%");
  await summary.focus();
  await page.keyboard.press("Enter");
  const values = page.locator("dd");
  await expect(values).toHaveCount(4);
  await expect(values.first()).toHaveText("—");
  await expect(values.nth(1)).toContainText("7.00%");
  await expect(values.last()).toContainText("A + B");
  await expect(values.last()).toContainText("8.00%");
  expect(
    (await new AxeBuilder({ page }).include("main").analyze()).violations,
  ).toEqual([]);
  await page.keyboard.press("Space");
  await expect(values.first()).toBeHidden();
});

test("the draft ranks direct stocks independently and opens the chosen stress test by keyboard", async ({
  mount,
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await mount(<ConcentrationFixture editor locale="pt-BR" />);
  await page.getByRole("button", { name: "Ajustar metas" }).click();
  const dialog = page.getByRole("dialog");
  const summary = dialog.locator("summary");
  await expect(summary).toContainText("BETA34 · 16,00%");
  await summary.focus();
  await page.keyboard.press("Enter");
  const values = dialog.locator("dd");
  await expect(values.nth(1)).toContainText("ALFA3 + BETA34 + GAMA4");
  await expect(values.nth(1)).toContainText("33,00%");
  await expect(values.nth(3)).toContainText("25,00%");
  await expect(dialog.locator("details")).not.toContainText("ETF11");
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("button", { name: "Testar queda de ALFA3" }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("button", { name: "Testar queda de BETA34" }),
  ).toBeFocused();
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  expect(
    (await new AxeBuilder({ page }).include('[role="dialog"]').analyze())
      .violations,
  ).toEqual([]);
  await page.keyboard.press("Enter");
  const stressTab = page.getByRole("tab", { name: "Simular queda" });
  await expect(stressTab).toBeFocused();
  await expect(page.getByRole("combobox", { name: "O que cai" })).toHaveText(
    "BETA34",
  );
  await expect(dialog).toContainText(/24,00/);
  await expect(dialog).toContainText(/48,00/);
  await expect(
    page.getByRole("button", { name: "Salvar plano" }),
  ).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("the start action remains visible on keyboard focus in a short sticky summary", async ({
  page,
  mount,
}) => {
  await page.setViewportSize({ width: 1080, height: 650 });
  await mount(<ConcentrationFixture summary />);
  const area = page.getByRole("region", { name: "Summary" });
  const summary = area.locator("summary");
  await summary.focus();
  await page.keyboard.press("Enter");
  await expect(area).toHaveCSS("position", "sticky");
  await expect
    .poll(() => area.evaluate((el) => el.scrollHeight - el.clientHeight))
    .toBeGreaterThan(0);
  await page.keyboard.press("Tab");
  const start = page.getByRole("button", { name: "Use this plan" });
  await expect(start).toBeFocused();
  await expect(start).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Shift+Tab");
  await expect(summary).toBeFocused();
  await expect(summary).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Shift+Tab");
  await expect(area).toBeFocused();
  await page.keyboard.press("Home");
  await expect(area.getByRole("heading", { name: "Summary" })).toBeInViewport({
    ratio: 1,
  });
  await page.setViewportSize({ width: 375, height: 650 });
  await expect
    .poll(() => area.evaluate((el) => el.scrollHeight - el.clientHeight))
    .toBe(0);
});
