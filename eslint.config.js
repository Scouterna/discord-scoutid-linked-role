import js from "@eslint/js";
import pluginN from "eslint-plugin-n";
import noSecrets from "eslint-plugin-no-secrets";
import promise from "eslint-plugin-promise";
import * as regexp from "eslint-plugin-regexp";
import globals from "globals";

/**
 * ESLint flat config.
 *
 * The extension was already installed — it ships with the `javascript-node`
 * devcontainer image, along with a global `eslint` — and it threw
 * `Could not find config file` for every file it looked at, because ESLint 9+
 * requires this file and the repository had none. 175 errors in one session's
 * log, none of them about the code. This is the file that was missing.
 *
 * Deliberately close to `recommended`. Nothing stylistic lives here: Prettier
 * owns formatting (see prettier.config.mjs), so there is no overlap to
 * arbitrate and no need for eslint-config-prettier. What is added below says
 * something about intent or about a mistake this code can make, not about
 * layout:
 *
 * - promise: slash commands ACK at once and do the real work in the
 *   background, and a promise nobody awaits or catches there fails without a
 *   word in the log.
 * - n: the code runs on one Node version, and this catches APIs it lacks and
 *   imports of packages that are not declared.
 * - regexp: role patterns and nickname suffixes are matched with regexes built
 *   around member-written names.
 * - no-secrets: the repository is public, and a token pasted into a test or a
 *   comment would be published with the next push.
 */
export default [
  {
    // node_modules is ignored by default; these are not.
    ignores: [
      "docs/**",
      "logs/**",
      ".azure-scouterna/**",
      "src/templates/**", // HTML, not JavaScript
    ],
  },
  js.configs.recommended,
  pluginN.configs["flat/recommended-module"],
  promise.configs["flat/recommended"],
  regexp.configs["flat/recommended"],
  {
    files: ["src/**/*.js", "test/**/*.mjs", "*.js", "*.mjs"],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: "module",
      // Everything here runs in node: process, console, fetch, setTimeout,
      // Buffer, URL. Without this, `no-undef` reports all of them.
      globals: { ...globals.node },
    },
    rules: {
      // `!= null` is used on purpose and in a load-bearing way — a ScoutNet
      // `cancelled_date` is either a date string or absent, and `!= null`
      // catches both null and undefined in one test. So loose equality is
      // enforced *except* against null, where it is the idiom.
      eqeqeq: ["error", "always", { null: "ignore" }],
      "no-var": "error",
      "prefer-const": "error",
      // The fake storage connection strings in the tests read as secrets to
      // the scanner.
      "no-secrets/no-secrets": [
        "error",
        {
          ignoreContent: [
            "AccountName=(unittest|devstoreaccount1);",
            "AZURITE_TABLE_HOST=",
          ],
        },
      ],
      // A chain that ends in finally() after a catch(), or a then() with a
      // rejection handler, has handled its rejection.
      "promise/catch-or-return": [
        "error",
        { allowFinally: true, allowThen: true },
      ],
      // Tests name the resolver as they like; that is naming, not a mistake.
      "promise/param-names": "off",
      // Every entry point here is a process of its own – the server, the
      // nightly jobs, the scripts – and exits after it has drained or failed.
      // There is no caller to throw to.
      "n/no-process-exit": "off",
    },
    plugins: { "no-secrets": noSecrets },
  },
  {
    // Tooling and tests never ship in the image, so importing a devDependency
    // is what they are supposed to do.
    files: ["*.config.js", "*.config.mjs", "test/**/*.mjs"],
    rules: {
      "n/no-unpublished-import": "off",
    },
  },
];
