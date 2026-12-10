// Vitest config used only by tf-kit (logic layer tests).
// Run: npx vitest run -c vitest.tf.config.ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/tf/logic/**/*.test.ts'],
    reporters: ['default', 'json'],
    outputFile: { json: './.tf-kit/report-vitest.json' },
  },
});
