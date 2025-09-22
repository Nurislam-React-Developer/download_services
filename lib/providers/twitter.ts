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
const plugin = createPluginProvider('twitter', {
  endpoint: PROVIDER_PLUGIN_ENDPOINT ?? '',
  apiKey: PROVIDER_PLUGIN_API_KEY
});

const patterns = [/https?:\/\/(www\.)?twitter\.com\//i, /https?:\/\/(www\.)?x\.com\//i];

const ensureDir = async (dir: string) => mkdir(dir, { recursive: true });

const fetchOEmbed = async (url: string): Promise<MediaMetadata | null> => {
  try {
    const { data } = await axios.get('https://publish.twitter.com/oembed', {
      params: { url }
    });
    const title = data?.author_name ? `Post by ${data.author_name}` : 'Twitter Media';
    return {
      provider: 'twitter',
      title,
      author: data.author_name,
      duration: undefined,
      thumbnail: undefined,
      formats: [
        { id: 'video', label: 'Video (MP4)', mimeType: 'video/mp4', type: 'video' },
        { id: 'image', label: 'Preview Image', mimeType: 'image/jpeg', type: 'image' }
      ]
    } satisfies MediaMetadata;
  } catch (error) {
    console.warn('[twitter] oEmbed failed', error);
    return null;
  }
};

const twitterProvider: Provider = {
  id: 'twitter',
  label: 'Twitter/X',
  match: (url: string) => patterns.some((pattern) => pattern.test(url)),
  async getInfo(url: string) {
    const pluginMeta = await plugin.resolveMeta(url);
    if (pluginMeta) {
      return pluginMeta;
    }

    const meta = await fetchOEmbed(url);
    if (!meta) {
      throw new Error('Unable to resolve Twitter media metadata');
    }
    return meta;
  },
  async download(options, ctx) {
    const pluginDownload = await plugin.download(options, ctx);
    if (pluginDownload) {
      return pluginDownload;
    }

    const meta = await fetchOEmbed(options.url);
    if (!meta) {
      throw new Error('Twitter downloads require provider plugin configuration');
    }

    const fetchEnhancement = async () => {
      try {
        const { data } = await axios.get(
          'https://cdn.syndication.twimg.com/v1/data/twitter-page',
          {
            params: { url: options.url }
          }
        );
        const firstMedia = data?.includes?.media?.[0];
        const mediaUrl: string | undefined = firstMedia?.video_info?.variants?.[0]?.url;
        return mediaUrl;
      } catch (error) {
        console.warn('[twitter] enhance failed', error);
        return undefined;
      }
    };

    const targetUrl = await fetchEnhancement();
    if (!targetUrl) {
      throw new Error('Twitter media source unavailable without external provider');
    }

    await ensureDir(ctx.tmpDir ?? TMP_DIR);
    const extension = options.type === 'image' ? 'jpg' : 'mp4';
    const fileName = `${randomUUID()}.${extension}`;
    const filePath = `${ctx.tmpDir ?? TMP_DIR}/${fileName}`;

    const response = await axios.get(targetUrl, { responseType: 'stream' });
    await pipeline(response.data, createWriteStream(filePath));
    ctx.onProgress?.(100, 'completed');

    return {
      fileName,
      filePath,
      mimeType: extension === 'jpg' ? 'image/jpeg' : 'video/mp4',
      metadata: meta
    };
  }
};

export default twitterProvider;
