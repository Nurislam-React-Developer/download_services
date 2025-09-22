import directProvider from './direct';
import instagramProvider from './instagram';
import tiktokProvider from './tiktok';
import twitterProvider from './twitter';
import youtubeProvider from './youtube';
import type { Provider } from './types';

export const providers: Provider[] = [youtubeProvider, tiktokProvider, instagramProvider, twitterProvider, directProvider];

export const matchProvider = (url: string): Provider | null => {
  const normalized = url.trim();
  return providers.find((provider) => provider.match(normalized)) ?? null;
};

export const getProvider = (id: string): Provider | null =>
  providers.find((provider) => provider.id === id) ?? null;
