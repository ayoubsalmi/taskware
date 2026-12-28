"use client";

import React, { use, useEffect, useState } from "react";
import Link from "next/link";
import { ModalDialog } from "@/components/ui/ModalDialog";
import { StatusBadge } from "@/components/ui/StatusBadge";

interface StepRunView {
  id: string;
  stepKey: string;
  stepName: string;
  orderIndex: number;
  executorType?: string;
  instructions?: string;
  status: string;
  attempt: number;
  httpStatus: number | null;
  durationMs: number | null;
  payloadPruned: boolean;
  claimedBy?: string | null;
  leaseExpiresAt?: string | null;
  inputData?: unknown;
  outputData?: unknown;
  logs: { timestamp: string; level: string; message: string }[];
}

interface TaskDetail {
  id: string;
  workflowName: string | null;
  batchId: string | null;
  status: string;
  errorSummary: string | null;
  steps: StepRunView[];
}

export default function TaskDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [task, setTask] = useState<TaskDetail | null>(null);
  const [retryTarget, setRetryTarget] = useState<StepRunView | null>(null);
  const [overrideText, setOverrideText] = useState("{}");
  const [retryError, setRetryError] = useState("");
  const [live, setLive] = useState(false);

  const load = async () => {
    const res = await fetch(`/api/v1/tasks/${id}`);
    if (res.ok) {
      const json = await res.json();
      setTask((json.data ?? json).task);
    }
  };

  useEffect(() => {
    void load();
    const es = new EventSource(`/api/v1/events?taskId=${id}`);
    es.onopen = () => setLive(true);
    es.onmessage = () => void load();
    es.onerror = () => setLive(false);
    const t = setInterval(() => void load(), 15000);
    return () => {
      es.close();
      clearInterval(t);
    };
  }, [id]);

  const resume = async () => {
    await fetch(`/api/v1/tasks/${id}/resume`, { method: "POST" });
    await load();
  };

  const cancel = async () => {
    await fetch(`/api/v1/tasks/${id}/cancel`, { method: "POST" });
    await load();
  };

  const submitRetryStep = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!retryTarget) return;
    setRetryError("");
    try {
      const inputOverride = overrideText.trim() ? JSON.parse(overrideText) : undefined;
      const res = await fetch(`/api/v1/step-runs/${retryTarget.id}/retry`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ inputOverride }),
      });
      if (!res.ok) {
        const d = await res.json();
        setRetryError(d.error?.message || "Retry failed");
        return;
      }
      setRetryTarget(null);
      await load();
    } catch (err) {
      setRetryError(err instanceof Error ? err.message : "Invalid JSON");
    }
  };

  if (!task) return <div className="text-sm text-gray-500">Loading task...</div>;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link
            href={task.batchId ? `/batches/${task.batchId}` : "/tasks"}
            className="text-xs font-semibold text-gray-500 hover:text-brand-500"
          >
            ← {task.batchId ? "Back to Batch" : "Tasks"}
          </Link>
          <div className="mt-1 flex items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight">
              {task.workflowName || "Task"} · <span className="font-mono text-lg text-gray-400">{task.id.slice(0, 8)}</span>
            </h1>
            <StatusBadge status={task.status} />
            {live && (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold uppercase text-emerald-500">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                Live
              </span>
            )}
          </div>
          {task.errorSummary && <p className="mt-1 text-xs text-rose-500">{task.errorSummary}</p>}
        </div>

        <div className="flex gap-2">
          {(task.status === "RUNNING" || task.status === "PENDING") && (
            <button
              type="button"
              onClick={() => void cancel()}
              className="rounded-xl border border-amber-500/40 px-3.5 py-2 text-xs font-semibold text-amber-500 cursor-pointer"
            >
              Cancel
            </button>
          )}
          {(task.status === "FAILED" || task.status === "CANCELLED") && (
            <button
              type="button"
              onClick={() => void resume()}
              className="rounded-xl bg-brand-500 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-600 cursor-pointer"
            >
              Resume Task
            </button>
          )}
        </div>
      </div>

      {/* Horizontal Stepper Progress Bar */}
      <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-xs dark:border-gray-800 dark:bg-white/[0.02]">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
          {task.steps.map((step, idx) => {
            const isCompleted = step.status === "COMPLETED";
            const isSkipped = step.status === "SKIPPED";
            const isFailed = step.status === "FAILED";
            const isRunning = step.status === "RUNNING";
            const isWaitingAgent = step.status === "WAITING_AGENT";
            return (
              <a
                key={step.id}
                href={`#step-${step.id}`}
                className={`flex flex-col items-center justify-center rounded-xl border p-3 transition ${
                  isFailed
                    ? "border-rose-500/40 bg-rose-500/5"
                    : isSkipped
                      ? "border-slate-500/30 bg-slate-500/5 opacity-70"
                      : isWaitingAgent
                        ? "border-brand-500/50 bg-brand-500/10"
                        : isRunning
                          ? "border-blue-500/40 bg-blue-500/5"
                          : isCompleted
                            ? "border-brand-500/30 bg-brand-50/40 dark:bg-brand-500/10"
                            : "border-gray-200 bg-gray-50/50 dark:border-gray-800 dark:bg-white/[0.01]"
                }`}
              >
                <div
                  className={`mb-1.5 flex h-8 w-8 items-center justify-center rounded-lg text-xs font-bold ${
                    isCompleted
                      ? "bg-brand-500 text-white"
                      : isSkipped
                        ? "bg-slate-400 text-white dark:bg-slate-600"
                        : isFailed
                          ? "bg-rose-500 text-white"
                          : isWaitingAgent
                            ? "animate-pulse bg-brand-500 text-white"
                            : isRunning
                              ? "animate-pulse bg-blue-500 text-white"
                              : "bg-gray-200 text-gray-500 dark:bg-gray-800 dark:text-gray-400"
                  }`}
                >
                  {isCompleted ? "✓" : isSkipped ? "–" : isFailed ? "!" : idx + 1}
                </div>
                <span
                  className={`max-w-full truncate text-[11px] font-bold uppercase tracking-wide ${
                    isFailed ? "text-rose-500" : isCompleted ? "text-gray-900 dark:text-white" : "text-gray-400"
                  }`}
                >
                  {step.stepName}
                </span>
              </a>
            );
          })}
        </div>
      </div>

      <div className="space-y-4">
        {task.steps.map((step) => (
          <details
            id={`step-${step.id}`}
            key={step.id}
            open={step.status === "FAILED" || step.status === "RUNNING" || step.status === "WAITING_AGENT"}
            className="rounded-2xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900"
          >
            <summary className="flex cursor-pointer items-center justify-between px-5 py-4">
              <div className="flex items-center gap-3">
                <span className="font-mono text-xs font-bold text-gray-400">{step.orderIndex}</span>
                <span className="font-semibold">{step.stepName}</span>
                <StatusBadge status={step.status} />
              </div>
              <div className="flex items-center gap-3 font-mono text-xs text-gray-500">
                <span>attempt {step.attempt}</span>
                {step.httpStatus && <span>HTTP {step.httpStatus}</span>}
                {step.durationMs !== null && <span>{step.durationMs}ms</span>}
              </div>
            </summary>

            <div className="space-y-4 border-t border-gray-200 p-5 dark:border-gray-800">
              {(step.executorType === "agent" || step.status === "WAITING_AGENT") && (
                <div className="rounded-xl border border-brand-500/30 bg-brand-500/10 p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 font-semibold text-brand-600 dark:text-brand-400">
                    <span>Agent Pull Step · ID: <code className="font-mono">{step.id}</code></span>
                    {step.claimedBy && (
                      <span className="font-mono text-[11px]">
                        Claimed by {step.claimedBy}
                        {step.leaseExpiresAt ? ` · Lease until ${new Date(step.leaseExpiresAt).toLocaleTimeString()}` : ""}
                      </span>
                    )}
                  </div>
                  {step.instructions && (
                    <p className="mt-1.5 text-gray-700 dark:text-gray-300">{step.instructions}</p>
                  )}
                </div>
              )}
              {step.payloadPruned ? (
                <div className="rounded-xl bg-gray-100 p-3 text-xs text-gray-500 dark:bg-white/5">
                  Input/output payloads were pruned per retention policy. Execution logs are preserved below.
                </div>
              ) : (
                <div className="grid gap-4 lg:grid-cols-2">
                  <div className="rounded-xl bg-gray-950 p-4">
                    <div className="mb-1 text-xs font-semibold text-gray-400">Input Data</div>
                    <pre className="max-h-56 overflow-auto font-mono text-xs text-indigo-300 custom-scrollbar">
                      {JSON.stringify(step.inputData ?? null, null, 2)}
                    </pre>
                  </div>
                  <div className="rounded-xl bg-gray-950 p-4">
                    <div className="mb-1 text-xs font-semibold text-gray-400">Output Data</div>
                    <pre className="max-h-56 overflow-auto font-mono text-xs text-emerald-300 custom-scrollbar">
                      {JSON.stringify(step.outputData ?? null, null, 2)}
                    </pre>
                  </div>
                </div>
              )}

              <div className="rounded-xl bg-gray-950 p-4">
                <div className="mb-2 text-xs font-semibold text-gray-400">Execution Logs</div>
                <div className="max-h-48 space-y-1 overflow-auto font-mono text-xs custom-scrollbar">
                  {step.logs.length === 0 ? (
                    <div className="text-gray-500">// No logs yet</div>
                  ) : (
                    step.logs.map((l, i) => (
                      <div key={i} className="flex gap-2">
                        <span className="shrink-0 text-gray-500">[{l.timestamp}]</span>
                        <span
                          className={`shrink-0 font-bold ${
                            l.level === "FATAL" || l.level === "ERROR"
                              ? "text-rose-400"
                              : l.level === "WARN"
                                ? "text-amber-400"
                                : "text-emerald-400"
                          }`}
                        >
                          [{l.level}]
                        </span>
                        <span className="break-all text-gray-200">{l.message}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setRetryTarget(step);
                    setOverrideText(JSON.stringify(step.inputData ?? {}, null, 2));
                    setRetryError("");
                  }}
                  className="rounded-xl border border-gray-200 px-3.5 py-2 text-xs font-semibold hover:bg-gray-50 dark:border-gray-800 dark:hover:bg-white/5 cursor-pointer"
                >
                  Edit Input &amp; Retry Step
                </button>
              </div>
            </div>
          </details>
        ))}
      </div>

      <ModalDialog
        open={retryTarget !== null}
        onClose={() => setRetryTarget(null)}
        title={`Retry Step: ${retryTarget?.stepName || ""}`}
      >
        <form onSubmit={submitRetryStep} className="space-y-4">
          <p className="text-xs text-gray-500">
            Edit the JSON input override for this step run (e.g. set <code className="font-mono">{`"forcePass": true`}</code>). Earlier completed steps will not be re-executed.
          </p>
          <textarea
            rows={8}
            value={overrideText}
            onChange={(e) => setOverrideText(e.target.value)}
            className="w-full rounded-xl border border-gray-200 bg-gray-950 p-3 font-mono text-xs text-indigo-300 dark:border-gray-800"
          />
          {retryError && <p className="text-xs text-rose-500">{retryError}</p>}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setRetryTarget(null)}
              className="rounded-xl border border-gray-200 px-4 py-2 text-xs dark:border-gray-800 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl bg-brand-500 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-600 cursor-pointer"
            >
              Retry Step Now
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
