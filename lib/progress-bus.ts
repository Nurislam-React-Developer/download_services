import { EventEmitter } from 'events';

const emitter = new EventEmitter();

export const JOB_UPDATE_EVENT = 'job:update';

export const subscribeJob = (jobId: string, listener: () => void) => {
  const handler = (updatedJobId: string) => {
    if (updatedJobId === jobId) {
      listener();
    }
  };
  emitter.on(JOB_UPDATE_EVENT, handler);
  return () => {
    emitter.removeListener(JOB_UPDATE_EVENT, handler);
  };
};

export const notifyJobUpdate = (jobId: string) => {
  emitter.emit(JOB_UPDATE_EVENT, jobId);
};
