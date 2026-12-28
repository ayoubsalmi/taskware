"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { StatusBadge } from "@/components/ui/StatusBadge";

interface DashboardData {
  stats: {
    totalWorkflows: number;
    running: number;
    pending: number;
    completed: number;
    failed: number;
  };
  batches: {
    id: string;
    name: string;
    workflowName: string | null;
    status: string;
    totalTasks: number;
    completedTasks: number;
    failedTasks: number;
    createdAt: string;
  }[];
  recentFailures: {
    id: string;
    workflowName: string | null;
    errorSummary: string | null;
    createdAt: string;
  }[];
}

export default function DashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    try {
      const res = await fetch("/api/v1/dashboard");
      if (res.ok) {
        const json = await res.json();
        setData(json.data ?? json);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 5000);
    return () => clearInterval(t);
  }, []);

  const resume = async (taskId: string) => {
    await fetch(`/api/v1/tasks/${taskId}/resume`, { method: "POST" });
    void load();
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Dashboard</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Live queue telemetry, active Multi-Task Batches, and resumable failures.
          </p>
        </div>
        <div className="flex gap-2">
          <Link
            href="/batches/new"
            className="rounded-xl bg-brand-500 px-4 py-2 text-sm font-semibold text-white transition hover:bg-brand-600"
          >
            New Batch
          </Link>
          <Link
            href="/workflows"
            className="rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-semibold hover:bg-gray-50 dark:border-gray-800 dark:bg-gray-900 dark:hover:bg-white/5"
          >
            Workflows
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
        {[
          { label: "Workflows", value: data?.stats.totalWorkflows ?? 0 },
          { label: "Running Tasks", value: data?.stats.running ?? 0 },
          { label: "Queued Tasks", value: data?.stats.pending ?? 0 },
          { label: "Completed", value: data?.stats.completed ?? 0 },
          { label: "Failed", value: data?.stats.failed ?? 0 },
        ].map((card) => (
          <div
            key={card.label}
            className="rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900"
          >
            <div className="text-xs font-medium uppercase tracking-wider text-gray-500">
              {card.label}
            </div>
            <div className="mt-1 text-2xl font-bold">{loading ? "–" : card.value}</div>
          </div>
        ))}
      </div>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">Recent Batches (Multi-Task)</h2>
          <Link href="/batches" className="text-xs font-semibold text-brand-500 hover:underline">
            View all
          </Link>
        </div>
        <div className="space-y-2">
          {!data || data.batches.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-gray-300 p-8 text-center text-sm text-gray-500 dark:border-gray-800">
              No Batches yet. Launch one to execute a workflow across many JSON inputs.
            </div>
          ) : (
            data.batches.map((b) => {
              const done = b.completedTasks + b.failedTasks;
              const pct = b.totalTasks > 0 ? Math.round((done / b.totalTasks) * 100) : 0;
              return (
                <Link
                  key={b.id}
                  href={`/batches/${b.id}`}
                  className="flex flex-col gap-3 rounded-2xl border border-gray-200 bg-white p-4 transition hover:border-brand-500/50 dark:border-gray-800 dark:bg-gray-900 md:flex-row md:items-center md:justify-between"
                >
                  <div>
                    <div className="flex items-center gap-2.5">
                      <span className="font-semibold">{b.name}</span>
                      <StatusBadge status={b.status} />
                    </div>
                    <p className="mt-0.5 text-xs text-gray-500">
                      {b.workflowName || "Workflow"} · {b.completedTasks}/{b.totalTasks} completed
                      {b.failedTasks > 0 ? ` · ${b.failedTasks} failed` : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-3 md:w-48">
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-gray-200 dark:bg-gray-800">
                      <div className="h-full bg-brand-500 transition-all" style={{ width: `${pct}%` }} />
                    </div>
                    <span className="w-10 text-right font-mono text-xs text-gray-500">{pct}%</span>
                  </div>
                </Link>
              );
            })
          )}
        </div>
      </section>

      {data && data.recentFailures.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-base font-semibold">Recent Failed Tasks</h2>
          <div className="space-y-2">
            {data.recentFailures.map((f) => (
              <div
                key={f.id}
                className="flex flex-col gap-2 rounded-2xl border border-rose-500/20 bg-rose-500/5 p-4 md:flex-row md:items-center md:justify-between"
              >
                <div className="min-w-0">
                  <Link href={`/tasks/${f.id}`} className="font-mono text-xs font-bold text-rose-500 hover:underline">
                    {f.id.slice(0, 8)} · {f.workflowName}
                  </Link>
                  <p className="truncate text-xs text-gray-600 dark:text-gray-300">
                    {f.errorSummary || "Execution failed"}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void resume(f.id)}
                  className="shrink-0 rounded-lg bg-brand-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-600 cursor-pointer"
                >
                  Resume Task
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
