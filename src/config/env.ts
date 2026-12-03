import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'production', 'test'])
    .default('development'),
  PORT: z.coerce.number().int().positive().default(3333),
  HOST: z.string().trim().min(1).default('0.0.0.0'),
  DATABASE_URL: z.string().trim().min(1, 'DATABASE_URL is required'),
  JWT_SECRET: z.string().trim().min(1, 'JWT_SECRET is required'),
  JWT_EXPIRES_IN: z.string().trim().min(1).default('1d'),
  JUNTOS_SE_FAZ_API_URL: z
    .string()
    .trim()
    .url('JUNTOS_SE_FAZ_API_URL must be a valid URL'),
  JUNTOS_SE_FAZ_TOKEN: z
    .string()
    .trim()
    .min(1, 'JUNTOS_SE_FAZ_TOKEN is required'),
  WEBHOOK_SECRET: z.string().optional().default(''),
});

export type EnvConfig = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): EnvConfig {
  return envSchema.parse(source);
}

export const env: EnvConfig = loadEnv();
