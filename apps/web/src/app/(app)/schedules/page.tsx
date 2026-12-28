"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";

interface ScheduleRow {
  id: string;
  name: string;
  workflowName: string | null;
  compositeId: string;
  compositeName: string | null;
  cronExpression: string;
  isActive: boolean;
  lastRunAt: string | null;
  nextRunAt: string | null;
}

export default function SchedulesPage() {
  const [items, setItems] = useState<ScheduleRow[]>([]);

  const load = async () => {
    const res = await fetch("/api/v1/schedules");
    if (res.ok) {
      const json = await res.json();
      const payload = json.data ?? json;
      setItems(payload.schedules || []);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const toggle = async (s: ScheduleRow) => {
    await fetch(`/api/v1/schedules/${s.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isActive: !s.isActive }),
    });
    void load();
  };

  const triggerNow = async (s: ScheduleRow) => {
    await fetch(`/api/v1/schedules/${s.id}/trigger`, { method: "POST" });
    void load();
  };

  const remove = async (s: ScheduleRow) => {
    await fetch(`/api/v1/schedules/${s.id}`, { method: "DELETE" });
    void load();
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Schedules</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Cron schedules persisted in Postgres and executed by pg-boss.
          </p>
        </div>
        <Link
          href="/batches/new"
          className="rounded-xl bg-brand-500 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-600"
        >
          New Schedule
        </Link>
      </div>

      <div className="table-wrapper rounded-2xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900">
        <table>
          <thead className="bg-gray-50 text-left text-xs uppercase tracking-wider text-gray-500 dark:bg-gray-900">
            <tr>
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Cron</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Next Run</th>
              <th className="px-4 py-3">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 text-sm dark:divide-gray-800">
            {items.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-gray-500">
                  No schedules yet. Add a cron expression when creating a Composite.
                </td>
              </tr>
            ) : (
              items.map((s) => (
                <tr key={s.id}>
                  <td className="px-4 py-3 font-medium">{s.name}</td>
                  <td className="px-4 py-3 font-mono text-xs">{s.cronExpression}</td>
                  <td className="px-4 py-3 text-xs">{s.isActive ? "Active" : "Paused"}</td>
                  <td className="px-4 py-3 text-xs text-gray-500">
                    {s.nextRunAt ? new Date(s.nextRunAt).toLocaleString() : "—"}
                  </td>
                  <td className="flex gap-2 px-4 py-3 text-xs">
                    <button onClick={() => void triggerNow(s)} className="rounded-lg bg-brand-500 px-2.5 py-1 text-white cursor-pointer">
                      Trigger
                    </button>
                    <button onClick={() => void toggle(s)} className="rounded-lg border border-gray-200 px-2.5 py-1 dark:border-gray-800 cursor-pointer">
                      {s.isActive ? "Pause" : "Resume"}
                    </button>
                    <button onClick={() => void remove(s)} className="rounded-lg border border-rose-500/30 px-2.5 py-1 text-rose-500 cursor-pointer">
                      Delete
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
