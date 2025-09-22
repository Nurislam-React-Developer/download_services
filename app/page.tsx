import DownloadClient from '@/components/download-client';

export default function HomePage() {
  return (
    <section className="space-y-8 rounded-2xl border border-slate-200 bg-white/75 p-6 shadow-sm backdrop-blur dark:border-slate-700 dark:bg-slate-900/70">
      <DownloadClient />
    </section>
  );
}
