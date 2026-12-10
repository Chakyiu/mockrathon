import { expect, test, type Page } from "@playwright/test";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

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

test.describe.serial("builder", () => {
  test("creates a JSON mock that ingress returns", async ({ page, request }) => {
    await openBuilder(page);
    await page.getByRole("button", { name: "New endpoint" }).click();
    await page.getByLabel("Path").fill("/items/:id");
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.locator(".save-status")).toHaveText("Saved");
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

  test("respond controls explain actions and keep draft save behavior", async ({ page, request }) => {
    await openBuilder(page);
    await page.getByRole("button", { name: "New endpoint" }).click();
    await page.getByRole("dialog", { name: "New endpoint" }).getByLabel("Path").fill("/respond-controls");
    await page.getByRole("button", { name: "Create", exact: true }).click();

    const more = page.locator(".identity .more summary");
    await expect(more).toContainText("More actions");
    await expect(more).toHaveAttribute("aria-haspopup", "menu");
    await expect(page.locator(".save-status")).toHaveText("Unsaved changes");

    const removeContentType = page.getByRole("button", { name: "Remove Content-Type header" });
    await expect(removeContentType).toHaveText("Remove header");

    await page.getByRole("button", { name: "Add header" }).click();
    const newName = page.getByLabel("Header name").nth(1);
    await expect(newName).toBeFocused();
    await newName.fill("X-Trace");
    await page.getByLabel("Header value").nth(1).fill("abc123");
    await page.locator("#status-code").fill("202");
    await page.locator("#delay-ms").fill("5");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.locator(".save-status")).toHaveText("Saved");

    const base = (await page.getByTestId("base-url").innerText()).trim();
    const beforeRemoval = await request.get(`${base}/respond-controls`);
    expect(beforeRemoval.status()).toBe(202);
    expect(beforeRemoval.headers()["x-trace"]).toBe("abc123");

    await page.getByRole("button", { name: "Remove X-Trace header" }).click();
    await expect(page.getByLabel("Header name")).toBeFocused();
    const stillUnsaved = await request.get(`${base}/respond-controls`);
    expect(stillUnsaved.headers()["x-trace"]).toBe("abc123");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.locator(".save-status")).toHaveText("Saved");
    const afterSave = await request.get(`${base}/respond-controls`);
    expect(afterSave.headers()["x-trace"]).toBeUndefined();

    await page.reload();
    await expect(page.locator("#status-code")).toHaveValue("202");
    await expect(page.locator("#delay-ms")).toHaveValue("5");

    const file = join(fileURLToPath(new URL(".", import.meta.url)), "respond-pixel.png");
    writeFileSync(file, png);
    try {
      await page.getByRole("radio", { name: "Binary" }).click();
      await page.getByLabel("Choose file").setInputFiles(file);
      await expect(page.getByText("The file stays in Files.")).toBeVisible();
      const removeBinary = page.getByRole("button", { name: "Remove respond-pixel.png from response" });
      await expect(removeBinary).toHaveText("Remove from response");

      await page.getByRole("button", { name: "Save" }).click();
      await expect(page.locator(".save-status")).toHaveText("Saved");
      const attached = await request.get(`${base}/respond-controls`);
      expect(attached.headers()["content-type"]).toContain("image/png");
      expect((await attached.body()).length).toBeGreaterThan(0);

      await removeBinary.click();
      await expect(page.getByRole("radio", { name: "None" })).toHaveAttribute("aria-checked", "true");
      await expect(page.locator(".save-status")).toHaveText("Unsaved changes");
      const stillAttached = await request.get(`${base}/respond-controls`);
      expect(stillAttached.headers()["content-type"]).toContain("image/png");

      await page.getByRole("button", { name: "Save" }).click();
      await expect(page.locator(".save-status")).toHaveText("Saved");
      const detached = await request.get(`${base}/respond-controls`);
      expect(detached.headers()["content-type"] ?? "").not.toContain("image/png");
      expect((await detached.body()).length).toBe(0);

      await page.getByRole("link", { name: "Files", exact: true }).click();
      await expect(page.getByText("respond-pixel.png")).toBeVisible();
    } finally {
      rmSync(file, { force: true });
    }
  });

  test("edits overview details and controls cases", async ({ page }) => {
    await openBuilder(page);
    await page.getByRole("button", { name: "New endpoint" }).click();
    await page.getByRole("dialog", { name: "New endpoint" }).getByLabel("Path").fill("/overview-case");
    await page.getByRole("button", { name: "Create", exact: true }).click();

    await expect(page.getByRole("tab", { name: "Respond", exact: true })).toHaveAttribute("aria-selected", "true");
    await page.getByRole("tab", { name: "Overview", exact: true }).click();
    const innerTabs = page.getByRole("tablist", { name: "Endpoint" });
    await expect(innerTabs.getByRole("tab").first()).toHaveText("Overview");
    const caseStrip = page.getByRole("tablist", { name: "Cases" });

    await expect(page.getByLabel("Name")).toBeDisabled();
    await page.getByLabel("Description").fill("Fallback first line\n\nFallback second line");
    await page.getByRole("switch", { name: "Case enabled" }).click();
    await expect(caseStrip.getByRole("tab", { name: /Otherwise/ })).toContainText("Off");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.locator(".save-status")).toHaveText("Saved");

    await page.getByRole("button", { name: "Add case" }).click();
    await page.getByLabel("Name").fill("First overview case");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.locator(".save-status")).toHaveText("Saved");

    await page.getByRole("button", { name: "Add case" }).click();
    await page.getByLabel("Name").fill("Second overview case");
    await page.getByLabel("Description").fill("Second first line\n\nSecond second line");
    await page.getByRole("button", { name: "Move case up" }).click();
    await expect(caseStrip.locator("button[role=tab]").nth(0)).toContainText("Second overview case");
    await page.getByRole("switch", { name: "Case enabled" }).click();
    await expect(caseStrip.locator("button[role=tab]").nth(0)).toContainText("Off");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.locator(".save-status")).toHaveText("Saved");

    await page.reload();
    await page.getByRole("tab", { name: "Overview", exact: true }).click();
    await page.getByRole("tab", { name: /Second overview case/ }).click();
    await expect(page.getByLabel("Description")).toHaveValue("Second first line\n\nSecond second line");
    await expect(page.getByRole("switch", { name: "Case enabled" })).toHaveAttribute("aria-checked", "false");

    await page.locator(".overview-danger").getByRole("button", { name: "Delete case" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete case" }).click();
    await expect(caseStrip).not.toContainText("Second overview case");
    await expect(page.getByText("Unsaved changes")).toBeVisible();
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.locator(".save-status")).toHaveText("Saved");

    await page.getByRole("tab", { name: /Otherwise/ }).click();
    await expect(page.getByLabel("Name")).toBeDisabled();
    await expect(page.getByRole("button", { name: "Move case up" })).toHaveCount(0);
    await expect(page.locator(".overview-danger")).toContainText("has no delete action");
  });

  test("uploads, searches, replaces, and deletes a file", async ({ page }) => {
    await openBuilder(page);
    await page.getByRole("link", { name: "Files", exact: true }).click();
    const directory = fileURLToPath(new URL(".", import.meta.url));
    const file = join(directory, "pixel.png");
    const replacement = join(directory, "replacement.png");
    writeFileSync(file, png);
    writeFileSync(replacement, png);
    try {
      await expect(page.getByRole("heading", { name: "Files", exact: true })).toBeVisible();
      await expect(page.getByText("No files yet")).toBeVisible();
      await page.getByLabel("Upload file").setInputFiles(file);
      await expect(page.getByText("pixel.png uploaded. It is ready to use in a binary response.")).toBeVisible();
      await expect(page.getByText("pixel.png", { exact: true })).toBeVisible();
      await expect(page.getByText("image/png")).toBeVisible();
      await expect(page.getByText("Not used").first()).toBeVisible();

      await page.getByLabel("Search files").fill("missing");
      await expect(page.getByText("No matching files")).toBeVisible();
      await page.getByLabel("Search files").fill("");

      const chooser = page.waitForEvent("filechooser");
      await page.getByRole("button", { name: "Replace", exact: true }).click();
      await (await chooser).setFiles(replacement);
      await expect(page.getByText("Replacement ready. Endpoint references still point at this file entry.")).toBeVisible();
      await expect(page.getByText("replacement.png", { exact: true })).toBeVisible();
      await expect(page.getByText("pixel.png", { exact: true })).toHaveCount(0);

      await page.getByRole("button", { name: "Delete", exact: true }).click();
      await expect(page.getByRole("dialog", { name: "Delete file" })).toContainText(
        "This file is not currently used by an endpoint.",
      );
      await page.getByRole("dialog", { name: "Delete file" }).getByRole("button", { name: "Delete file" }).click();
      await expect(page.getByText("replacement.png deleted.")).toBeVisible();
      await expect(page.getByText("No files yet")).toBeVisible();
    } finally {
      rmSync(file, { force: true });
      rmSync(replacement, { force: true });
    }
  });

  test("renders the script editor at full width and deletes a case and endpoint from the Script tab", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    await openBuilder(page);
    await page.getByRole("button", { name: "New endpoint" }).click();
    await page.getByRole("dialog", { name: "New endpoint" }).getByLabel("Path").fill("/health");
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.locator(".save-status")).toHaveText("Saved");

    await page.getByRole("button", { name: "Add case" }).click();
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.locator(".save-status")).toHaveText("Saved");
    await page.getByRole("tab", { name: "Otherwise" }).click();
    await page.getByRole("tab", { name: "Script" }).click();

    const wellBox = await page.locator(".well-block").boundingBox();
    expect(wellBox).not.toBeNull();
    expect(wellBox!.width).toBeGreaterThan(300);

    await page.getByRole("tab", { name: "Case 1" }).click();
    await page.locator(".identity .more summary").click();
    await page.getByRole("button", { name: "Delete case" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete case" }).click();
    await expect(page.getByRole("tablist", { name: "Cases" }).getByRole("tab")).toHaveCount(1);
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.locator(".save-status")).toHaveText("Saved");

    await page.locator(".identity .more summary").click();
    await page.getByRole("button", { name: "Delete endpoint" }).click();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(page.getByRole("button", { name: "GET /health" })).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  });

  test("closes the endpoint list at responsive widths", async ({ page }) => {
    await openBuilder(page);
    await page.getByRole("button", { name: "New endpoint" }).click();
    await page.getByRole("dialog", { name: "New endpoint" }).getByLabel("Path").fill("/responsive-source");
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.locator(".save-status")).toHaveText("Saved");
    await page.getByRole("button", { name: "New endpoint" }).click();
    await page.getByRole("dialog", { name: "New endpoint" }).getByLabel("Path").fill("/responsive-target");
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.locator(".save-status")).toHaveText("Saved");

    for (const width of [1000, 500]) {
      await page.setViewportSize({ width, height: 800 });
      const toggle = page.getByRole("button", { name: "Endpoints" });
      const list = page.locator(".list");
      const close = list.getByRole("button", { name: "Close" });

      await expect(toggle).toBeVisible();
      await toggle.click();
      await expect(list).toHaveClass(/open/);
      await expect(close).toBeVisible();
      await close.click();
      await expect(list).not.toHaveClass(/open/);

      await toggle.click();
      await expect(list).toHaveClass(/open/);
      const target = width === 1000 ? "GET /responsive-source" : "GET /responsive-target";
      await list.getByRole("button", { name: target }).click();
      await expect(list).not.toHaveClass(/open/);
    }
  });

  test("test tab uses the control server when the browser cannot reach ingress", async ({ page, request }) => {
    await openBuilder(page);
    await page.getByRole("button", { name: "New endpoint" }).click();
    await page.getByRole("dialog", { name: "New endpoint" }).getByLabel("Path").fill("/health");
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.locator(".save-status")).toHaveText("Saved");

    const base = (await page.getByTestId("base-url").innerText()).trim();
    const response = await request.get(`${base}/health?status=paid`);
    expect(response.status()).toBe(200);
    expect(await response.json()).toEqual({ ok: true });

    await page.route(`${base}/**`, (route) => route.abort());
    await page.getByRole("tab", { name: "Test" }).click();
    await page.getByLabel("Query").fill("status=paid");
    await page.getByRole("button", { name: "Send" }).click();
    const result = page.getByTestId("try-result");
    await expect(result).toContainText("200");
    await expect(result).toContainText("Otherwise");
    await expect(result).toContainText('"ok": true');
  });
});
