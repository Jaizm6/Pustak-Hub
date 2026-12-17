interface WorkerRequest {
  id: number;
  op: 'parse' | 'stringify';
  payload: unknown;
  space?: number;
}

interface WorkerResponse {
  id: number;
  ok: boolean;
  result?: unknown;
  error?: string;
}

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const { id, op, payload, space } = event.data;
  let response: WorkerResponse;
  try {
    if (op === 'parse') {
      response = {
        id,
        ok: true,
        result: JSON.parse(String(payload ?? '')),
      };
    } else if (op === 'stringify') {
      response = {
        id,
        ok: true,
        result: JSON.stringify(payload, null, space),
      };
    } else {
      response = {
        id,
        ok: false,
        error: `Unsupported JSON worker operation: ${String(op)}`,
      };
    }
  } catch (err) {
    response = {
      id,
      ok: false,
      error: err instanceof Error ? err.message : 'JSON worker error',
    };
  }
  self.postMessage(response);
};
