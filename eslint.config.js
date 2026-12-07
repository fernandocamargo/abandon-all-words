import { fixupPluginRules } from "@eslint/compat";
import eslintComments from "@eslint-community/eslint-plugin-eslint-comments";
import js from "@eslint/js";
import functional from "eslint-plugin-functional";
import importPlugin from "eslint-plugin-import";
import tseslint from "typescript-eslint";

const restrictedSyntax = [
  {
    selector: "ForStatement, ForInStatement, ForOfStatement, WhileStatement, DoWhileStatement",
    message: "Use map, filter, reduce, flatMap, or a small recursive helper instead of loops.",
  },
  {
    selector: "VariableDeclaration[kind='let']",
    message: "Use const and return new values instead of reassigning local bindings.",
  },
  {
    selector: "TSAnyKeyword",
    message: "Use unknown or a precise type instead of any.",
  },
];

const scriptRestrictedSyntax = restrictedSyntax.filter(
  (restriction) => restriction.selector !== "TSAnyKeyword",
);

const typedConfig = (config) => ({
  ...config,
  files: ["packages/**/*.ts"],
});

export default tseslint.config(
  {
    ignores: ["dist/**", "packages/**/dist/**", "node_modules/**", "tmp/**", ".refs/**"],
  },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked.map(typedConfig),
  ...tseslint.configs.stylisticTypeChecked.map(typedConfig),
  {
    files: ["packages/**/*.ts"],
    languageOptions: {
      parserOptions: {
        project: ["./packages/*/tsconfig.json"],
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: {
      "@eslint-community/eslint-comments": fixupPluginRules(eslintComments),
    },
    rules: {
      "@eslint-community/eslint-comments/no-restricted-disable": ["error", "*"],
      "@eslint-community/eslint-comments/no-unlimited-disable": "error",
      "@typescript-eslint/ban-ts-comment": [
        "error",
        {
          "ts-check": false,
          "ts-expect-error": true,
          "ts-ignore": true,
          "ts-nocheck": true,
        },
      ],
      "@typescript-eslint/consistent-type-definitions": "off",
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-inferrable-types": "off",
      "@typescript-eslint/no-unnecessary-condition": "off",
      "no-restricted-syntax": ["error", ...restrictedSyntax],
      "prefer-const": "error",
    },
  },
  {
    files: ["scripts/**/*.mjs"],
    languageOptions: {
      globals: {
        fetch: "readonly",
        process: "readonly",
        setInterval: "readonly",
      },
      parser: tseslint.parser,
      parserOptions: {
        projectService: {
          allowDefaultProject: ["scripts/*.mjs", "scripts/lib/*.mjs"],
          maximumDefaultProjectFileMatchCount_THIS_WILL_SLOW_DOWN_LINTING: 20,
        },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: {
      functional,
    },
    rules: {
      "functional/immutable-data": [
        "error",
        {
          ignoreClasses: false,
          ignoreImmediateMutation: true,
          ignoreMapsAndSets: false,
          ignoreNonConstDeclarations: false,
        },
      ],
      "no-restricted-syntax": ["error", ...scriptRestrictedSyntax],
      "prefer-const": "error",
    },
  },
  {
    files: ["packages/**/*.ts"],
    plugins: {
      functional,
      import: fixupPluginRules(importPlugin),
    },
    rules: {
      "functional/immutable-data": [
        "error",
        {
          ignoreClasses: false,
          ignoreImmediateMutation: true,
          ignoreMapsAndSets: false,
          ignoreNonConstDeclarations: false,
        },
      ],
      "functional/prefer-readonly-type": [
        "error",
        {
          allowLocalMutation: false,
          allowMutableReturnType: false,
          checkImplicit: false,
          ignoreClass: false,
          ignoreCollections: false,
          ignoreInterface: false,
        },
      ],
      "import/no-relative-parent-imports": "error",
      "import/order": [
        "error",
        {
          alphabetize: {
            caseInsensitive: true,
            order: "asc",
          },
          groups: [["builtin", "external"], "internal", ["parent", "sibling", "index"]],
          "newlines-between": "always",
          pathGroups: [
            {
              group: "internal",
              pattern: "@aaw/**",
              position: "after",
            },
          ],
          pathGroupsExcludedImportTypes: ["builtin"],
        },
      ],
      "prefer-destructuring": [
        "error",
        {
          AssignmentExpression: {
            array: false,
            object: true,
          },
          VariableDeclarator: {
            array: true,
            object: true,
          },
        },
        {
          enforceForRenamedProperties: false,
        },
      ],
    },
  },
  {
    files: ["packages/**/*.test.ts"],
    rules: {
      "functional/immutable-data": "off",
      "functional/prefer-readonly-type": "off",
    },
  },
  {
    files: [
      "packages/prose-ast/src/prose-ast/**/*.ts",
      "packages/prose-ast/test/prose-ast/**/*.ts",
    ],
    rules: {
      "functional/immutable-data": "off",
      "functional/prefer-readonly-type": "off",
      "import/no-relative-parent-imports": "off",
      "import/order": "off",
      "prefer-destructuring": "off",
    },
  },
);
