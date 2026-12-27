import { expect, test } from "@playwright/experimental-ct-react";
import { DraftFixture } from "./draft-fixture";

test("a delayed storage event cannot revive a discarded order or remove a newer checklist", async ({
  mount,
  page,
}) => {
  await mount(<DraftFixture />);
  const start = page.getByRole("button", { name: "Start" });
  const line = page.getByTestId("line");
  const answer = page.getByTestId("answer");
  await start.click();
  const original = await line.textContent();
  // Change storage with the old view still on screen, as between two tabs
  // before the queued event reaches the tab about to act.
  await page.evaluate(() => localStorage.clear());
  await page.getByRole("button", { name: "Confirm" }).click();
  await expect(answer).toHaveText("blocked");
  await expect(line).toHaveText("empty");
  await start.click();
  await expect(line).not.toHaveText(original ?? "empty");
  const newer = await page.evaluate(() => {
    const key = Object.keys(localStorage).find((item) =>
      item.endsWith(".owner"),
    );
    if (!key) throw new Error("Expected draft");
    const next = JSON.parse(localStorage.getItem(key) ?? "null");
    next.cash.id = crypto.randomUUID();
    localStorage.setItem(key, JSON.stringify(next));
    return next.cash.id;
  });
  await page.getByRole("button", { name: "Close" }).click();
  await expect(answer).toHaveText("changed");
  await expect(line).toHaveText(newer);
  const change = page.getByRole("button", { name: "Switch account" });
  await change.click();
  await expect(line).toHaveText("empty");
  await start.click();
  await expect(line).not.toHaveText(newer);
  await change.click();
  await expect(line).toHaveText(newer);
});
test("a full storage quota still allows private in-memory confirmations in this tab", async ({
  mount,
  page,
}) => {
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("Full", "QuotaExceededError");
    };
  });
  await mount(<DraftFixture />);
  await page.getByRole("button", { name: "Start" }).click();
  await expect(page.getByText("Temporary")).toBeVisible();
  const confirm = page.getByRole("button", { name: "Confirm" });
  await confirm.click();
  await expect(page.getByTestId("status")).toHaveText("recorded");
  await confirm.click();
  await expect(page.getByTestId("answer")).toHaveText("blocked");
  await page.getByRole("button", { name: "Close" }).click();
  await expect(page.getByTestId("line")).toHaveText("empty");
});
