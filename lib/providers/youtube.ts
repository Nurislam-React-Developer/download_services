import { spawnSync } from 'child_process';
import { randomUUID } from 'crypto';
import { mkdir, stat } from 'fs/promises';
import ffmpeg from 'fluent-ffmpeg';
import ytdl, { type videoInfo } from 'ytdl-core';
import type { Readable } from 'stream';
import type { Provider } from './types';
import type { MediaFormat, MediaMetadata } from '@/types';

let ffmpegConfigured = false;

const resolveInstallerPath = () => {
  try {
    const installer = require('@ffmpeg-installer/ffmpeg') as { path?: string };
    return installer?.path ?? null;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn('[youtube] ffmpeg installer package not available', message);
    return null;
  }
};

const ensureFfmpegPath = () => {
  if (ffmpegConfigured) return;

  const installerPath = resolveInstallerPath();
  if (installerPath) {
    ffmpeg.setFfmpegPath(installerPath);
    ffmpegConfigured = true;
    return;
  }

  const probe = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' });
  if (probe.status === 0) {
    ffmpegConfigured = true;
    return;
  }

  throw new Error(
    'FFmpeg executable not found. Install ffmpeg or add @ffmpeg-installer/ffmpeg to the project.'
  );
};

const ensureDir = async (dir: string) => {
  await mkdir(dir, { recursive: true });
};

const normalizeYoutubeUrl = (input: string) => {
  try {
    const id = ytdl.getVideoID(input);
    return `https://www.youtube.com/watch?v=${id}`;
  } catch (error) {
    return input.trim();
  }
};

const sanitizeName = (input: string) =>
  input
    .replace(/[^a-z0-9\-_]+/gi, '_')
    .replace(/_{2,}/g, '_')
    .slice(0, 80);

const formatFromInfo = (info: videoInfo) => {
  const baseMeta = info.videoDetails;
  const formats: MediaFormat[] = [];

  info.formats
    .filter((format) => format.hasVideo && format.container === 'mp4' && format.qualityLabel)
    .forEach((format) => {
      formats.push({
        id: String(format.itag),
        label: `${format.qualityLabel} MP4`,
        quality: format.qualityLabel ?? undefined,
        mimeType: format.mimeType ?? 'video/mp4',
        type: 'video',
        bitrate: format.bitrate ?? undefined,
        sizeEstimate: format.contentLength ? Number(format.contentLength) : undefined,
      });
    });

  const audioFormats = ytdl.filterFormats(info.formats, 'audioonly');
  audioFormats.forEach((format) => {
    formats.push({
      id: String(format.itag),
      label: `${format.audioBitrate ?? 'HQ'} kbps audio`,
      mimeType: format.mimeType ?? 'audio/mp3',
      type: 'audio',
      bitrate: format.audioBitrate ?? undefined,
      sizeEstimate: format.contentLength ? Number(format.contentLength) : undefined,
    });
  });

  formats.push({
    id: 'thumbnail',
    label: 'Thumbnail (JPG)',
    mimeType: 'image/jpeg',
    type: 'image',
    url: baseMeta.thumbnails?.[baseMeta.thumbnails.length - 1]?.url,
  });

  const meta: MediaMetadata = {
    provider: 'youtube',
    title: baseMeta.title,
    author: baseMeta.author?.name,
    duration: Number(baseMeta.lengthSeconds),
    thumbnail: baseMeta.thumbnails?.[baseMeta.thumbnails.length - 1]?.url,
    formats: formats.filter((item) => item.type !== 'image' || Boolean(item.url)),
  };

  return meta;
};

const getAudioStream = (url: string, itag?: string) =>
  ytdl(url, { quality: itag ?? 'highestaudio' });

