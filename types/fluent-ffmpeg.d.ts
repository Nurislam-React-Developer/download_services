declare module 'fluent-ffmpeg' {
  import type { Readable } from 'stream';

  interface FfmpegProgress {
    percent?: number;
  }

  type Input = string | Readable;

  interface FfmpegCommand {
    addInput(source: Input): FfmpegCommand;
    audioCodec(codec: string): FfmpegCommand;
    videoCodec(codec: string): FfmpegCommand;
    format(container: string): FfmpegCommand;
    on(event: 'progress', handler: (progress: FfmpegProgress) => void): FfmpegCommand;
    on(event: 'end', handler: () => void): FfmpegCommand;
    on(event: 'error', handler: (error: Error) => void): FfmpegCommand;
    save(path: string): void;
  }

  interface FfmpegStatic {
    (input?: Input): FfmpegCommand;
    setFfmpegPath(path: string): void;
  }

  const ffmpeg: FfmpegStatic;
  export default ffmpeg;
}
