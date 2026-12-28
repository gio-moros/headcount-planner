import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    testTimeout: 30000,
    coverage: {
      provider: 'v8',
      include: ['app/**/*.{ts,tsx}', 'src/**/*.{ts,tsx}'],
      exclude: ['src/domain/sample.ts', 'src/domain/types.ts'],
      reporter: ['text-summary', 'json-summary', 'lcov', 'html'],
      thresholds: {
        statements: 84,
        branches: 77,
        functions: 78,
        lines: 85,
        'src/domain/**/*.ts': { statements: 98, branches: 92, functions: 100, lines: 100 },
      },
    },
  },
  resolve: { conditions: ['node'] },
});
