'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, History, Loader2, RefreshCcw, Video, Music2, Image as ImageIcon } from 'lucide-react';
import type { MediaMetadata, ProviderId, MediaFormat } from '@/types';
import { useDownloadHistory } from '@/components/hooks/use-download-history';
import clsx from 'clsx';

interface ResolveResponse {
  provider: ProviderId;
  meta: MediaMetadata;
}

interface DownloadJobPayload {
  id: string;
  url: string;
  provider: ProviderId;
  status: 'queued' | 'running' | 'completed' | 'error';
  progress: number;
  stage: string;
  error?: string;
}

interface DownloadResponse {
  jobId: string;
  statusUrl: string;
  fileUrl: string;
}

const PROVIDER_LABELS: Record<ProviderId, string> = {
  youtube: 'YouTube',
  tiktok: 'TikTok',
  instagram: 'Instagram',
  twitter: 'Twitter/X',
  direct: 'Direct Link'
};

const typeIcon = (type: MediaFormat['type']) => {
  switch (type) {
    case 'audio':
      return <Music2 className="h-4 w-4 text-primary-500" />;
    case 'image':
      return <ImageIcon className="h-4 w-4 text-primary-500" />;
    default:
      return <Video className="h-4 w-4 text-primary-500" />;
  }
};

const formatDuration = (seconds?: number) => {
  if (!seconds) return '—';
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
};

const safeFetch = async <T,>(input: RequestInfo | URL, init?: RequestInit): Promise<T> => {
  const response = await fetch(input, {
    ...init,
    headers: {
      'content-type': 'application/json',
      ...(init?.headers ?? {})
    }
  });
  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({}));
    throw new Error(errorBody.error ?? 'Неизвестная ошибка');
  }
  return response.json() as Promise<T>;
};

