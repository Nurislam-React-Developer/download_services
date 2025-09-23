import axios, { type AxiosResponseHeaders, type RawAxiosResponseHeaders } from 'axios';
import { createWriteStream } from 'fs';
import { mkdir } from 'fs/promises';
import { basename } from 'path';
import { pipeline } from 'stream/promises';
import { randomUUID } from 'crypto';
import type { DownloadContext, DownloadResult, Provider } from './types';
import type { MediaMetadata } from '@/types';

const DIRECT_PATTERN = /(https?:\/\/[^\s]+\.(mp4|m4a|mp3|webm|ogg|jpg|jpeg|png|gif))/i;

const enhancePinterestUrl = async (rawUrl: string): Promise<string> => {
  try {
    const parsed = new URL(rawUrl);
    if (!parsed.hostname.endsWith('pinimg.com')) {
      return rawUrl;
    }

    const segments = parsed.pathname.split('/').filter(Boolean);
    if (segments.length < 2) {
      return rawUrl;
    }

    if (segments[0] === 'originals') {
      return rawUrl;
    }

    if (/^\d+x$/i.test(segments[0])) {
      const candidate = new URL(rawUrl);
      candidate.pathname = candidate.pathname.replace(`/${segments[0]}/`, '/originals/');
      try {
        await axios.head(candidate.href, { timeout: 5000, validateStatus: (status) => status < 400 });
        return candidate.href;
      } catch (error) {
        console.warn('[direct] pinterest originals not reachable, fallback to provided URL', error);
      }
    }

    return rawUrl;
  } catch (error) {
    console.warn('[direct] pinterest enhance failed', error);
    return rawUrl;
  }
};

const ensureDir = async (dir: string) => {
  await mkdir(dir, { recursive: true });
};

const resolveFilename = (url: string, mimeType?: string) => {
  const raw = basename(new URL(url).pathname) || `media-${Date.now()}`;
  if (raw.includes('.')) {
    return raw;
  }
  if (!mimeType) {
    return `${raw}.bin`;
  }
  const ext = mimeType.split('/')[1];
  return `${raw}.${ext}`;
};

type KnownHeaders = AxiosResponseHeaders | RawAxiosResponseHeaders | Record<string, unknown>;

const getHeader = (headers: KnownHeaders, key: string): string | undefined => {
  const value = (headers as Record<string, unknown>)[key];
  if (Array.isArray(value)) {
    return value[0]?.toString();
  }
  if (value == null) {
    return undefined;
  }
  return value.toString();
};

const getInfoFromHeaders = (url: string, headers: KnownHeaders) => {
  const mimeType = getHeader(headers, 'content-type') ?? 'application/octet-stream';
  const sizeHeader = getHeader(headers, 'content-length');
  const size = sizeHeader ? Number(sizeHeader) : 0;
  const title = decodeURIComponent(basename(new URL(url).pathname)) || 'Direct media';
  const format = {
    id: 'direct-original',
    label: 'Original',
    mimeType,
    type: mimeType.startsWith('audio') ? 'audio' : mimeType.startsWith('image') ? 'image' : 'video',
    sizeEstimate: size || undefined,
    url
  } as const;

  const meta: MediaMetadata = {
    provider: 'direct',
    title,
    author: new URL(url).hostname,
    duration: undefined,
    thumbnail: mimeType.startsWith('image') ? url : undefined,
    formats: [format]
  };

  return { meta, mimeType, size, formatType: format.type };
};

const directProvider: Provider = {
  id: 'direct',
  label: 'Direct link',
  match: (url: string) => DIRECT_PATTERN.test(url),
  async getInfo(url: string) {
    const enhancedUrl = await enhancePinterestUrl(url);
    const response = await axios.head(enhancedUrl, { validateStatus: (status) => status < 400 });
    const info = getInfoFromHeaders(enhancedUrl, response.headers);
    if (enhancedUrl !== url) {
      info.meta.formats[0] = {
        ...info.meta.formats[0],
        label: `${info.meta.formats[0].label} · HD`,
        url: enhancedUrl
      };
      info.meta.title = decodeURIComponent(enhancedUrl.split('/').pop() ?? info.meta.title);
    }
    return info.meta;
  },
  async download(options, ctx) {
    const targetUrl = await enhancePinterestUrl(options.url);
    const response = await axios.get(targetUrl, {
      responseType: 'stream',
      validateStatus: (status) => status < 400
    });

    const { meta, mimeType, size, formatType } = getInfoFromHeaders(targetUrl, response.headers);
    if (targetUrl !== options.url) {
      meta.title = decodeURIComponent(targetUrl.split('/').pop() ?? meta.title);
      meta.formats = meta.formats.map((format) =>
        format.id === 'direct-original'
          ? {
              ...format,
              label: `${format.label} · HD`,
              url: targetUrl
            }
          : format
      );
    }

    if (size && size > ctx.sizeLimitBytes) {
      throw new Error('File exceeds configured size limit');
    }

    await ensureDir(ctx.tmpDir);
    const fileName = resolveFilename(targetUrl, mimeType);
    const filePath = `${ctx.tmpDir}/${randomUUID()}-${fileName}`;

    const writer = createWriteStream(filePath);
    let downloaded = 0;
    response.data.on('data', (chunk: Buffer) => {
      downloaded += chunk.length;
      if (ctx.onProgress && size) {
        ctx.onProgress(Math.min(95, Math.round((downloaded / size) * 95)), 'download');
      }
      if (downloaded > ctx.sizeLimitBytes) {
        response.data.destroy(new Error('File exceeds configured size limit'));
      }
    });

    await pipeline(response.data, writer);

    let finalMime = mimeType;

    if (formatType === 'image') {
      try {
        const sharp = (await import('sharp')).default;
        const metadata = await sharp(filePath).metadata();
        const width = metadata.width ?? 0;
        const targetWidth = width > 0 ? Math.min(2048, Math.max(1024, Math.round(width * 1.8))) : 0;

        if (targetWidth && targetWidth > width) {
          const image = sharp(filePath).resize({ width: targetWidth, fit: 'inside', withoutEnlargement: false }).sharpen();
          let enhanced: Buffer;
          if (mimeType.includes('png')) {
            enhanced = await image.png({ compressionLevel: 8 }).toBuffer();
          } else if (mimeType.includes('webp')) {
            enhanced = await image.webp({ quality: 90 }).toBuffer();
          } else {
            enhanced = await image.jpeg({ quality: 92 }).toBuffer();
            finalMime = 'image/jpeg';
          }

          if (enhanced.length > ctx.sizeLimitBytes) {
            throw new Error('Enhanced file exceeds configured size limit');
          }

          await import('fs/promises').then(({ writeFile }) =>
            writeFile(filePath, enhanced as NodeJS.ArrayBufferView)
          );
          meta.formats[0] = {
            ...meta.formats[0],
            label: `${meta.formats[0].label} · enhanced`,
            sizeEstimate: enhanced.length
          };
        }
      } catch (error) {
        console.warn('[direct] image enhancement skipped', error);
      }
    }

    ctx.onProgress?.(100, 'completed');

    return {
      fileName,
      filePath,
      mimeType: finalMime,
      metadata: meta
    } satisfies DownloadResult;
  }
};

export default directProvider;
