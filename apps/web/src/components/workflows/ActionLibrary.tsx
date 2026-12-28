"use client";

import React, { useState } from "react";
import { NodeIcon } from "@/components/ui/WorkflowIcons";
import type { ActionPreset } from "./types";

interface ActionLibraryProps {
  presets: ActionPreset[];
  draggedPresetIndex: number | null;
  onDragStart: (e: React.DragEvent, idx: number) => void;
  onDragEnd: () => void;
  onInject: (preset: ActionPreset) => void;
  onCreateCustom: () => void;
}

export function ActionLibrary({
  presets,
  draggedPresetIndex,
  onDragStart,
  onDragEnd,
  onInject,
  onCreateCustom,
}: ActionLibraryProps) {
  const [query, setQuery] = useState("");

  const filtered = presets.filter(
    (p) =>
      p.name.toLowerCase().includes(query.toLowerCase()) ||
      p.description.toLowerCase().includes(query.toLowerCase())
  );

  return (
    <section className="space-y-4 pt-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-gray-900 dark:text-white">
            Action Library
          </h2>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Drag a module into the pipeline above or click the arrow to append it.
          </p>
        </div>
        <button
          type="button"
          onClick={onCreateCustom}
          className="rounded-lg border border-brand-500 px-3.5 py-2 text-xs font-semibold text-brand-600 transition hover:bg-brand-50 dark:text-brand-400 dark:hover:bg-brand-500/10 cursor-pointer"
        >
          Create Custom Step
        </button>
      </div>

      <input
        type="text"
        placeholder="Search actions..."
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        className="w-full rounded-lg border border-gray-200 bg-white px-3.5 py-2 text-sm focus:border-brand-500 focus:outline-none dark:border-gray-800 dark:bg-white/[0.03]"
      />

      {filtered.length === 0 ? (
        <div className="py-8 text-center text-sm text-gray-400">
          No matching action presets found.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {filtered.map((preset) => {
            const origIdx = presets.findIndex((p) => p.id === preset.id);
            const isDragging = origIdx === draggedPresetIndex;
            return (
              <div
                key={preset.id}
                draggable
                onDragStart={(e) => onDragStart(e, origIdx)}
                onDragEnd={onDragEnd}
                className={`group flex cursor-grab flex-col justify-between rounded-xl border bg-white p-4 transition hover:border-brand-500/50 hover:shadow-xs active:cursor-grabbing dark:bg-white/[0.02] dark:hover:border-brand-400/50 ${
                  isDragging
                    ? "border-dashed border-brand-500/50 opacity-35"
                    : "border-gray-200 dark:border-gray-800"
                }`}
              >
                <div>
                  <div className="mb-2 flex items-center gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-600 transition group-hover:bg-brand-500 group-hover:text-white dark:bg-brand-500/15 dark:text-brand-400">
                      <NodeIcon type={preset.iconType} className="h-4 w-4" />
                    </div>
                    <h4 className="text-sm font-bold text-gray-900 transition group-hover:text-brand-600 dark:text-white dark:group-hover:text-brand-400">
                      {preset.name}
                    </h4>
                  </div>
                  <p className="text-xs leading-relaxed text-gray-500 dark:text-gray-400">
                    {preset.description}
                  </p>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-gray-100 pt-2.5 text-[10px] font-semibold uppercase tracking-wider text-gray-400 dark:border-gray-800/80">
                  <span>
                    {preset.executorType === "agent" ? "AGENT PULL" : preset.method} · Timeout {preset.timeoutSeconds}s
                  </span>
                  <button
                    type="button"
                    onClick={() => onInject(preset)}
                    title="Inject step"
                    aria-label={`Inject ${preset.name}`}
                    className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand-50 text-brand-600 transition hover:bg-brand-500 hover:text-white dark:bg-brand-500/15 dark:text-brand-400 cursor-pointer"
                  >
                    →
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
