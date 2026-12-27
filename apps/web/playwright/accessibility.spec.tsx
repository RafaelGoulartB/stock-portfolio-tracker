import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/experimental-ct-react";
import {
  DialogFixture,
  FinancialLabelsFixture,
  MenuFixture,
  TableFixture,
} from "./accessibility-fixtures";

async function expectNoAxeViolations(
  page: ConstructorParameters<typeof AxeBuilder>[0]["page"],
  selector: string,
) {
  const results = await new AxeBuilder({ page }).include(selector).analyze();
  expect(results.violations).toEqual([]);
}

test("dialog has an accessible name, traps focus, and passes axe", async ({
  mount,
  page,
}) => {
  await mount(<DialogFixture />);
  const trigger = page.getByRole("button", { name: "Delete transaction" });

  await trigger.click();

  const dialog = page.getByRole("dialog", {
    name: "Remove PETR4 transaction?",
  });
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByText(
      "This permanently removes 10 shares traded on 2025-01-15.",
    ),
  ).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await expectNoAxeViolations(page, '[data-slot="dialog-content"]');

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
});

test("table exposes its caption and headers and passes axe", async ({
  mount,
  page,
}) => {
  await mount(<TableFixture />);

  const table = page.getByRole("table", {
    name: "Current portfolio positions",
  });
  await expect(table).toBeVisible();
  await expect(table.getByRole("columnheader")).toHaveCount(2);
  await expect(table.getByRole("row")).toHaveCount(2);
  await expectNoAxeViolations(page, '[data-slot="table-container"]');
});

test("dropdown menu supports keyboard focus and passes axe", async ({
  mount,
  page,
}) => {
  await mount(<MenuFixture />);
  const trigger = page.getByRole("button", {
    name: "Transaction actions",
  });

  await trigger.focus();
  await page.keyboard.press("Enter");

  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  await expect(
    menu.getByRole("menuitem", { name: "Edit transaction" }),
  ).toBeFocused();
  await expectNoAxeViolations(page, '[data-slot="dropdown-menu-content"]');

  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(trigger).toBeFocused();
});

test("small gain, loss and warning labels keep contrast on every surface", async ({
  mount,
  page,
}) => {
  await mount(<FinancialLabelsFixture />);
  const lowContrast = await page.locator("main span").evaluateAll((labels) => {
    // Resolve the generated OKLCH colors through the same browser as the UI.
    const ctx = document
      .createElement("canvas")
      .getContext("2d", { willReadFrequently: true });
    if (!ctx || !labels.length) throw new Error("No rendered labels");
    function luminance(color: string) {
      if (!ctx) throw new Error("No canvas");
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b] = Array.from(
        ctx.getImageData(0, 0, 1, 1).data,
        (value) => {
          const c = value / 255;
          return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        },
      );
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }
    return labels.flatMap((label) => {
      const surface = label.parentElement;
      if (!surface) throw new Error("Missing surface");
      const a = luminance(getComputedStyle(label).color);
      const b = luminance(getComputedStyle(surface).backgroundColor);
      const contrast = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      return contrast < 4.5
        ? [
            {
              ...surface.parentElement?.dataset,
              label: label.className,
              surface: surface.className,
              contrast,
            },
          ]
        : [];
    });
  });
  expect(lowContrast).toEqual([]);
});
