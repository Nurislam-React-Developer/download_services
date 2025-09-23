import axios from 'axios';
import { randomUUID } from 'crypto';
import { createWriteStream } from 'fs';
import { mkdir } from 'fs/promises';
import { pipeline } from 'stream/promises';
import { getEnv } from '@/lib/env';
import { createPluginProvider } from './plugin';
import type { Provider } from './types';
import type { MediaFormat, MediaMetadata } from '@/types';

const { PROVIDER_PLUGIN_ENDPOINT, PROVIDER_PLUGIN_API_KEY, TMP_DIR } = getEnv();
const plugin = createPluginProvider('instagram', {
  endpoint: PROVIDER_PLUGIN_ENDPOINT ?? '',
  apiKey: PROVIDER_PLUGIN_API_KEY
});

const matchers = [/https?:\/\/www\.instagram\.com\//i, /https?:\/\/instagram\.com\//i];

const IG_REQUEST_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8'
};

const ensureDir = async (dir: string) => {
  await mkdir(dir, { recursive: true });
};

interface OpenGraphMeta {
  title?: string;
  description?: string;
  image?: string;
  video?: string;
}

const extractMetaContent = (html: string, property: string) => {
  const regex = new RegExp(`<meta[^>]+property="${property}"[^>]+content="([^"]+)"`, 'i');
  const match = html.match(regex);
  return match?.[1];
};

const fetchOpenGraph = async (url: string): Promise<OpenGraphMeta | null> => {
  try {
    const { data } = await axios.get<string>(url, {
      headers: IG_REQUEST_HEADERS,
      maxRedirects: 2
    });

    const title = extractMetaContent(data, 'og:title') ?? undefined;
    const description = extractMetaContent(data, 'og:description') ?? undefined;
    const image = extractMetaContent(data, 'og:image') ?? undefined;
    const secureVideo = extractMetaContent(data, 'og:video:secure_url');
    const video = secureVideo ?? extractMetaContent(data, 'og:video');

    return { title, description, image, video: video ?? undefined };
  } catch (error) {
    console.warn('[instagram] open graph fetch failed', error);
    return null;
  }
};

const fetchHdThumbnail = async (url: string): Promise<string | null> => {
  try {
    const { data } = await axios.get(url, {
      headers: IG_REQUEST_HEADERS
    });

    const sharedDataMatch = data.match(
      /<script type="text\/(?:javascript|json)">window\._sharedData = (.*?);<\/script>/
    );
    if (!sharedDataMatch) {
      return null;
    }
    const sharedData = JSON.parse(sharedDataMatch[1]);
    const entry = sharedData?.entry_data?.PostPage?.[0]?.graphql?.shortcode_media;
    const hdSrc = entry?.display_resources?.slice(-1)?.[0]?.src;
    return typeof hdSrc === 'string' ? hdSrc : null;
  } catch (error) {
    console.warn('[instagram] HD thumbnail fetch failed', error);
    return null;
  }
};

const parseAuthor = (author?: string, description?: string) => {
  if (author) return author;
  if (!description) return undefined;
  const [candidate] = description.split('•');
  return candidate?.trim();
};

const buildFormats = (thumbnail?: string, videoUrl?: string): MediaFormat[] => {
  const formats: MediaFormat[] = [];

  if (videoUrl) {
    formats.push({
      id: 'video-original',
      label: 'Видео (MP4)',
      mimeType: 'video/mp4',
      type: 'video',
      url: videoUrl
    });
  }

  if (thumbnail) {
    formats.push({
      id: 'preview-image',
      label: 'Preview Image',
      mimeType: 'image/jpeg',
      type: 'image',
      url: thumbnail
    });
  }

  return formats;
};

const resolveMetadata = async (url: string): Promise<MediaMetadata | null> => {
  let oEmbed: Record<string, unknown> | null = null;
  try {
    const { data } = await axios.get('https://www.instagram.com/oembed/', {
      params: { url, omitscript: true },
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; MediaSaver/1.0)'
      }
    });
    oEmbed = data as Record<string, unknown>;
  } catch (error) {
    console.warn('[instagram] oEmbed failed', error);
  }

  const openGraph = await fetchOpenGraph(url);

  if (!oEmbed && !openGraph) {
    return null;
  }

  const baseThumbnail = (oEmbed?.thumbnail_url as string | undefined) ?? openGraph?.image;
  const hdThumbnail = baseThumbnail ? await fetchHdThumbnail(url).catch(() => null) : null;
  const thumbnail = hdThumbnail ?? baseThumbnail;
  const video = openGraph?.video;
  const title = (oEmbed?.title as string | undefined) ?? openGraph?.title ?? 'Instagram Media';
  const author = parseAuthor(oEmbed?.author_name as string | undefined, openGraph?.description);

  return {
    provider: 'instagram',
    title,
    author,
    duration: undefined,
    thumbnail,
    formats: buildFormats(thumbnail, video)
  } satisfies MediaMetadata;
};

