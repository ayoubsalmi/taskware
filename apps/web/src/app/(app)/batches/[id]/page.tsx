"use client";

import React, { use, useEffect, useState } from "react";
import Link from "next/link";
import { StatusBadge } from "@/components/ui/StatusBadge";

interface BatchDetail {
  id: string;
  name: string;
  workflowName: string | null;
  status: string;
  concurrency: number;
  progressPercent: number;
  avgDurationMs: number | null;
  totalTasks: number;
  completedTasks: number;
  failedTasks: number;
  tasks: {
    id: string;
    status: string;
    inputData: Record<string, unknown>;
    currentStep: string;
    errorSummary: string | null;
  }[];
}

export default function BatchDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [batch, setBatch] = useState<BatchDetail | null>(null);
  const [busy, setBusy] = useState(false);
  const [live, setLive] = useState(false);

  const load = async () => {
    const res = await fetch(`/api/v1/batches/${id}`);
    if (res.ok) {
      const json = await res.json();
      setBatch((json.data ?? json).batch);
    }
  };

  useEffect(() => {
    void load();
    const es = new EventSource(`/api/v1/events?batchId=${id}`);
    es.onopen = () => setLive(true);
    es.onmessage = () => void load();
    es.onerror = () => setLive(false);
    const t = setInterval(() => void load(), 15000);
    return () => {
      es.close();
      clearInterval(t);
    };
  }, [id]);

  const retryFailed = async () => {
    setBusy(true);
    try {
      await fetch(`/api/v1/batches/${id}/retry-failed`, { method: "POST" });
      await load();
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    setBusy(true);
    try {
      await fetch(`/api/v1/batches/${id}/cancel`, { method: "POST" });
      await load();
    } finally {
      setBusy(false);
    }
  };

  if (!batch) return <div className="text-sm text-gray-500">Loading batch...</div>;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/batches" className="text-xs font-semibold text-gray-500 hover:text-brand-500">
            ← Batches
          </Link>
          <div className="mt-1 flex items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight">{batch.name}</h1>
            <StatusBadge status={batch.status} />
            {live && (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold uppercase text-emerald-500">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                Live
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-gray-500">
            {batch.workflowName} · Concurrency: {batch.concurrency}
            {batch.avgDurationMs !== null ? ` · Avg task duration: ${(batch.avgDurationMs / 1000).toFixed(1)}s` : ""}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <a
            href={`/api/v1/batches/${batch.id}/export?format=csv`}
            className="rounded-xl border border-gray-200 px-3.5 py-2 text-xs font-semibold hover:bg-gray-50 dark:border-gray-800 dark:hover:bg-white/5"
          >
            Export CSV
          </a>
          <a
            href={`/api/v1/batches/${batch.id}/export?format=json`}
            className="rounded-xl border border-gray-200 px-3.5 py-2 text-xs font-semibold hover:bg-gray-50 dark:border-gray-800 dark:hover:bg-white/5"
          >
            Export JSON
          </a>
          {batch.status === "RUNNING" && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void cancel()}
              className="rounded-xl border border-amber-500/40 px-3.5 py-2 text-xs font-semibold text-amber-500 hover:bg-amber-500/10 cursor-pointer"
            >
              Cancel Batch
            </button>
          )}
          {batch.failedTasks > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void retryFailed()}
              className="rounded-xl bg-brand-500 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-600 cursor-pointer"
            >
              Retry All Failed ({batch.failedTasks})
            </button>
          )}
        </div>
      </div>

      <div className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900">
        <div className="mb-2 flex justify-between text-xs font-medium text-gray-500">
          <span>
            {batch.completedTasks} completed · {batch.failedTasks} failed · {batch.totalTasks} total tasks
          </span>
          <span className="font-mono">{batch.progressPercent}%</span>
        </div>
        <div className="h-2.5 overflow-hidden rounded-full bg-gray-200 dark:bg-gray-800">
          <div className="h-full bg-brand-500 transition-all" style={{ width: `${batch.progressPercent}%` }} />
        </div>
      </div>

      <div className="table-wrapper rounded-2xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900">
        <table>
          <thead className="bg-gray-50 text-left text-xs uppercase tracking-wider text-gray-500 dark:bg-gray-900">
            <tr>
              <th className="px-4 py-3">Task</th>
              <th className="px-4 py-3">Input JSON</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Step / Error</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 text-sm dark:divide-gray-800">
            {batch.tasks.map((t) => (
              <tr key={t.id} className="hover:bg-gray-50/70 dark:hover:bg-white/[0.02]">
                <td className="px-4 py-3 font-mono text-xs">
                  <Link href={`/tasks/${t.id}`} className="font-bold text-brand-500 hover:underline">
                    {t.id.slice(0, 8)}
                  </Link>
                </td>
                <td className="max-w-xs truncate px-4 py-3 font-mono text-xs text-gray-600 dark:text-gray-300">
                  {JSON.stringify(t.inputData)}
                </td>
                <td className="px-4 py-3">
                  <StatusBadge status={t.status} />
                </td>
                <td className="max-w-sm truncate px-4 py-3 text-xs text-gray-500">
                  {t.errorSummary || t.currentStep}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
