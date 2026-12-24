import { defineConfig } from "@playwright/test";

const apps = [{ name: "parliament", port: 5181 }];

export default defineConfig({
  testDir: "e2e",
  testIgnore: "prod-headers.spec.ts", // playwright.prod.config.ts
  projects: apps.map(({ name, port }) => ({
    name,
    use: { baseURL: `http://localhost:${port}` },
  })),
  webServer: apps.map(({ name, port }) => ({
    command: `npm run dev -w @mp-tracker/${name} -- --port ${port} --strictPort`,
    url: `http://localhost:${port}/about`,
    timeout: 120_000,
    reuseExistingServer: !process.env.CI,
  })),
});
