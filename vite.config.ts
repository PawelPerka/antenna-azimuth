import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative asset paths, so the build works at any address: the site root locally and
  // https://<user>.github.io/<repo>/ on GitHub Pages.
  base: './',
  test: {
    // Playwright specs live in tests/e2e and run with `npm run test:e2e`.
    include: ['tests/unit/**/*.test.ts'],
  },
});