const instagramProvider: Provider = {
  id: 'instagram',
  label: 'Instagram',
  match: (url: string) => matchers.some((pattern) => pattern.test(url)),
  async getInfo(url: string) {
    const pluginMeta = await plugin.resolveMeta(url);
    if (pluginMeta) {
      return pluginMeta;
    }

    const meta = await resolveMetadata(url);
    if (!meta) {
      throw new Error('Unable to resolve Instagram media metadata');
    }
    return meta;
  },
  async download(options, ctx) {
    const pluginDownload = await plugin.download(options, ctx);
    if (pluginDownload) {
      return pluginDownload;
    }

    const meta = await resolveMetadata(options.url);
    if (!meta) {
      throw new Error('Instagram media requires plugin configuration');
    }

    if (options.type === 'image') {
      if (!meta.thumbnail) {
        throw new Error('Превью изображение недоступно для этого поста');
      }
      const response = await axios.get<ArrayBuffer>(meta.thumbnail, {
        responseType: 'arraybuffer',
        headers: IG_REQUEST_HEADERS
      });
      const originalBuffer = Buffer.from(response.data);

      let processed = originalBuffer;
      try {
        const sharp = (await import('sharp')).default;
        const image = sharp(originalBuffer);
        const metadata = await image.metadata();

        if (metadata.width && metadata.width < 1080) {
          processed = await image
            .resize({ width: 1080, withoutEnlargement: false, fit: 'inside' })
            .jpeg({ quality: 92 })
            .toBuffer();
        }
      } catch (error) {
        console.warn('[instagram] image enhancement failed', error);
      }

      await ensureDir(ctx.tmpDir ?? TMP_DIR);
      const fileName = `${randomUUID()}.jpg`;
      const filePath = `${ctx.tmpDir ?? TMP_DIR}/${fileName}`;
      await import('fs/promises').then(({ writeFile }) =>
        writeFile(filePath, processed as NodeJS.ArrayBufferView)
      );
      ctx.onProgress?.(100, 'completed');
      return {
        fileName,
        filePath,
        mimeType: 'image/jpeg',
        metadata: meta
      };
    }

    if (options.type === 'video') {
      const format = meta.formats.find((item) => item.id === options.formatId && item.type === 'video');
      const videoUrl = format?.url;
      if (!videoUrl) {
        throw new Error('Видео недоступно без внешнего провайдера');
      }

      const response = await axios.get(videoUrl, {
        responseType: 'stream',
        headers: {
          ...IG_REQUEST_HEADERS,
          Referer: 'https://www.instagram.com/'
        },
        validateStatus: (status) => status < 400
      });

      const total = Number(response.headers['content-length'] ?? 0);
      if (total && total > ctx.sizeLimitBytes) {
        throw new Error('Файл превышает допустимый размер');
      }

      await ensureDir(ctx.tmpDir ?? TMP_DIR);
      const slug = new URL(options.url).pathname.split('/').filter(Boolean).pop() ?? randomUUID();
      const fileName = `${slug}.mp4`;
      const filePath = `${ctx.tmpDir ?? TMP_DIR}/${randomUUID()}-${fileName}`;

      let downloaded = 0;
      response.data.on('data', (chunk: Buffer) => {
        downloaded += chunk.length;
        if (total) {
          ctx.onProgress?.(Math.min(95, Math.round((downloaded / total) * 95)), 'download');
        }
        if (downloaded > ctx.sizeLimitBytes) {
          response.data.destroy(new Error('Файл превышает допустимый размер'));
        }
      });

      await pipeline(response.data, createWriteStream(filePath));
      ctx.onProgress?.(100, 'completed');

      return {
        fileName,
        filePath,
        mimeType: 'video/mp4',
        metadata: meta
      };
    }

    throw new Error('Direct Instagram downloads require external provider plugin');
  }
};

export default instagramProvider;
