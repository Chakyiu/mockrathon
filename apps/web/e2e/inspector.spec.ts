import { expect, test, type Page } from "@playwright/test";

async function openBuilder(page: Page): Promise<void> {
  await page.goto("/");
  const install = page.getByRole("button", { name: "Create install" });
  const signIn = page.getByRole("button", { name: "Sign in" });
  const ready = page.getByRole("button", { name: "New endpoint" });
  await expect(install.or(signIn).or(ready)).toBeVisible();
  if (await install.isVisible()) {
    await page.getByLabel("Name", { exact: true }).fill("Local owner");
    await page.getByLabel("Email").fill("owner@example.com");
    await page.getByLabel("Password", { exact: true }).fill("password-password");
    await page.getByLabel("Confirm password").fill("password-password");
    await page.getByLabel("Workspace name").fill("Shop");
    await install.click();
    return;
  }
  if (await signIn.isVisible()) {
    await page.getByLabel("Email").fill("owner@example.com");
    await page.getByLabel("Password", { exact: true }).fill("password-password");
    await signIn.click();
  }
}

test("inspector shows live traffic and seeds a new endpoint from an unmatched request", async ({ page, request }) => {
  await openBuilder(page);
  const base = (await page.getByTestId("base-url").innerText()).trim();
  const response = await request.get(`${base}/missing-inspector`);
  expect(response.status()).toBe(404);

  await page.getByRole("link", { name: /Live/ }).click();
  await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "/missing-inspector" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "Unmatched" }).first()).toBeVisible();

  await page.getByRole("cell", { name: "/missing-inspector" }).click();
  await expect(page.getByRole("button", { name: "Create endpoint from this request" })).toBeVisible();
  await page.getByRole("button", { name: "Create endpoint from this request" }).click();
  await expect(page.getByLabel("Path")).toHaveValue("/missing-inspector");
  await expect(page.getByLabel("Method")).toHaveValue("GET");
});
