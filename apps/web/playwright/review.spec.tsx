import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/experimental-ct-react";
import { ReviewFixture } from "./review-fixture";

test("guided answers never replace a grade without an explicit choice", async ({
  mount,
  page,
}) => {
  await mount(<ReviewFixture />);
  const grade = page.getByLabel("Grade (0–10)");
  await expect(grade).toHaveValue("6.5");
  await page.getByRole("button", { name: "Help me choose the grade" }).click();
  await expect(page.getByRole("radiogroup")).toHaveCount(5);
  for (const group of await page.getByRole("radiogroup").all()) {
    await group.getByRole("radio", { name: "Yes" }).click();
  }
  await expect(grade).toHaveValue("6.5");
  await page.getByRole("button", { name: "Clear answers" }).click();
  await expect(page.getByRole("button", { name: "Use grade 10" })).toHaveCount(
    0,
  );
  for (const group of await page.getByRole("radiogroup").all()) {
    await group.getByRole("radio", { name: "Partly" }).click();
  }
  await page.getByRole("button", { name: "Use grade 5" }).click();
  await expect(grade).toHaveValue("5");
});

test("optional evidence is included only if filled, never truncated or duplicated", async ({
  mount,
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await mount(<ReviewFixture locale="pt-BR" />);
  const submit = page.getByRole("button", { name: "Salvar" });
  await page.getByText("Considerar o argumento contrário").click();
  const risk = page.getByLabel("Que evidência enfraquece sua avaliação?");
  await risk.fill("Z".repeat(1999));
  await expect(submit).toBeDisabled();
  await expect(page.getByRole("alert")).toContainText("2000");
  expect(
    await page
      .locator("fieldset")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true);
  await risk.fill("Margem menor");
  await submit.click();
  const result = page.locator("output");
  await expect(result).toHaveText(
    "Earlier notes Evidência contrária — Margem menor",
  );
  await page.getByLabel("O que verificar no próximo resultado?").fill("Caixa");
  await page.getByText("Considerar o argumento contrário").click();
  await submit.click();
  await expect(result).toHaveText(
    "Earlier notes Evidência contrária — Margem menor Próxima verificação — Caixa",
  );
  const report = await new AxeBuilder({ page }).include("fieldset").analyze();
  expect(report.violations).toEqual([]);
});

test("clearing a stored review takes confirmation even after the fields are emptied", async ({
  mount,
  page,
}) => {
  await mount(<ReviewFixture />);
  await page.getByLabel("Grade (0–10)").fill("");
  await page.getByLabel("Notes", { exact: true }).fill("");
  await expect(page.getByRole("button", { name: "Save" })).toBeDisabled();
  await page.getByRole("button", { name: "Clear" }).click();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.locator("output")).toBeEmpty();
  await page.getByRole("button", { name: "Clear" }).click();
  await page.getByRole("button", { name: "Remove review" }).click();
  await expect(page.locator("output")).toHaveText("removed");
});