const DownloadClient = () => {
  const [url, setUrl] = useState('');
  const [isResolving, setResolving] = useState(false);
  const [resolveError, setResolveError] = useState<string | null>(null);
  const [meta, setMeta] = useState<MediaMetadata | null>(null);
  const [provider, setProvider] = useState<ProviderId | null>(null);
  const [selectedFormatId, setSelectedFormatId] = useState<string>('');
  const [isDownloading, setDownloading] = useState(false);
  const [job, setJob] = useState<DownloadJobPayload | null>(null);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [statusUrl, setStatusUrl] = useState<string | null>(null);
  const [fileEndpoint, setFileEndpoint] = useState<string | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const eventSourceRef = useRef<EventSource | null>(null);

  const { history, addEntry, updateEntry, clear } = useDownloadHistory();

  const selectableFormats = useMemo(() => meta?.formats ?? [], [meta]);

  const selectedFormat = useMemo(
    () => selectableFormats.find((item) => item.id === selectedFormatId) ?? selectableFormats[0],
    [selectableFormats, selectedFormatId]
  );

  useEffect(() => {
    if (!selectableFormats.length) {
      setSelectedFormatId('');
      return;
    }
    const first = selectableFormats.find((format) => format.type === 'video') ?? selectableFormats[0];
    setSelectedFormatId(first.id);
  }, [selectableFormats]);

  useEffect(() => {
    return () => {
      eventSourceRef.current?.close();
    };
  }, []);

  useEffect(() => {
    if (!statusUrl) {
      return;
    }

    const es = new EventSource(statusUrl);
    eventSourceRef.current?.close();
    eventSourceRef.current = es;

    es.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data) as DownloadJobPayload;
        setJob(payload);
        if (payload.status === 'completed') {
          const readyUrl = `${fileEndpoint ?? `/api/file/${payload.id}`}?t=${Date.now()}`;
          setDownloadUrl(readyUrl);
          setDownloading(false);
          updateEntry(payload.id, {
            status: 'completed',
            updatedAt: Date.now(),
            fileUrl: readyUrl
          });
          es.close();
        } else if (payload.status === 'error') {
          setStatusError(payload.error ?? 'Ошибка при загрузке');
          setDownloading(false);
          updateEntry(payload.id, {
            status: 'error',
            error: payload.error
          });
          es.close();
        } else {
          updateEntry(payload.id, {
            status: payload.status,
            updatedAt: Date.now()
          });
        }
      } catch (error) {
        console.warn('[sse] parse error', error);
      }
    };

    es.onerror = (event) => {
      console.warn('[sse] stream error', event);
      setStatusError('Поток обновлений прерван.');
      setDownloading(false);
      es.close();
    };

    return () => {
      es.close();
    };
  }, [statusUrl, updateEntry, fileEndpoint]);

  const handleResolve = useCallback(async () => {
    if (!url) return;
    setResolving(true);
    setResolveError(null);
    setMeta(null);
    setProvider(null);
    setJob(null);
    setDownloadUrl(null);
    setFileEndpoint(null);

    try {
      const data = await safeFetch<ResolveResponse>('/api/resolve', {
        method: 'POST',
        body: JSON.stringify({ url })
      });
      setMeta(data.meta);
      setProvider(data.provider);
    } catch (error) {
      setResolveError(error instanceof Error ? error.message : 'Не удалось определить источник');
    } finally {
      setResolving(false);
    }
  }, [url]);

  const handleDownload = useCallback(async () => {
    if (!meta || !provider || !selectedFormat) {
      return;
    }
    setDownloading(true);
    setStatusError(null);
    setJob(null);
    setDownloadUrl(null);

    try {
      const body = {
        url,
        provider,
        formatId: selectedFormat.id,
        quality: selectedFormat.quality,
        type: selectedFormat.type
      };
      const response = await safeFetch<DownloadResponse>('/api/download', {
        method: 'POST',
        body: JSON.stringify(body)
      });
      setStatusUrl(response.statusUrl);
      setFileEndpoint(response.fileUrl);
      setJob({
        id: response.jobId,
        url,
        provider,
        status: 'queued',
        progress: 0,
        stage: 'queued'
      });
      addEntry({
        id: response.jobId,
        url,
        provider,
        title: meta.title,
        status: 'queued',
        createdAt: Date.now(),
        updatedAt: Date.now(),
        fileUrl: response.fileUrl
      });
    } catch (error) {
      setStatusError(error instanceof Error ? error.message : 'Не удалось начать загрузку');
      setDownloading(false);
    }
  }, [addEntry, meta, provider, selectedFormat, url]);

  const reset = useCallback(() => {
    setUrl('');
    setMeta(null);
    setProvider(null);
    setSelectedFormatId('');
    setDownloadUrl(null);
    setJob(null);
    setStatusUrl(null);
    setFileEndpoint(null);
    setStatusError(null);
  }, []);

  return (
    <div className="space-y-8">
      <section className="space-y-4">
        <div className="flex flex-col gap-3 md:flex-row">
          <input
            className="flex-1 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm shadow-sm transition focus:border-primary-400 focus:outline-none focus:ring focus:ring-primary-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            placeholder="Вставьте ссылку на YouTube, TikTok, Instagram, Twitter/X или прямой файл"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
          />
          <button
            onClick={handleResolve}
            disabled={isResolving || !url}
            className="inline-flex items-center justify-center rounded-lg bg-primary-600 px-4 py-2 text-sm font-semibold text-white shadow transition hover:bg-primary-500 disabled:cursor-not-allowed"
          >
            {isResolving ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCcw className="h-4 w-4" />}<span className="ml-2">Определить</span>
          </button>
        </div>
        {resolveError && <p className="text-sm text-red-500">{resolveError}</p>}
      </section>

      {meta && provider && (
        <section className="grid gap-6 rounded-xl border border-slate-200 bg-white/80 p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900/80">
          <div className="flex flex-col gap-4 md:flex-row">
            {meta.thumbnail ? (
              <img
                src={meta.thumbnail}
                alt={meta.title}
                className="h-32 w-32 rounded-lg border border-slate-200 object-cover shadow-sm dark:border-slate-700"
              />
            ) : (
              <div className="flex h-32 w-32 items-center justify-center rounded-lg border border-dashed border-slate-300 text-slate-400 dark:border-slate-700">
                <Video className="h-8 w-8" />
              </div>
            )}
            <div className="flex-1 space-y-2">
              <div className="flex items-center justify-between">
                <h2 className="text-xl font-semibold text-slate-800 dark:text-slate-100">{meta.title}</h2>
                <span className="rounded-full bg-primary-100 px-3 py-1 text-xs font-medium text-primary-600 dark:bg-primary-500/20 dark:text-primary-300">
                  {PROVIDER_LABELS[provider]}
                </span>
              </div>
              <p className="text-sm text-slate-500 dark:text-slate-400">Автор: {meta.author ?? 'Неизвестно'}</p>
              <p className="text-sm text-slate-500 dark:text-slate-400">Длительность: {formatDuration(meta.duration)}</p>
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Формат загрузки
            </label>
            <div className="grid gap-2 md:grid-cols-2">
              {selectableFormats.map((format) => (
                <button
                  key={format.id}
                  onClick={() => setSelectedFormatId(format.id)}
                  className={clsx(
                    'flex items-center justify-between rounded-lg border px-3 py-2 text-left text-sm transition',
                    selectedFormat?.id === format.id
                      ? 'border-primary-500 bg-primary-500/10 text-primary-700 dark:border-primary-400 dark:bg-primary-400/10 dark:text-primary-200'
                      : 'border-slate-200 bg-white hover:border-primary-200 dark:border-slate-700 dark:bg-slate-800'
                  )}
                >
                  <div className="flex items-center gap-3">
                    {typeIcon(format.type)}
                    <div>
                      <p className="font-medium">
                        {format.label}
                        {format.quality ? ` · ${format.quality}` : ''}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">{format.mimeType}</p>
                    </div>
                  </div>
                  {format.sizeEstimate ? (
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      {(format.sizeEstimate / (1024 * 1024)).toFixed(1)} МБ
                    </span>
                  ) : null}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div className="text-sm text-slate-500 dark:text-slate-400">
              Лимит размера: до 500 МБ, ссылки действительны 30 минут.
            </div>
            <div className="flex gap-2">
              <button
                onClick={reset}
                className="inline-flex items-center justify-center rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600 shadow-sm transition hover:border-primary-200 hover:text-primary-600 dark:border-slate-700 dark:text-slate-300"
              >
                Сбросить
              </button>
              <button
                onClick={handleDownload}
                disabled={isDownloading || !selectedFormat}
                className="inline-flex items-center justify-center rounded-lg bg-primary-600 px-4 py-2 text-sm font-semibold text-white shadow transition hover:bg-primary-500 disabled:cursor-not-allowed"
              >
                {isDownloading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}<span className="ml-2">Начать</span>
              </button>
            </div>
          </div>

          {job && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-sm">
                <span className="font-medium text-slate-700 dark:text-slate-200">Статус: {job.stage}</span>
                <span className="text-slate-500 dark:text-slate-400">{job.progress}%</span>
              </div>
              <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-700">
                <div
                  className="h-2 rounded-full bg-gradient-to-r from-primary-500 to-accent-500 transition-all"
                  style={{ width: `${job.progress}%` }}
                />
              </div>
            </div>
          )}

          {statusError && <p className="text-sm text-red-500">{statusError}</p>}

          {downloadUrl && (
            <div className="flex flex-col gap-2 rounded-lg border border-primary-200 bg-primary-50 p-4 text-sm text-primary-700 shadow-sm dark:border-primary-400/40 dark:bg-primary-500/10 dark:text-primary-200">
              <span className="font-medium">Готово!</span>
              <a
                href={downloadUrl}
                className="inline-flex w-fit items-center gap-2 rounded-md bg-primary-600 px-3 py-2 text-xs font-semibold text-white shadow hover:bg-primary-500"
              >
                <Download className="h-4 w-4" /> Скачать файл
              </a>
            </div>
          )}
        </section>
      )}

      <section className="space-y-3 rounded-xl border border-dashed border-slate-300 bg-white/60 p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900/60">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-600 dark:text-slate-200">
            <History className="h-4 w-4" />
            Последние загрузки
          </div>
          <button
            onClick={clear}
            className="text-xs text-slate-500 transition hover:text-red-500"
          >
            Очистить
          </button>
        </div>
        {history.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">История пока пуста.</p>
        ) : (
          <ul className="space-y-2 text-sm">
            {history.map((entry) => (
              <li
                key={entry.id}
                className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 shadow-sm dark:border-slate-700 dark:bg-slate-800"
              >
                <div>
                  <p className="font-medium text-slate-700 dark:text-slate-100">{entry.title}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{entry.url}</p>
                </div>
                <div className="flex items-center gap-3">
                  <span
                    className={clsx('rounded-full px-2 py-1 text-xs font-semibold capitalize', {
                      'bg-green-100 text-green-700 dark:bg-green-500/10 dark:text-green-300':
                        entry.status === 'completed',
                      'bg-amber-100 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300':
                        entry.status === 'running' || entry.status === 'queued',
                      'bg-red-100 text-red-700 dark:bg-red-500/10 dark:text-red-300':
                        entry.status === 'error'
                    })}
                  >
                    {entry.status}
                  </span>
                  {entry.status === 'completed' && entry.fileUrl ? (
                    <a
                      className="rounded-md border border-primary-200 px-2 py-1 text-xs text-primary-600 hover:bg-primary-500/10 dark:border-primary-500/40 dark:text-primary-300"
                      href={entry.fileUrl}
                    >
                      Скачать
                    </a>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
};

export default DownloadClient;
