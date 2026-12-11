const path = require('path');
const dotenv = require('dotenv');
const { z } = require('zod');

if (process.env.NODE_ENV !== 'test') {
  dotenv.config({ path: path.resolve(__dirname, '../../.env') });
}

const isTest = process.env.NODE_ENV === 'test';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(5000),
  MONGO_URI: isTest
    ? z.string().default('mongodb://localhost:27017/bidflow-test')
    : z.string().min(1, 'MONGO_URI is required'),
  REDIS_URL: z.string().optional().default(''),
  JWT_SECRET: isTest
    ? z.string().default('test-jwt-secret-key-at-least-16-chars')
    : z.string().min(16, 'JWT_SECRET must be at least 16 characters'),
  JWT_REFRESH_SECRET: isTest
    ? z.string().default('test-jwt-refresh-secret-key-at-least-16-chars')
    : z.string().min(16, 'JWT_REFRESH_SECRET must be at least 16 characters'),
  CLIENT_URL: z.string().url().default('http://localhost:5173'),
  CLOUDINARY_CLOUD_NAME: z.string().optional().default(''),
  CLOUDINARY_API_KEY: z.string().optional().default(''),
  CLOUDINARY_API_SECRET: z.string().optional().default(''),
  SMTP_HOST: z.string().optional().default(''),
  SMTP_PORT: z.preprocess(
    (v) => (v === '' || v === undefined || v === null ? undefined : Number(v)),
    z.number().int().positive().optional()
  ),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASS: z.string().optional().default(''),
  SETTINGS_ENC_KEY: z.string().optional().default(''),
  ADMIN_IP_ALLOWLIST: z.string().optional().default(''),
  AI_PROVIDER: z.enum(['mock', 'anthropic']).default('mock'),
  AI_MODEL: z.string().optional().default('claude-3-5-sonnet-latest'),
  ANTHROPIC_API_KEY: z.string().optional().default(''),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const formatted = parsed.error.issues
    .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
    .join('\n');
  console.error(`Invalid environment configuration:\n${formatted}`);
  process.exit(1);
}

module.exports = parsed.data;
