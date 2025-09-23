import axios from 'axios';
import type {
  DownloadContext,
  DownloadResult,
  PluginProvider,
  PluginProviderConfig
} from './types';
import type { DownloadOptions, MediaMetadata, ProviderId } from '@/types';

const DEFAULT_TIMEOUT = 15000;

export const createPluginProvider = (
  providerId: ProviderId,
  config: PluginProviderConfig
): PluginProvider => {
  if (!config.endpoint) {
    return {
      id: providerId,
      resolveMeta: async () => null,
      download: async () => null
    };
  }

  const client = axios.create({
    baseURL: config.endpoint,
    timeout: DEFAULT_TIMEOUT,
    headers: config.apiKey ? { 'x-api-key': config.apiKey } : undefined
  });

  const resolveMeta = async (url: string): Promise<MediaMetadata | null> => {
    try {
      const response = await client.post('/resolve', { url, provider: providerId });
      return response.data?.meta ?? null;
    } catch (error) {
      console.warn(`[plugin:${providerId}] resolve failed`, error);
      return null;
    }
  };

  const download = async (
    options: DownloadOptions,
    ctx: DownloadContext
  ): Promise<DownloadResult | null> => {
    try {
      const response = await client.post('/download', options, {
        responseType: 'arraybuffer'
      });
      const fileName = response.headers['x-filename'] || `${providerId}-download.bin`;
      const filePath = `${ctx.tmpDir}/${Date.now()}-${fileName}`;
      await import('fs/promises').then(({ mkdir }) => mkdir(ctx.tmpDir, { recursive: true }));
      const buffer = Buffer.from(response.data);
      if (buffer.byteLength > ctx.sizeLimitBytes) {
        throw new Error('Downloaded file exceeds configured size limit');
      }
      await import('fs/promises').then(({ writeFile }) =>
        writeFile(filePath, buffer as NodeJS.ArrayBufferView)
      );

      return {
        fileName,
        filePath,
        mimeType: response.headers['content-type'] || 'application/octet-stream',
        metadata: response.data?.meta ?? {
          provider: providerId,
          title: fileName,
          formats: []
        }
      };
    } catch (error) {
      console.warn(`[plugin:${providerId}] download failed`, error);
      return null;
    }
  };

  return {
    id: providerId,
    resolveMeta,
    download
  };
};