const youtubeProvider: Provider = {
  id: 'youtube',
  label: 'YouTube',
  match: (url: string) => {
    const normalized = normalizeYoutubeUrl(url);
    return ytdl.validateURL(normalized);
  },
  async getInfo(url: string) {
    const normalized = normalizeYoutubeUrl(url);
    const info = await ytdl.getInfo(normalized);
    return formatFromInfo(info);
  },
  async download(options, ctx) {
    ensureFfmpegPath();
    const normalizedUrl = normalizeYoutubeUrl(options.url);
    const info = await ytdl.getInfo(normalizedUrl);
    const meta = formatFromInfo(info);
    const format = info.formats.find((item) => String(item.itag) === options.formatId);

    if (!format && options.type !== 'image') {
      throw new Error('Selected format not available');
    }

    await ensureDir(ctx.tmpDir);
    const baseName = sanitizeName(info.videoDetails.title || 'youtube-video');

    if (options.type === 'image') {
      const thumbUrl = info.videoDetails.thumbnails?.[info.videoDetails.thumbnails.length - 1]?.url;
      if (!thumbUrl) {
        throw new Error('Thumbnail not available');
      }
      const { default: axios } = await import('axios');
      const response = await axios.get<ArrayBuffer>(thumbUrl, {
        responseType: 'arraybuffer',
      });
      const fileName = `${baseName}.jpg`;
      const filePath = `${ctx.tmpDir}/${randomUUID()}-${fileName}`;
      await import('fs/promises').then(({ writeFile }) =>
        writeFile(filePath, Buffer.from(response.data) as NodeJS.ArrayBufferView)
      );
      ctx.onProgress?.(100, 'completed');
      return {
        fileName,
        filePath,
        mimeType: 'image/jpeg',
        metadata: meta,
      };
    }

    const targetMime = format?.mimeType ?? (options.type === 'audio' ? 'audio/mpeg' : 'video/mp4');
    const targetExtension = targetMime.includes('mp4')
      ? 'mp4'
      : targetMime.includes('m4a')
        ? 'm4a'
        : 'mp3';
    const fileName = `${baseName}-${options.formatId}.${targetExtension}`;
    const filePath = `${ctx.tmpDir}/${randomUUID()}-${fileName}`;

    const videoStream =
      options.type === 'audio' ? null : ytdl(normalizedUrl, { quality: options.formatId });
    const audioStream =
      options.type === 'audio'
        ? getAudioStream(normalizedUrl, options.formatId)
        : getAudioStream(normalizedUrl);

    ctx.onProgress?.(5, 'initializing');

    await new Promise<void>((resolve, reject) => {
      const command = ffmpeg();

      if (videoStream) {
        command.addInput(videoStream as unknown as Readable);
      }

      if (audioStream) {
        command.addInput(audioStream as unknown as Readable);
      }

      if (options.type === 'audio') {
        command.audioCodec('libmp3lame');
        command.format(targetExtension === 'mp3' ? 'mp3' : 'm4a');
      } else {
        if (format?.hasVideo && format?.hasAudio) {
          command.videoCodec('copy');
          command.audioCodec('copy');
        } else {
          command.videoCodec('libx264');
          command.audioCodec('aac');
        }
        command.format('mp4');
      }

      command
        .on('progress', (progress) => {
          const percent = Math.min(95, Math.round(progress.percent ?? 0));
          ctx.onProgress?.(percent, 'transcode');
        })
        .on('end', () => {
          resolve();
        })
        .on('error', (error) => reject(error))
        .save(filePath);
    });

    const details = await stat(filePath);
    if (details.size > ctx.sizeLimitBytes) {
      await import('fs/promises').then(({ unlink }) => unlink(filePath).catch(() => undefined));
      throw new Error('Готовый файл превышает заданный лимит размера');
    }

    ctx.onProgress?.(100, 'completed');

    return {
      fileName,
      filePath,
      mimeType: options.type === 'audio' ? 'audio/mpeg' : 'video/mp4',
      metadata: meta,
    };
  },
};

export default youtubeProvider;
