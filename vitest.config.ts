import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    clearMocks: true,
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://postgres:postgres@localhost:5433/payments_db?schema=public',
      JWT_SECRET: 'vitest-jwt-secret-only',
      JUNTOS_SE_FAZ_API_URL: 'https://www.juntosefaz.com.br/gateway/api/v1',
      JUNTOS_SE_FAZ_TOKEN: 'vitest-staging-token',
    },
  },
});
