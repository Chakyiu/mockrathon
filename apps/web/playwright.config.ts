import { defineConfig, devices } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));
const dataDir = mkdtempSync(join(tmpdir(), "mockrathon-m5-"));

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: "http://127.0.0.1:18088",
    ...devices["Desktop Chrome"],
  },
  webServer: {
    command: "node apps/server/dist/index.js",
    cwd: root,
    url: "http://127.0.0.1:18088/",
    timeout: 120_000,
    reuseExistingServer: false,
    env: {
      ...process.env,
      MOCKRATHON_INGRESS_PORT: "18080",
      MOCKRATHON_CONTROL_PORT: "18088",
      MOCKRATHON_DATA_DIR: dataDir,
      MOCKRATHON_BOOTSTRAP_EMAIL: "",
      MOCKRATHON_BOOTSTRAP_PASSWORD: "",
      NODE_OPTIONS: "--no-node-snapshot",
    },
  },
});
