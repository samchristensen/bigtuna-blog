import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    // Extra dist dirs from NEXT_DIST_DIR (see next.config.ts)
    ".next-*/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "mocks/**",
  ]),
]);

export default eslintConfig;
