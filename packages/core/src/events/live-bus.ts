import { EventEmitter } from "node:events";
import pg from "pg";
import { getDatabaseUrl, getPool } from "../db/client.js";

const { Client } = pg;

export interface LiveEventPayload {
  type: "task" | "batch";
  taskId?: string;
  batchId?: string | null;
  status?: string;
}

const CHANNEL = "taskware_events";
const emitter = new EventEmitter();
emitter.setMaxListeners(200);

let sharedClient: pg.Client | null = null;
let connectingPromise: Promise<void> | null = null;

async function ensureListener(): Promise<void> {
  if (sharedClient) return;
  if (connectingPromise) return connectingPromise;

  connectingPromise = (async () => {
    const client = new Client({ connectionString: getDatabaseUrl() });
    client.on("notification", (msg) => {
      if (msg.channel === CHANNEL && msg.payload) {
        try {
          const parsed = JSON.parse(msg.payload) as LiveEventPayload;
          emitter.emit("event", parsed);
        } catch {
          // Ignore malformed payloads
        }
      }
    });
    client.on("error", () => {
      sharedClient = null;
      connectingPromise = null;
    });
    client.on("end", () => {
      sharedClient = null;
      connectingPromise = null;
    });
    await client.connect();
    await client.query(`LISTEN ${CHANNEL}`);
    sharedClient = client;
  })();

  try {
    await connectingPromise;
  } finally {
    connectingPromise = null;
  }
}

export async function publishLiveEvent(payload: LiveEventPayload): Promise<void> {
  try {
    const pool = getPool();
    await pool.query(`SELECT pg_notify($1, $2)`, [CHANNEL, JSON.stringify(payload)]);
  } catch {
    // Non-fatal: SSE clients also have a fallback poll
  }
}

export async function subscribeLiveEvents(
  listener: (payload: LiveEventPayload) => void
): Promise<() => void> {
  await ensureListener();
  emitter.on("event", listener);
  return () => {
    emitter.off("event", listener);
  };
}
