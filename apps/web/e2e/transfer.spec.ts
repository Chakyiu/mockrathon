import { expect, test, type Page } from "@playwright/test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const OPENAPI = `openapi: "3.0.3"
info:
  title: Pets
  version: "1.0.0"
paths:
  /pets:
    get:
      tags: [pets]
      operationId: listPets
      responses:
        "200":
          description: ok
          content:
            application/json:
              example:
                pets: ["a"]
  /pets/{petId}:
    get:
      tags: [pets]
      summary: Get pet
      responses:
        "200":
          description: ok
          content:
            application/json:
              example:
                id: "1"
                name: Ada
components:
  securitySchemes:
    BearerAuth:
      type: http
      scheme: bearer
`;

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
  } else if (await signIn.isVisible()) {
    await page.getByLabel("Email").fill("owner@example.com");
    await page.getByLabel("Password", { exact: true }).fill("password-password");
    await signIn.click();
  }
  await expect(page.getByRole("button", { name: "New endpoint" })).toBeVisible();
}

test.describe.serial("import export audit", () => {
  test("imports OpenAPI, round-trips a workspace, and shows audit and usage", async ({ page, request }) => {
    await openBuilder(page);
    const original = (await page.getByTestId("base-url").innerText()).trim();
    await page.getByRole("link", { name: "Import / export" }).click();
    await expect(page.getByRole("heading", { name: "Import OpenAPI" })).toBeVisible();
    await expect(page.getByText("Nothing to export yet")).toBeVisible();
    await expect(page.getByRole("button", { name: "Import OpenAPI" })).toBeDisabled();

    const dir = mkdtempSync(join(tmpdir(), "mockrathon-ui-"));
    const spec = join(dir, "pets.yaml");
    const broken = join(dir, "broken.yaml");
    writeFileSync(spec, OPENAPI);
    writeFileSync(broken, "openapi: [broken\n");
    try {
      await page.getByLabel(/Choose or drop an OpenAPI file/).setInputFiles(broken);
      await page.getByRole("button", { name: "Import OpenAPI" }).click();
      await expect(page.getByRole("alert")).toContainText("OpenAPI validation failed. Nothing was imported.");
      await page.getByRole("button", { name: "Remove" }).click();
      await expect(page.getByRole("button", { name: "Import OpenAPI" })).toBeDisabled();
      await page.getByLabel(/Choose or drop an OpenAPI file/).setInputFiles(spec);
      await expect(page.getByText("pets.yaml")).toBeVisible();
      await page.getByRole("button", { name: "Import OpenAPI" }).click();
      await expect(page.getByText("Import complete — 2 created, 0 skipped")).toBeVisible();
      await expect(page.getByRole("button", { name: "Import OpenAPI" })).toBeEnabled();
      await expect(page.getByText("It is not applied.")).toBeVisible();
      await page.getByRole("button", { name: "Open endpoints" }).click();
      await expect(page.getByText("/pets/:petId")).toBeVisible();
      await expect(page.getByText("/pets", { exact: true })).toBeVisible();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }

    await page.getByRole("link", { name: "Import / export" }).click();
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download workspace JSON" }).click();
    const download = await downloadPromise;
    await expect(page.getByText("download started")).toBeVisible();
    const packed = join(tmpdir(), download.suggestedFilename());
    await download.saveAs(packed);
    try {
      await page.getByLabel(/Choose or drop a workspace export/).setInputFiles(packed);
      await page.getByRole("button", { name: "Import workspace" }).click();
      await expect(page.getByRole("button", { name: "Open new workspace" })).toBeVisible();
      await page.getByRole("button", { name: "Open new workspace" }).click();
      await expect(page.getByRole("button", { name: "New endpoint" })).toBeVisible();
    } finally {
      rmSync(packed, { force: true });
    }
    const copied = (await page.getByTestId("base-url").innerText()).trim();
    expect(copied).not.toBe(original);
    await expect(page.getByText("/pets/:petId")).toBeVisible();
    const served = await request.get(`${copied}/pets/1`);
    expect(served.status()).toBe(200);
    expect(await served.json()).toEqual({ id: "1", name: "Ada" });

    await page.locator("summary").filter({ hasText: "Local owner" }).click();
    await page.getByRole("link", { name: "Admin", exact: true }).click();
    await page.getByRole("link", { name: "Overview" }).click();
    await expect(page.getByRole("heading", { name: "Requests" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Busiest routes" })).toBeVisible();
    await expect(page.getByRole("cell", { name: "/pets/1" })).toBeVisible();
    await expect(page.getByText(/last 24 hours/i).first()).toBeVisible();

    await page.getByRole("link", { name: "Audit log" }).click();
    await expect(page.getByRole("cell", { name: "openapi.import" })).toBeVisible();
    await expect(page.getByRole("cell", { name: "workspace.export" })).toBeVisible();
    await expect(page.getByRole("cell", { name: "workspace.import" })).toBeVisible();
    await page.getByLabel("Action").fill("openapi.import");
    await expect(page.getByRole("cell", { name: "workspace.export" })).toHaveCount(0);
    await expect(page.getByRole("cell", { name: "openapi.import" })).toBeVisible();
    await page.getByRole("cell", { name: "openapi.import" }).locator("xpath=ancestor::tr").getByRole("button", { name: "Details" }).click();
    await expect(page.locator(".audit-detail")).toContainText('"created": 2');
    await expect(page.getByText("super-secret-token")).toHaveCount(0);
    await page.getByLabel("Action").fill("missing.action");
    await expect(page.getByText("No events match these filters.")).toBeVisible();
  });

  test("import and overview stay inside a phone width", async ({ page }) => {
    await openBuilder(page);
    await page.setViewportSize({ width: 390, height: 844 });
    const menu = await page.getByRole("button", { name: "Menu" }).boundingBox();
    expect(menu).not.toBeNull();
    expect((menu?.x ?? 0) + (menu?.width ?? 0)).toBeLessThanOrEqual(390);
    await page.getByRole("button", { name: "Menu" }).click();
    await page.getByRole("link", { name: "Import / export" }).click();
    await expect(page.getByRole("heading", { name: "Import OpenAPI" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Import workspace" })).toBeVisible();
    const importBox = await page.getByRole("button", { name: "Import OpenAPI" }).boundingBox();
    expect(importBox?.height).toBeGreaterThanOrEqual(44);
    const overflow = await page.evaluate(() => {
      const main = document.querySelector("main");
      return main !== null && main.scrollWidth <= main.clientWidth + 1;
    });
    expect(overflow).toBe(true);
    await page.locator("summary").filter({ hasText: "Local owner" }).click();
    await page.getByRole("link", { name: "Admin", exact: true }).click();
    await page.getByRole("button", { name: "Menu" }).click();
    await page.getByRole("link", { name: "Overview" }).click();
    await expect(page.getByRole("heading", { name: "Workspaces" })).toBeVisible();
    const adminFits = await page.evaluate(() => {
      const main = document.querySelector("main");
      return main !== null && main.scrollWidth <= main.clientWidth + 1;
    });
    expect(adminFits).toBe(true);
    await page.getByRole("button", { name: "Menu" }).click();
    await page.getByRole("link", { name: "Audit log" }).click();
    await expect(page.getByRole("heading", { name: "Audit log" })).toBeVisible();
    const auditFits = await page.evaluate(() => {
      const main = document.querySelector("main");
      return main !== null && main.scrollWidth <= main.clientWidth + 1;
    });
    expect(auditFits).toBe(true);
  });
});
