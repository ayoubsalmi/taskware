import pg from "pg";
import { getDatabaseUrl } from "@taskware/core";

const { Client } = pg;

const activeControllers = new Map<string, AbortController>();
let listenerClient: pg.Client | null = null;

export function registerTaskController(taskId: string): AbortController {
  const controller = new AbortController();
  activeControllers.set(taskId, controller);
  return controller;
}

export function unregisterTaskController(taskId: string): void {
  activeControllers.delete(taskId);
}

export async function startCancelBus(): Promise<void> {
  if (listenerClient) return;
  const client = new Client({ connectionString: getDatabaseUrl() });
  client.on("notification", (msg) => {
    if (msg.channel === "taskware_cancel" && msg.payload) {
      const controller = activeControllers.get(msg.payload);
      if (controller) {
        controller.abort(new Error("Task cancelled by user/agent"));
      }
    }
  });
  client.on("error", (err) => {
    console.error("[cancel-bus] Postgres listener error:", err.message);
  });
  await client.connect();
  await client.query("LISTEN taskware_cancel");
  listenerClient = client;
}

export async function stopCancelBus(): Promise<void> {
  for (const controller of activeControllers.values()) {
    controller.abort(new Error("Worker shutting down"));
  }
  activeControllers.clear();
  if (listenerClient) {
    await listenerClient.end().catch(() => undefined);
    listenerClient = null;
  }
}
