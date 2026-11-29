import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    testTimeout: 30000,
    coverage: {
      provider: 'v8',
      include: ['src/domain/**/*.ts'],
      exclude: ['src/domain/sample.ts', 'src/domain/types.ts'],
      reporter: ['text-summary', 'json-summary', 'lcov', 'html'],
      thresholds: { statements: 94, branches: 88, functions: 97, lines: 95 },
    },
  },
  resolve: { conditions: ['node'] },
});
