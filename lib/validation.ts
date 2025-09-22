import { z } from 'zod';

const ProviderEnum = z.enum(['youtube', 'tiktok', 'instagram', 'twitter', 'direct']);

export const urlSchema = z.object({
  url: z
    .string()
    .trim()
    .url('Введите корректный URL')
    .refine((value) => /^(https?):\/\//i.test(value), 'Требуется протокол http/https')
});

export const resolveSchema = urlSchema;

export const downloadSchema = z.object({
  url: z.string().url(),
  provider: ProviderEnum,
  formatId: z.string().min(1),
  quality: z.string().optional(),
  type: z.enum(['video', 'audio', 'image'])
});

export const statusSchema = z.object({
  jobId: z.string().uuid({ message: 'Некорректный идентификатор задачи' })
});

export type ResolveBody = z.infer<typeof resolveSchema>;
export type DownloadBody = z.infer<typeof downloadSchema>;
export type StatusQuery = z.infer<typeof statusSchema>;
