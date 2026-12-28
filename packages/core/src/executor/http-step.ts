import { redactSecrets } from "../crypto/secrets.js";
import type { StepLogEntry } from "../db/schema.js";
import { fetchWithSsrfGuard } from "./ssrf.js";

export class StepHttpError extends Error {
  statusCode: number | null;
  rawResponse: unknown;
  isFatalClientError: boolean;

  constructor(
    message: string,
    options: { statusCode?: number | null; rawResponse?: unknown; isFatalClientError?: boolean } = {}
  ) {
    super(message);
    this.name = "StepHttpError";
    this.statusCode = options.statusCode ?? null;
    this.rawResponse = options.rawResponse ?? null;
    this.isFatalClientError = Boolean(options.isFatalClientError);
  }
}

export interface ExecuteHttpStepInput {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
  timeoutSeconds: number;
  retryOnStatuses?: number[];
  maxResponseBytes?: number;
  usedSecrets?: Iterable<string>;
  cancelSignal?: AbortSignal;
  onLog?: (entry: StepLogEntry) => void;
}

export interface ExecuteHttpStepResult {
  httpStatus: number;
  durationMs: number;
  outputData: unknown;
  logs: StepLogEntry[];
}

function nowTime(): string {
  return new Date().toISOString().slice(11, 19);
}

async function readBodyWithLimit(res: Response, maxBytes: number): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new StepHttpError(`Response exceeded MAX_RESPONSE_BYTES (${maxBytes} bytes).`, {
        statusCode: res.status,
        isFatalClientError: false,
      });
    }
    chunks.push(value);
  }

  return Buffer.concat(chunks).toString("utf8");
}

export async function executeHttpStep(input: ExecuteHttpStepInput): Promise<ExecuteHttpStepResult> {
  const start = Date.now();
  const logs: StepLogEntry[] = [];
  const secretList = input.usedSecrets ? Array.from(input.usedSecrets) : [];
  const maxBytes = input.maxResponseBytes ?? Number(process.env.MAX_RESPONSE_BYTES || 5 * 1024 * 1024);

  const addLog = (level: StepLogEntry["level"], rawMsg: string) => {
    const entry: StepLogEntry = {
      timestamp: nowTime(),
      level,
      message: redactSecrets(rawMsg, secretList),
    };
    logs.push(entry);
    input.onLog?.(entry);
  };

  const timeoutMs = Math.max(1, input.timeoutSeconds || 60) * 1000;
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const signal = input.cancelSignal
    ? AbortSignal.any([timeoutSignal, input.cancelSignal])
    : timeoutSignal;

  addLog("INFO", `Sending ${input.method} ${input.url} (timeout ${input.timeoutSeconds}s)`);

  const fetchInit: RequestInit = {
    method: input.method,
    headers: input.headers,
    signal,
  };

  if (input.method !== "GET" && input.method !== "HEAD" && input.body !== undefined) {
    fetchInit.body = JSON.stringify(input.body);
  }

  let res: Response;
  try {
    res = await fetchWithSsrfGuard(input.url, fetchInit, { maxRedirects: 3 });
  } catch (err: unknown) {
    const e = err as { name?: string; message?: string };
    const msg =
      e?.name === "TimeoutError"
        ? `Request timed out after ${input.timeoutSeconds}s`
        : e?.name === "AbortError"
          ? "Request aborted (cancelled)"
          : `Network error: ${e?.message || String(err)}`;
    addLog("ERROR", msg);
    throw new StepHttpError(msg, {
      statusCode: null,
      isFatalClientError: e?.name === "AbortError",
    });
  }

  const durationMs = Date.now() - start;
  const rawText = await readBodyWithLimit(res, maxBytes);
  let parsedBody: unknown = null;
  if (rawText.trim().length > 0) {
    try {
      parsedBody = JSON.parse(rawText);
    } catch {
      parsedBody = { text: rawText };
    }
  }

  addLog("INFO", `Received HTTP ${res.status} ${res.statusText} in ${durationMs}ms`);

  if (!res.ok) {
    const retryStatuses = input.retryOnStatuses?.length
      ? input.retryOnStatuses
      : [408, 429, 500, 502, 503, 504];
    const isFatalClientError = !retryStatuses.includes(res.status);
    const summary =
      typeof parsedBody === "object" && parsedBody !== null
        ? JSON.stringify(parsedBody).slice(0, 300)
        : String(rawText).slice(0, 300);
    addLog(isFatalClientError ? "FATAL" : "ERROR", `HTTP ${res.status} ${res.statusText}: ${summary}`);
    throw new StepHttpError(`HTTP ${res.status} ${res.statusText}: ${summary}`, {
      statusCode: res.status,
      rawResponse: redactSecrets(parsedBody, secretList),
      isFatalClientError,
    });
  }

  return {
    httpStatus: res.status,
    durationMs,
    outputData: redactSecrets(parsedBody, secretList),
    logs,
  };
}
