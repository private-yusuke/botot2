const { defineConfig, globalIgnores } = require("eslint/config");
const js = require("@eslint/js");
const ts = require("typescript-eslint");
const node = require("eslint-plugin-n");
const promise = require("eslint-plugin-promise");
const prettier = require("eslint-config-prettier/flat");

module.exports = defineConfig(
  globalIgnores(["built/"]),
  js.configs.recommended,
  promise.configs["flat/recommended"],
  {
    files: ["**/*.js"],
    extends: [node.configs["flat/recommended-script"]],
  },
  {
    files: ["eslint.config.js", "test/**/*.js"],
    settings: {
      n: {
        // Resolve test imports before a local build has been generated.
        resolverConfig: { alias: { "../built": "../src" } },
        tryExtensions: [".js", ".json", ".ts"],
      },
    },
    rules: {
      // Development files load devDependencies and the untracked build output.
      "n/no-unpublished-require": "off",
    },
  },
  {
    files: ["src/**/*.ts"],
    extends: [ts.configs.recommended],
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-require-imports": "off",
    },
  },
  prettier
);
