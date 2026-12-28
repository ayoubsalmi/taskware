"use client";

import React from "react";

export interface ToastItem {
  id: number;
  message: string;
  type: "success" | "error" | "info";
}

export function ToastContainer({ toasts }: { toasts: ToastItem[] }) {
  if (toasts.length === 0) return null;
  return (
    <div className="fixed right-5 bottom-5 z-[1000] flex flex-col gap-2" aria-live="polite">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`flex items-center gap-2.5 rounded-xl border bg-white px-4 py-3 text-sm font-medium shadow-xl dark:bg-gray-900 ${
            toast.type === "success"
              ? "border-emerald-500/30 text-emerald-600 dark:text-emerald-400"
              : toast.type === "error"
                ? "border-rose-500/30 text-rose-600 dark:text-rose-400"
                : "border-brand-500/30 text-brand-600 dark:text-brand-400"
          }`}
        >
          <span className="h-2 w-2 shrink-0 rounded-full bg-current" />
          <span>{toast.message}</span>
        </div>
      ))}
    </div>
  );
}
