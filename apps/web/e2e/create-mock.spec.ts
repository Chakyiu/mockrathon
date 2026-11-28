import { expect, test } from "@playwright/test";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

test.describe.serial("builder", () => {
  test("creates a JSON mock that ingress returns", async ({ page, request }) => {
    await page.goto("/");
    await page.getByLabel("Name").fill("Shop");
    await page.getByLabel("Slug").fill("shop");
    await page.getByRole("button", { name: "Create workspace" }).click();
    await page.getByRole("button", { name: "New endpoint" }).click();
    await page.getByLabel("Path").fill("/items/:id");
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("button", { name: "Saved" })).toBeVisible();
    const base = (await page.getByTestId("base-url").innerText()).trim();
    const response = await request.get(`${base}/items/1`);
    expect(response.status()).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    await page.getByRole("tab", { name: "Test" }).click();
    await page.getByRole("button", { name: "Send" }).click();
    const result = page.getByTestId("try-result");
    await expect(result).toContainText("200");
    await expect(result).toContainText('"ok": true');
  });

  test("uploads a png and shows a preview", async ({ page }) => {
    await page.goto("/");
    const name = page.getByLabel("Name");
    if (await name.isVisible()) {
      await name.fill("Shop");
      await page.getByLabel("Slug").fill("shop");
      await page.getByRole("button", { name: "Create workspace" }).click();
    }
    await page.getByRole("link", { name: "Files", exact: true }).click();
    const file = join(fileURLToPath(new URL(".", import.meta.url)), "pixel.png");
    writeFileSync(file, png);
    try {
      await page.getByLabel("Upload file").setInputFiles(file);
      await expect(page.getByText("pixel.png")).toBeVisible();
      await expect(page.getByRole("img", { name: "pixel.png" })).toBeVisible();
    } finally {
      rmSync(file, { force: true });
    }
  });
});
