export default [
  {
    ignores: [
      "dist/**",
      "node_modules/**",
      "test-results/**",
      "playwright-report/**",
      ".wrangler/**",
    ],
  },
  {
    files: ["**/*.{js,mjs}"],
    rules: {
      "no-unused-vars": ["error", { args: "none", caughtErrors: "none" }],
      "no-unreachable": "error",
      "no-constant-binary-expression": "error",
      "no-dupe-keys": "error",
      "no-self-assign": "error",
      eqeqeq: "error",
      "prefer-const": "error",
    },
  },
];
