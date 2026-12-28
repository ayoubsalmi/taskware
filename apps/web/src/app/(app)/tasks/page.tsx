"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { StatusBadge } from "@/components/ui/StatusBadge";

interface TaskRow {
  id: string;
  workflowName: string | null;
  status: string;
  triggerSource: string;
  inputData: Record<string, unknown>;
  errorSummary: string | null;
  createdAt: string;
}

export default function TasksPage() {
  const [items, setItems] = useState<TaskRow[]>([]);
  const [statusFilter, setStatusFilter] = useState("ALL");

  useEffect(() => {
    void (async () => {
      const res = await fetch(`/api/v1/tasks?status=${statusFilter}`);
      if (res.ok) {
        const json = await res.json();
        setItems((json.data ?? json).tasks || []);
      }
    })();
  }, [statusFilter]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Tasks</h1>
        <p className="text-sm text-gray-500 dark:text-gray-400">
          Inspect step-by-step execution traces, JSON payloads, and resume failed tasks.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {["ALL", "RUNNING", "PENDING", "COMPLETED", "FAILED", "CANCELLED"].map((s) => (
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
              <th className="px-4 py-3">Task ID</th>
              <th className="px-4 py-3">Workflow</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Input JSON</th>
              <th className="px-4 py-3">Source</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 text-sm dark:divide-gray-800">
            {items.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-gray-500">
                  No tasks found.
                </td>
              </tr>
            ) : (
              items.map((t) => (
                <tr key={t.id} className="hover:bg-gray-50/70 dark:hover:bg-white/[0.02]">
                  <td className="px-4 py-3 font-mono text-xs">
                    <Link href={`/tasks/${t.id}`} className="font-bold text-brand-500 hover:underline">
                      {t.id.slice(0, 8)}
                    </Link>
                  </td>
                  <td className="px-4 py-3 text-xs">{t.workflowName}</td>
                  <td className="px-4 py-3">
                    <StatusBadge status={t.status} />
                  </td>
                  <td className="max-w-xs truncate px-4 py-3 font-mono text-xs text-gray-500">
                    {JSON.stringify(t.inputData)}
                  </td>
                  <td className="px-4 py-3 text-xs text-gray-500">{t.triggerSource}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
