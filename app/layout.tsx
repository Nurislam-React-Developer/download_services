import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'MediaSaver',
  description: 'Download videos, audio, and thumbnails from popular platforms with ease.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100">
      <body className="min-h-screen bg-gradient-to-b from-accent-100 via-white to-accent-100/70 dark:from-slate-900 dark:via-slate-950 dark:to-slate-900">
        <div className="mx-auto flex min-h-screen max-w-4xl flex-col px-4 pb-12 pt-10">
          <header className="mb-8">
            <h1 className="text-center text-4xl font-semibold text-primary-600 dark:text-primary-400">
              MediaSaver от Nurs Пока что сервис не работает!
            </h1>
            <p className="mt-2 text-center text-sm text-slate-600 dark:text-slate-300">
              Unified downloader for YouTube, TikTok, Instagram, Twitter/X, and direct media links.
            </p>
          </header>
          <main className="flex-1">{children}</main>
          <footer className="mt-8 text-center text-xs text-slate-500 dark:text-slate-400">
            Built with Next.js App Router &mdash; Downloads expire after 30 minutes.
          </footer>
        </div>
      </body>
    </html>
  );
}
