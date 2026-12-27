import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/experimental-ct-react";
import { RISK_WINDOW_WEEKS } from "@portifolio-tracker/shared";
import { DocumentationFixture } from "./documentation-fixture";

test("mobile help opens on goals, scrolls by keyboard and resets when changing topics", async ({
  mount,
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await mount(<DocumentationFixture locale="pt-BR" />);
  const toggle = page.getByRole("button", { name: "Documentação" });
  await toggle.click();
  const dialog = page.getByRole("dialog");
  const goals = dialog.getByRole("region", { name: /Metas e retiradas/ });
  await expect(goals).toContainText("poder de compra");
  await expect(goals.getByRole("link")).toHaveCount(3);
  await expect(goals.locator('a[href^="https://doi.org/"]')).toHaveCount(3);
  await goals.focus();
  await page.keyboard.press("End");
  await expect(goals.getByRole("link").last()).toBeInViewport();
  expect(await goals.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  const picker = dialog.getByRole("combobox", {
    name: "Tópicos da documentação",
  });
  await picker.focus();
  await page.keyboard.press("Enter");
  await page.getByRole("option", { name: "Risco da carteira" }).click();
  const risk = dialog.getByRole("region", { name: /Risco da carteira/ });
  await expect(risk).toContainText(`${RISK_WINDOW_WEEKS} semanas completas`);
  expect(await risk.evaluate((el) => el.scrollTop)).toBe(0);
  await expect(picker).toBeFocused();
  expect(
    (await new AxeBuilder({ page }).include('[role="dialog"]').analyze())
      .violations,
  ).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(toggle).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(goals).toBeVisible();
});

test("desktop documentation starts with the current page and never loses the active section", async ({
  page,
  mount,
}) => {
  await mount(<DocumentationFixture path="performance" />);
  await page.getByRole("button", { name: "Documentation" }).click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("button", { name: "Performance" }),
  ).toHaveAttribute("aria-current", "page");
  await expect(
    dialog.getByRole("region", { name: /Performance/ }),
  ).toContainText("XIRR");
  await dialog.getByRole("button", { name: "Goals and withdrawals" }).click();
  await expect(
    dialog.getByRole("region", { name: /Goals and withdrawals/ }),
  ).toContainText("monthly income × 12");
  expect(
    (await new AxeBuilder({ page }).include('[role="dialog"]').analyze())
      .violations,
  ).toEqual([]);
});
