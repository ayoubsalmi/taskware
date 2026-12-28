"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { StatusBadge } from "@/components/ui/StatusBadge";

interface BatchRow {
  id: string;
  name: string;
  workflowName: string | null;
  triggerSource: string;
  concurrency: number;
  status: string;
  totalTasks: number;
  completedTasks: number;
  failedTasks: number;
  createdAt: string;
}

export default function BatchesPage() {
  const [items, setItems] = useState<BatchRow[]>([]);
  const [statusFilter, setStatusFilter] = useState("ALL");

  const load = async (status: string) => {
    const res = await fetch(`/api/v1/batches?status=${status}`);
    if (res.ok) {
      const json = await res.json();
      setItems((json.data ?? json).batches || []);
    }
  };

  useEffect(() => {
    void load(statusFilter);
    const t = setInterval(() => void load(statusFilter), 5000);
    return () => clearInterval(t);
  }, [statusFilter]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Batches (Multi-Task)</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Execute a workflow across JSON arrays with bounded concurrency and one-click retry for failed tasks.
          </p>
        </div>
        <Link
          href="/batches/new"
          className="rounded-xl bg-brand-500 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-600"
        >
          New Batch
        </Link>
      </div>

      <div className="flex flex-wrap gap-2">
        {["ALL", "RUNNING", "COMPLETED", "FAILED", "CANCELLED"].map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setStatusFilter(s)}
            className={`rounded-full border px-3 py-1 text-xs font-semibold cursor-pointer ${
              statusFilter === s
                ? "border-brand-500 bg-brand-500/10 text-brand-500"
                : "border-gray-200 text-gray-500 dark:border-gray-800"
            }`}
          >
            {s}
          </button>
        ))}
      </div>

      <div className="table-wrapper rounded-2xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900">
        <table>
          <thead className="bg-gray-50 text-left text-xs uppercase tracking-wider text-gray-500 dark:bg-gray-900">
            <tr>
              <th className="px-4 py-3">Batch</th>
              <th className="px-4 py-3">Workflow</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Progress</th>
              <th className="px-4 py-3">Source</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 text-sm dark:divide-gray-800">
            {items.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-gray-500">
                  No Batches found.
                </td>
              </tr>
            ) : (
              items.map((b) => {
                const done = b.completedTasks + b.failedTasks;
                const pct = b.totalTasks > 0 ? Math.round((done / b.totalTasks) * 100) : 0;
                return (
                  <tr key={b.id} className="hover:bg-gray-50/70 dark:hover:bg-white/[0.02]">
                    <td className="px-4 py-3 font-medium">
                      <Link href={`/batches/${b.id}`} className="text-brand-500 hover:underline">
                        {b.name}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-xs text-gray-500">{b.workflowName}</td>
                    <td className="px-4 py-3">
                      <StatusBadge status={b.status} />
                    </td>
                    <td className="px-4 py-3 font-mono text-xs">
                      {b.completedTasks}/{b.totalTasks} ({pct}%)
                      {b.failedTasks > 0 && (
                        <span className="ml-2 text-rose-500">{b.failedTasks} failed</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-gray-500">{b.triggerSource}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
