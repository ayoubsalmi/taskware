import { subscribeLiveEvents, type LiveEventPayload } from "@taskware/core";
import { requireAuth } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireAuth(request);
  if (!auth.authorized) return auth.response!;

  const url = new URL(request.url);
  const batchId = url.searchParams.get("batchId") || undefined;
  const taskId = url.searchParams.get("taskId") || undefined;

  const encoder = new TextEncoder();
  let unsubscribe: (() => void) | null = null;
  let pingTimer: ReturnType<typeof setInterval> | null = null;

  const stream = new ReadableStream({
    async start(controller) {
      const send = (payload: LiveEventPayload) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
        } catch {
          // Stream closed
        }
      };

      try {
        controller.enqueue(encoder.encode(": connected\n\n"));
        unsubscribe = await subscribeLiveEvents((event) => {
          if (batchId && event.batchId !== batchId) return;
          if (taskId && event.taskId !== taskId) return;
          send(event);
        });
      } catch {
        controller.close();
        return;
      }

      pingTimer = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(": ping\n\n"));
        } catch {
          if (pingTimer) clearInterval(pingTimer);
        }
      }, 20_000);

      request.signal.addEventListener("abort", () => {
        if (pingTimer) clearInterval(pingTimer);
        unsubscribe?.();
        try {
          controller.close();
        } catch {
          // Already closed
        }
      });
    },
    cancel() {
      if (pingTimer) clearInterval(pingTimer);
      unsubscribe?.();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
