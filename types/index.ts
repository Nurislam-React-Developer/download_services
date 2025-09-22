export type ProviderId = 'youtube' | 'tiktok' | 'instagram' | 'twitter' | 'direct';

export type MediaType = 'video' | 'audio' | 'image';

export interface MediaFormat {
  id: string;
  label: string;
  quality?: string;
  mimeType: string;
  type: MediaType;
  url?: string;
  bitrate?: number;
  sizeEstimate?: number;
}

export interface MediaMetadata {
  provider: ProviderId;
  title: string;
  author?: string;
  duration?: number;
  thumbnail?: string;
  formats: MediaFormat[];
  description?: string;
}

export interface ResolveResponse {
  provider: ProviderId;
  meta: MediaMetadata;
}

export interface DownloadOptions {
  url: string;
  provider: ProviderId;
  formatId: string;
  quality?: string;
  type: MediaType;
}

export interface DownloadJob {
  id: string;
  url: string;
  provider: ProviderId;
  status: 'queued' | 'running' | 'completed' | 'error';
  progress: number;
  stage: string;
  error?: string;
  downloadPath?: string;
  downloadFilename?: string;
  mimeType?: string;
  createdAt: number;
  updatedAt: number;
}
