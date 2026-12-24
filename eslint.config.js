import js from "@eslint/js";
import tseslint from "typescript-eslint";

// React rules come back with the first app.
export default tseslint.config(
  {
    ignores: ["**/build/", "**/.wrangler/", "**/worker-configuration.d.ts"],
  },
  js.configs.recommended,
  tseslint.configs.recommended,
);
