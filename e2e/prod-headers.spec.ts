import { expect, type APIRequestContext, test } from "@playwright/test";

// Runs only under playwright.prod.config.ts: the built Workers, not the dev server.

const ROUTES: Record<string, string[]> = {
  parliament: [
    "/",
    "/search?q=railway+safety",
    "/questions/RS-267-S86",
    "/questions/RS-267-S76",
    "/questions/nope",
    "/members",
    "/ministries/coal",
    "/lok-sabha",
    "/about",
    "/nope",
  ],
};
const isPage = (path: string) => !path.startsWith("/api/");

async function headersOf(request: APIRequestContext, path: string) {
  const res = await request.get(path);
  return { h: res.headers(), body: await res.text() };
}

for (const app of Object.keys(ROUTES)) {
  for (const path of ROUTES[app]!) {
    test(`${app} ${path}: production headers`, async ({ request, page }) => {
      test.skip(test.info().project.name !== app);

      const a = await headersOf(request, path);
      const b = await headersOf(request, path);
      const csp = a.h["content-security-policy"] ?? "";
      const scriptSrc = /script-src([^;]*)/.exec(csp)?.[1] ?? "";
      const nonce = /'nonce-([^']+)'/.exec(scriptSrc)?.[1];
      expect(nonce, "script-src nonce").toBeTruthy();
      expect(scriptSrc).not.toContain("'unsafe-inline'");
      expect(b.h["content-security-policy"]).not.toContain(`'nonce-${nonce}'`);
      expect(csp).toContain("object-src 'none'");
      expect(csp).toContain("frame-ancestors 'none'");
      expect(a.h["x-content-type-options"]).toBe("nosniff");
      expect(a.h["referrer-policy"]).toBe("strict-origin-when-cross-origin");
      expect(a.h["permissions-policy"]).toContain("camera=()");
      expect(a.h["strict-transport-security"]).toBe("max-age=31536000");
      if (!isPage(path)) return;

      // Every script tag carries this response's nonce.
      const tags = a.body.match(/<script\b[^>]*>/g) ?? [];
      expect(tags.length).toBeGreaterThan(0);
      for (const tag of tags) expect(tag).toContain(`nonce="${nonce}"`);

      const violations: string[] = [];
      page.on("console", (m) => {
        if (/Content.Security.Policy/i.test(m.text()))
          violations.push(m.text());
      });
      await page.goto(path, { waitUntil: "networkidle" });
      expect(violations).toEqual([]);
    });
  }
}

// Static assets skip the Worker; public/_headers gives them theirs.
for (const path of [
  "/records/RS-267-S86.json",
  "/fonts/source-serif-4-latin-400-normal.woff2",
]) {
  test(`parliament ${path}: static asset headers`, async ({ request }) => {
    const res = await request.get(path);
    expect(res.status()).toBe(200);
    const h = res.headers();
    expect(h["x-content-type-options"]).toBe("nosniff");
    expect(h["strict-transport-security"]).toBe("max-age=31536000");
    expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
  });
}
