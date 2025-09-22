import type { DownloadJob, DownloadOptions, MediaMetadata, ProviderId } from '@/types';

export interface DownloadContext {
  tmpDir: string;
  sizeLimitBytes: number;
  onProgress?: (progress: number, stage?: string) => void;
  signal?: AbortSignal;
}

export interface DownloadResult {
  filePath: string;
  fileName: string;
  mimeType: string;
  metadata: MediaMetadata;
}

export interface Provider {
  id: ProviderId;
  label: string;
  match: (url: string) => boolean;
  getInfo: (url: string, signal?: AbortSignal) => Promise<MediaMetadata>;
  download: (options: DownloadOptions, ctx: DownloadContext) => Promise<DownloadResult>;
}

export interface PluginProviderConfig {
  endpoint: string;
  apiKey?: string;
}

export interface PluginProvider {
  id: ProviderId;
  resolveMeta: (url: string) => Promise<MediaMetadata | null>;
  download: (
    options: DownloadOptions,
    ctx: DownloadContext
  ) => Promise<DownloadResult | null>;
}

export interface ProviderPluginFactory {
  create: (config: PluginProviderConfig) => PluginProvider;
}

export type JobWriter = (job: Partial<DownloadJob>) => void;
