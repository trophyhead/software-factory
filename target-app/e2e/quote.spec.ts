import { expect, test } from "@playwright/test";

test("open a submission and get a quote", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("submission-row-1").click();
  await page.getByTestId("quote-button").click();
  await expect(page.getByTestId("quote-result")).toBeVisible();
  const total = page.getByTestId("quote-total");
  await expect(total).toBeVisible();
  await expect(total).toHaveText(/\$[\d,]+\.\d{2}/);
});
