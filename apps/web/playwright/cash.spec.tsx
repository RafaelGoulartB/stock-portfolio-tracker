import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/experimental-ct-react";
import { CashFixture } from "./cash-fixture";

test("neither checking the option nor switching modes authorizes a withdrawal", async ({
  mount,
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await mount(<CashFixture locale="pt-BR" />);
  const checkbox = page.getByRole("checkbox");
  const used = page.locator("output");
  await checkbox.focus();
  await page.keyboard.press("Space");
  const input = page.getByRole("textbox");
  await expect(input).toHaveValue("");
  await expect(used).toHaveText("0.00");
  await input.fill("100");
  await expect(used).toHaveText("100.00");
  await page.getByText("Usar até", { exact: true }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(
    page.getByRole("radio", { name: "Manter pelo menos" }),
  ).toBeFocused();
  await page.keyboard.press("Space");
  await expect(input).toHaveAccessibleName("Saldo mínimo em caixa (BRL)");
  await expect(input).toHaveValue("");
  await expect(used).toHaveText("0.00");
  await input.fill("350,01");
  await expect(used).toHaveText("140.00");
  await expect(page.getByText(/360,00/)).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(
    (await new AxeBuilder({ page }).include("main").analyze()).violations,
  ).toEqual([]);
  await checkbox.uncheck();
  await expect(input).toBeHidden();
  await expect(used).toHaveText("0.00");
});
test("an unfunded minimum does not hide the option to turn off cash reuse", async ({
  mount,
  page,
}) => {
  await mount(<CashFixture />);
  await page.getByRole("checkbox").check();
  await page.getByText("Keep at least").click();
  const input = page.getByRole("textbox");
  await input.fill("500.01");
  await expect(input).toHaveAttribute("aria-invalid", "true");
  await expect(
    page.getByText(/covers up to R\$\s*500\.00 in whole cents/),
  ).toBeVisible();
  await expect(page.locator("output")).toHaveText("0.00");
  await input.fill("1");
  await expect(page.locator("output")).toHaveText("280.00");
  await expect(page.getByText(/220\.00/)).toBeVisible();
});
