import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/experimental-ct-react";
import { defaultParseSearch } from "@tanstack/react-router";
import { TradeFixture } from "./trade-fixture";

test("concentrating new money is an exercise with a link back to the regular plan", async ({
  mount,
  page,
}) => {
  await mount(<TradeFixture />);
  const trigger = page.getByRole("button", { name: "Compare a trade" });
  await trigger.click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("New money (BRL)").fill("1000");
  await expect(dialog.getByText(/exceeds the budget for both/)).toBeVisible();
  await expect(dialog.getByRole("table")).toContainText("75.00%");
  const href = await dialog.getByRole("link").getAttribute("href");
  const url = new URL(href ?? "", page.url());
  expect(url.pathname).toBe("/contribute");
  expect(defaultParseSearch(url.search)).toEqual({
    amount: "1000",
    currency: "BRL",
  });
  await dialog.getByRole("combobox").click();
  await page.getByRole("option", { name: "Prices or headlines" }).click();
  await expect(dialog.getByText(/hide the recent price/)).toBeVisible();
  await dialog.getByText(/Last note/).click();
  await expect(dialog.getByText("Compare cash flow")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await trigger.click();
  await expect(page.getByLabel("New money (BRL)")).toHaveValue("");
});

test("a mobile sale rejects overselling and has no execution action", async ({
  mount,
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await mount(<TradeFixture locale="pt-BR" />);
  await page.getByRole("button", { name: "Simular decisão" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("radio", { name: "Vender" }).click();
  const quantity = dialog.getByLabel("Quantidade a vender");
  await quantity.fill("11");
  await expect(dialog.getByRole("alert")).toBeVisible();
  await expect(dialog.getByRole("table")).toHaveCount(0);
  await quantity.fill("4");
  await expect(dialog.getByRole("table")).toContainText("30,00%");
  await expect(dialog.getByRole("link")).toHaveCount(0);
  await expect(dialog.getByText(/O valor bruto da venda/)).toBeVisible();
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  const report = await new AxeBuilder({ page })
    .include("[role=dialog]")
    .analyze();
  expect(report.violations).toEqual([]);
});
