const OFFLOAD_CHAR_THRESHOLD = 50_000;
const OFFLOAD_ITEM_THRESHOLD = 100;

interface PendingTask {
  resolve: (value: any) => void;
  reject: (reason?: any) => void;
}

let workerInstance: Worker | null = null;
let workerFailed = false;
let nextRequestId = 1;
const pendingTasks = new Map<number, PendingTask>();

function shouldOffloadPayload(value: unknown): boolean {
  if (typeof value === 'string') {
    return value.length >= OFFLOAD_CHAR_THRESHOLD;
  }
  if (Array.isArray(value)) {
    return value.length >= OFFLOAD_ITEM_THRESHOLD;
  }
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (Array.isArray(obj.books) && obj.books.length >= OFFLOAD_ITEM_THRESHOLD) {
      return true;
    }
    if (Array.isArray(obj.vocabWords) && obj.vocabWords.length >= OFFLOAD_ITEM_THRESHOLD * 2) {
      return true;
    }
    const keys = Object.keys(obj);
    if (keys.length >= OFFLOAD_ITEM_THRESHOLD) {
      return true;
    }
  }
  return false;
}

function getJsonWorker(): Worker | null {
  if (workerFailed || typeof Worker === 'undefined') {
    return null;
  }
  if (workerInstance) {
    return workerInstance;
  }
  try {
    const worker = new Worker(
      new URL('../workers/jsonCodec.worker.ts', import.meta.url),
      { type: 'module' }
    );
    worker.onmessage = (event: MessageEvent<{ id: number; ok: boolean; result?: unknown; error?: string }>) => {
      const { id, ok, result, error } = event.data || {};
      const task = pendingTasks.get(id);
      if (!task) return;
      pendingTasks.delete(id);
      if (ok) {
        task.resolve(result);
      } else {
        task.reject(new Error(error || 'JSON worker failure'));
      }
    };
    worker.onerror = (err) => {
      workerFailed = true;
      workerInstance = null;
      const failure = err instanceof Error ? err : new Error('JSON worker failed');
      for (const task of pendingTasks.values()) {
        task.reject(failure);
      }
      pendingTasks.clear();
    };
    workerInstance = worker;
    return worker;
  } catch {
    workerFailed = true;
    return null;
  }
}

export async function stringifyJsonOffThread(value: unknown, space?: number): Promise<string> {
  if (!shouldOffloadPayload(value)) {
    return JSON.stringify(value, null, space);
  }
  const worker = getJsonWorker();
  if (!worker) {
    return JSON.stringify(value, null, space);
  }
  const id = nextRequestId++;
  return new Promise<string>((resolve, reject) => {
    pendingTasks.set(id, { resolve, reject });
    try {
      worker.postMessage({ id, op: 'stringify', payload: value, space });
    } catch {
      pendingTasks.delete(id);
      try {
        resolve(JSON.stringify(value, null, space));
      } catch (err) {
        reject(err);
      }
    }
  }).catch(() => JSON.stringify(value, null, space));
}

export async function parseJsonOffThread<T = unknown>(text: string): Promise<T> {
  if (typeof text !== 'string') {
    throw new SyntaxError('Expected JSON string');
  }
  if (!shouldOffloadPayload(text)) {
    return JSON.parse(text) as T;
  }
  const worker = getJsonWorker();
  if (!worker) {
    return JSON.parse(text) as T;
  }
  const id = nextRequestId++;
  return new Promise<T>((resolve, reject) => {
    pendingTasks.set(id, { resolve, reject });
    try {
      worker.postMessage({ id, op: 'parse', payload: text });
    } catch {
      pendingTasks.delete(id);
      try {
        resolve(JSON.parse(text) as T);
      } catch (err) {
        reject(err);
      }
    }
  });
}
