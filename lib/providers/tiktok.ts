import axios from 'axios';
import { randomUUID } from 'crypto';
import { createWriteStream } from 'fs';
import { mkdir } from 'fs/promises';
import { pipeline } from 'stream/promises';
import { getEnv } from '@/lib/env';
import { createPluginProvider } from './plugin';
import type { Provider } from './types';
import type { MediaMetadata } from '@/types';

const { PROVIDER_PLUGIN_ENDPOINT, PROVIDER_PLUGIN_API_KEY, TMP_DIR } = getEnv();
const plugin = createPluginProvider('tiktok', {
  endpoint: PROVIDER_PLUGIN_ENDPOINT ?? '',
  apiKey: PROVIDER_PLUGIN_API_KEY
});

const TikTokPatterns = [/https?:\/\/(www\.)?tiktok\.com\//i, /https?:\/\/vm\.tiktok\.com\//i];

const ensureDir = async (dir: string) => {
  await mkdir(dir, { recursive: true });
};

const resolveMeta = async (url: string): Promise<MediaMetadata | null> => {
  try {
    const response = await axios.get('https://www.tiktok.com/oembed', {
      params: { url },
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; MediaSaver/1.0; +https://example.com)'
      }
    });

    const data = response.data as {
      author_name: string;
      author_url: string;
      title: string;
      thumbnail_url: string;
      duration?: number;
    };

    return {
      provider: 'tiktok',
      title: data.title,
      author: data.author_name,
      duration: data.duration,
      thumbnail: data.thumbnail_url,
      formats: [
        {
          id: 'video-default',
          label: 'Video (MP4)',
          mimeType: 'video/mp4',
          type: 'video'
        },
        {
          id: 'audio-default',
          label: 'Audio (MP3)',
          mimeType: 'audio/mpeg',
          type: 'audio'
        }
      ]
    } satisfies MediaMetadata;
  } catch (error) {
    console.warn('[tiktok] oEmbed failed', error);
    return null;
  }
};

const tiktokProvider: Provider = {
  id: 'tiktok',
  label: 'TikTok',
  match: (url: string) => TikTokPatterns.some((pattern) => pattern.test(url)),
  async getInfo(url: string) {
    const pluginMeta = await plugin.resolveMeta(url);
    if (pluginMeta) {
      return pluginMeta;
    }

    const fallback = await resolveMeta(url);
    if (!fallback) {
      throw new Error('Unable to resolve TikTok media metadata');
    }
    return fallback;
  },
  async download(options, ctx) {
    const pluginDownload = await plugin.download(options, ctx);
    if (pluginDownload) {
      return pluginDownload;
    }

    const meta = await resolveMeta(options.url);
    if (!meta) {
      throw new Error('Unable to download TikTok media');
    }

    const apiUrl = `https://www.tiktok.com/node/share/video-orig/${encodeURIComponent(options.url)}`;
    const response = await axios.get(apiUrl, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'Mozilla/5.0 (compatible; MediaSaver/1.0)'
      }
    });

    const itemInfo = response.data?.itemInfo?.itemStruct;
    const videoUrl: string | undefined = itemInfo?.video?.downloadAddr;
    const audioUrl: string | undefined = itemInfo?.music?.playUrl;

    const targetUrl = options.type === 'audio' ? audioUrl : videoUrl;

    if (!targetUrl) {
      throw new Error('TikTok media source is unavailable');
    }

    await ensureDir(ctx.tmpDir ?? TMP_DIR);
    const fileExtension = options.type === 'audio' ? 'mp3' : 'mp4';
    const fileName = `${randomUUID()}.${fileExtension}`;
    const filePath = `${ctx.tmpDir ?? TMP_DIR}/${fileName}`;
    const streamResponse = await axios.get(targetUrl, { responseType: 'stream' });

    await pipeline(streamResponse.data, createWriteStream(filePath));
    ctx.onProgress?.(100, 'completed');

    return {
      fileName,
      filePath,
      mimeType: options.type === 'audio' ? 'audio/mpeg' : 'video/mp4',
      metadata: meta
    };
  }
};

export default tiktokProvider;
