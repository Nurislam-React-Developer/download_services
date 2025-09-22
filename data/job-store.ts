import { randomUUID } from 'crypto';
import { unlink } from 'fs/promises';
import path from 'path';
import { getEnv } from '@/lib/env';
import type { DownloadJob } from '@/types';

const { TMP_DIR } = getEnv();

const JOB_TTL_MS = 30 * 60 * 1000;

const jobs = new Map<string, DownloadJob>();

const scheduleCleanup = (jobId: string, filePath?: string) => {
  setTimeout(async () => {
    jobs.delete(jobId);
    if (!filePath) return;
    try {
      await unlink(filePath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        console.warn(`[cleanup] failed to remove ${filePath}`, error);
      }
    }
  }, JOB_TTL_MS).unref?.();
};

export const createJob = (url: string, provider: DownloadJob['provider']): DownloadJob => {
  const now = Date.now();
  const job: DownloadJob = {
    id: randomUUID(),
    url,
    provider,
    status: 'queued',
    progress: 0,
    stage: 'queued',
    createdAt: now,
    updatedAt: now
  };
  jobs.set(job.id, job);
  return job;
};

export const updateJob = (
  jobId: string,
  patch: Partial<Omit<DownloadJob, 'id' | 'createdAt' | 'url' | 'provider'>> &
    Pick<DownloadJob, 'status'>
): DownloadJob | null => {
  const current = jobs.get(jobId);
  if (!current) return null;
  const next: DownloadJob = {
    ...current,
    ...patch,
    updatedAt: Date.now()
  };
  jobs.set(jobId, next);
  return next;
};

export const patchJob = (jobId: string, patch: Partial<DownloadJob>): DownloadJob | null => {
  const current = jobs.get(jobId);
  if (!current) return null;
  const next: DownloadJob = {
    ...current,
    ...patch,
    updatedAt: Date.now()
  };
  jobs.set(jobId, next);
  return next;
};

export const getJob = (jobId: string) => jobs.get(jobId) ?? null;

export const listRecentJobs = (limit = 10): DownloadJob[] => {
  return Array.from(jobs.values())
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, limit);
};

export const finalizeJob = (
  jobId: string,
  next: Pick<DownloadJob, 'downloadPath' | 'downloadFilename' | 'mimeType'>
) => {
  const job = jobs.get(jobId);
  if (!job) return null;
  const updated: DownloadJob = {
    ...job,
    ...next,
    status: 'completed',
    progress: 100,
    stage: 'completed',
    updatedAt: Date.now()
  };
  jobs.set(jobId, updated);
  scheduleCleanup(jobId, next.downloadPath);
  return updated;
};

export const failJob = (jobId: string, error: string) => {
  const job = jobs.get(jobId);
  if (!job) return null;
  const updated: DownloadJob = {
    ...job,
    status: 'error',
    stage: 'error',
    error,
    updatedAt: Date.now()
  };
  jobs.set(jobId, updated);
  scheduleCleanup(jobId, job.downloadPath ? path.resolve(job.downloadPath) : undefined);
  return updated;
};

export const touchJobProgress = (jobId: string, progress: number, stage: string) => {
  const job = jobs.get(jobId);
  if (!job) return null;
  const updated: DownloadJob = {
    ...job,
    progress,
    stage,
    updatedAt: Date.now()
  };
  jobs.set(jobId, updated);
  return updated;
};

export const tmpDir = TMP_DIR;
