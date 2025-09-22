import { getEnv } from '@/lib/env';
import { getProvider } from '@/lib/providers';
import type { DownloadOptions } from '@/types';
import { failJob, finalizeJob, touchJobProgress, updateJob } from '@/data/job-store';
import { notifyJobUpdate } from '@/lib/progress-bus';

export const runDownload = async (jobId: string, options: DownloadOptions) => {
  const provider = getProvider(options.provider);
  if (!provider) {
    throw new Error(`Provider ${options.provider} not found`);
  }

  const env = getEnv();
  updateJob(jobId, { status: 'running', stage: 'preparing' });
  notifyJobUpdate(jobId);

  try {
    const result = await provider.download(options, {
      tmpDir: env.TMP_DIR,
      sizeLimitBytes: env.DOWNLOAD_SIZE_LIMIT_MB * 1024 * 1024,
      onProgress: (progress, stage) => {
        touchJobProgress(jobId, progress, stage ?? 'downloading');
        notifyJobUpdate(jobId);
      }
    });

    const finalized = finalizeJob(jobId, {
      downloadFilename: result.fileName,
      downloadPath: result.filePath,
      mimeType: result.mimeType
    });
    notifyJobUpdate(jobId);
    return finalized;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Download failed';
    failJob(jobId, message);
    notifyJobUpdate(jobId);
    throw error;
  }
};
