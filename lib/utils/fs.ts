import { mkdir } from 'fs/promises';

export const ensureDir = async (dir: string) => mkdir(dir, { recursive: true });
