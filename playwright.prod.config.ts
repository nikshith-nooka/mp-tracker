import { defineConfig } from "@playwright/test";

// The production build, served by `vite preview`, which runs the built Worker
// in workerd, so these are the real response headers.
const apps = [{ name: "parliament", port: 4181 }];

export default defineConfig({
  testDir: "e2e",
  testMatch: "prod-headers.spec.ts",
  projects: apps.map(({ name, port }) => ({
    name,
    use: { baseURL: `http://localhost:${port}` },
  })),
  webServer: apps.map(({ name, port }) => ({
    command: `npm run build -w @mp-tracker/${name} && npm exec -w @mp-tracker/${name} -- vite preview --port ${port} --strictPort`,
    url: `http://localhost:${port}/about`,
    timeout: 240_000,
    reuseExistingServer: false,
  })),
});
