'use client';

import { useCallback, useEffect, useState } from 'react';
import { del, get, set } from 'idb-keyval';

export interface DownloadHistoryEntry {
  id: string;
  url: string;
  provider: string;
  title: string;
  status: 'queued' | 'running' | 'completed' | 'error';
  fileUrl?: string;
  createdAt: number;
  updatedAt: number;
  error?: string;
}

const HISTORY_KEY = 'media-saver-history';
const HISTORY_LIMIT = 10;

export const useDownloadHistory = () => {
  const [history, setHistory] = useState<DownloadHistoryEntry[]>([]);

  useEffect(() => {
    let mounted = true;
    get<DownloadHistoryEntry[]>(HISTORY_KEY)
      .then((result) => {
        if (mounted && Array.isArray(result)) {
          setHistory(result);
        }
      })
      .catch((error) => console.warn('[history] load failed', error));
    return () => {
      mounted = false;
    };
  }, []);

  const persist = useCallback((entries: DownloadHistoryEntry[]) => {
    void set(HISTORY_KEY, entries.slice(0, HISTORY_LIMIT));
  }, []);

  const addEntry = useCallback(
    (entry: DownloadHistoryEntry) => {
      setHistory((prev) => {
        const next = [entry, ...prev.filter((item) => item.id !== entry.id)].slice(0, HISTORY_LIMIT);
        persist(next);
        return next;
      });
    },
    [persist]
  );

  const updateEntry = useCallback(
    (jobId: string, patch: Partial<DownloadHistoryEntry>) => {
      setHistory((prev) => {
        const next = prev.map((item) =>
          item.id === jobId
            ? {
                ...item,
                ...patch,
                updatedAt: Date.now()
              }
            : item
        );
        persist(next);
        return next;
      });
    },
    [persist]
  );

  const clear = useCallback(() => {
    setHistory([]);
    void del(HISTORY_KEY);
  }, []);

  return { history, addEntry, updateEntry, clear };
};
