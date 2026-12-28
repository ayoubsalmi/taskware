import React from "react";

export function StatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    COMPLETED: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/25",
    SKIPPED: "bg-slate-500/10 text-slate-500 dark:text-slate-400 border-slate-500/25",
    RUNNING: "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/25",
    WAITING_AGENT: "bg-brand-500/10 text-brand-600 dark:text-brand-400 border-brand-500/30",
    PENDING: "bg-gray-500/10 text-gray-600 dark:text-gray-400 border-gray-500/25",
    FAILED: "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/25",
    CANCELLED: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/25",
  };
  const cls = styles[status] ?? styles.PENDING;
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${cls}`}>
      <span
        className={`h-1.5 w-1.5 rounded-full bg-current ${
          status === "RUNNING" || status === "WAITING_AGENT" ? "animate-pulse" : ""
        }`}
      />
      {status}
    </span>
  );
}
