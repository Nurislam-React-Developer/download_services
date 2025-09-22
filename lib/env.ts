import { z } from 'zod';

const envSchema = z.object({
  APP_URL: z.string().url().default('http://localhost:3000'),
  DOWNLOAD_SIZE_LIMIT_MB: z.coerce.number().positive().default(500),
  RATE_LIMIT_WINDOW_MINUTES: z.coerce.number().positive().default(10),
  RATE_LIMIT_MAX_REQUESTS: z.coerce.number().positive().default(20),
  TMP_DIR: z.string().default('./data/tmp'),
  PROVIDER_PLUGIN_ENDPOINT: z.string().optional(),
  PROVIDER_PLUGIN_API_KEY: z.string().optional()
});

export type AppEnv = z.infer<typeof envSchema>;

let cached: AppEnv | null = null;

export const getEnv = (): AppEnv => {
  if (!cached) {
    cached = envSchema.parse(process.env);
  }
  return cached;
};
