"use client";

import React from "react";
import { NodeIcon } from "@/components/ui/WorkflowIcons";
import type { WorkflowStepDraft } from "./types";

interface StepCardProps {
  step: WorkflowStepDraft;
  index: number;
  total: number;
  isDragged: boolean;
  showTopLine: boolean;
  showBottomLine: boolean;
  onDragStart: (e: React.DragEvent) => void;
  onDragOver: (e: React.DragEvent) => void;
  onDrop: (e: React.DragEvent) => void;
  onDragEnd: () => void;
  onToggleActive: () => void;
  onMove: (dir: -1 | 1) => void;
  onEdit: () => void;
  onDelete: () => void;
}

export function StepCard({
  step,
  index,
  total,
  isDragged,
  showTopLine,
  showBottomLine,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
  onToggleActive,
  onMove,
  onEdit,
  onDelete,
}: StepCardProps) {
  return (
    <div className="relative py-1">
      {showTopLine && (
        <div className="pointer-events-none absolute top-0 right-0 left-0 z-10 h-0.5 animate-pulse rounded-full bg-brand-500 dark:bg-brand-400" />
      )}

      <div
        draggable
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDrop={onDrop}
        onDragEnd={onDragEnd}
        className={`relative flex flex-col gap-4 rounded-xl border bg-white p-4 transition-all duration-150 select-none md:flex-row md:items-center md:justify-between md:p-5 dark:bg-white/[0.03] ${
          isDragged
            ? "scale-[0.99] border-dashed border-brand-500/50 opacity-35"
            : "border-gray-200 hover:border-gray-300 hover:shadow-xs dark:border-gray-800 dark:hover:border-gray-700"
        }`}
      >
        {/* Left: Drag Handle + Icon + Step Details */}
        <div className="flex min-w-0 flex-1 items-center gap-3.5">
          <div
            className="shrink-0 cursor-grab p-1 text-gray-400 opacity-75 hover:text-gray-600 active:cursor-grabbing dark:text-gray-500 dark:hover:text-gray-300"
            title="Drag to reorder"
          >
            <svg className="h-5 w-3 fill-current" viewBox="0 0 8 16">
              <circle cx="2" cy="2" r="1.2" />
              <circle cx="2" cy="6" r="1.2" />
              <circle cx="2" cy="10" r="1.2" />
              <circle cx="2" cy="14" r="1.2" />
              <circle cx="6" cy="2" r="1.2" />
              <circle cx="6" cy="6" r="1.2" />
              <circle cx="6" cy="10" r="1.2" />
              <circle cx="6" cy="14" r="1.2" />
            </svg>
          </div>

          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-400">
            <NodeIcon type={step.iconType} className="h-5 w-5" />
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="truncate text-base font-bold text-gray-900 dark:text-white">
                {step.name}
              </span>
              <span className="rounded-md border border-gray-200 bg-gray-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-gray-500 dark:border-gray-800 dark:bg-white/5 dark:text-gray-400">
                {step.stepKey}
              </span>
              <span className="rounded-md border border-brand-500/20 bg-brand-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-brand-600 dark:text-brand-400">
                {step.executorType === "agent" ? "AGENT PULL" : step.mappingMode}
              </span>
              {Array.isArray(step.dependsOn) && (
                <span className="rounded-md border border-sky-500/25 bg-sky-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-sky-600 dark:text-sky-400">
                  {step.dependsOn.length === 0 ? "⚡ parallel root" : `↳ ${step.dependsOn.join(", ")}`}
                </span>
              )}
              {step.runIf && (
                <span className="max-w-[200px] truncate rounded-md border border-amber-500/25 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-600 dark:text-amber-400" title={step.runIf}>
                  if: {step.runIf}
                </span>
              )}
              {!step.isActive && (
                <span className="rounded-md bg-gray-200 px-1.5 py-0.5 text-[10px] font-semibold text-gray-600 dark:bg-gray-800 dark:text-gray-400">
                  Inactive
                </span>
              )}
            </div>
            <p className="mt-1 truncate text-xs text-gray-500 dark:text-gray-400">
              {step.executorType === "agent" ? (
                <>
                  <span className="mr-2 font-mono font-bold text-brand-600 dark:text-brand-400">
                    AGENT
                  </span>
                  <span>{step.instructions || "Waits for agent claim via MCP or REST"}</span>
                </>
              ) : (
                <>
                  <span className="mr-2 font-mono font-bold text-brand-600 dark:text-brand-400">
                    {step.method}
                  </span>
                  <span className="font-mono">{step.urlTemplate}</span>
                </>
              )}
            </p>
          </div>
        </div>

        {/* Right: Timeout + Retries + Toggle + Actions */}
        <div className="flex shrink-0 items-center justify-end gap-4 md:gap-5">
          <div className="text-center">
            <span className="block text-[9px] font-bold uppercase tracking-widest text-gray-400">
              Timeout
            </span>
            <span className="mt-0.5 inline-block rounded-md bg-brand-50 px-2 py-0.5 font-mono text-xs font-bold text-brand-600 dark:bg-brand-500/10 dark:text-brand-400">
              {step.timeoutSeconds}s
            </span>
          </div>

          <div className="text-center">
            <span className="block text-[9px] font-bold uppercase tracking-widest text-gray-400">
              Retries
            </span>
            <span className="mt-0.5 inline-block rounded-md bg-gray-100 px-2 py-0.5 font-mono text-xs font-bold text-gray-600 dark:bg-white/5 dark:text-gray-300">
              {step.maxRetries}x
            </span>
          </div>

          <div className="text-center">
            <span className="block text-[9px] font-bold uppercase tracking-widest text-gray-400">
              Status
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={step.isActive}
              aria-label={`Toggle ${step.name}`}
              onClick={onToggleActive}
              className={`relative mt-1 inline-flex h-5 w-9 items-center rounded-full p-0.5 transition-colors cursor-pointer ${
                step.isActive ? "bg-brand-500" : "bg-gray-300 dark:bg-gray-700"
              }`}
            >
              <span
                className={`inline-block h-4 w-4 rounded-full bg-white shadow-xs transition-transform ${
                  step.isActive ? "translate-x-4" : "translate-x-0"
                }`}
              />
            </button>
          </div>

          <div className="flex items-center gap-1 border-l border-gray-200 pl-3 dark:border-gray-800">
            <button
              type="button"
              disabled={index === 0}
              onClick={() => onMove(-1)}
              className="rounded-lg p-1 text-xs text-gray-400 hover:bg-gray-100 hover:text-gray-700 disabled:opacity-30 dark:hover:bg-white/5 dark:hover:text-white cursor-pointer"
              title="Move up"
              aria-label="Move step up"
            >
              ↑
            </button>
            <button
              type="button"
              disabled={index === total - 1}
              onClick={() => onMove(1)}
              className="rounded-lg p-1 text-xs text-gray-400 hover:bg-gray-100 hover:text-gray-700 disabled:opacity-30 dark:hover:bg-white/5 dark:hover:text-white cursor-pointer"
              title="Move down"
              aria-label="Move step down"
            >
              ↓
            </button>
            <button
              type="button"
              onClick={onEdit}
              className="rounded-lg p-1.5 text-gray-400 transition hover:bg-gray-100 hover:text-brand-500 dark:hover:bg-white/5 dark:hover:text-brand-400 cursor-pointer"
              title="Configure step"
              aria-label="Configure step"
            >
              <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931z" />
              </svg>
            </button>
            <button
              type="button"
              onClick={onDelete}
              className="rounded-lg p-1.5 text-gray-400 transition hover:bg-rose-500/10 hover:text-rose-500 cursor-pointer"
              title="Delete step"
              aria-label="Delete step"
            >
              <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0" />
              </svg>
            </button>
          </div>
        </div>
      </div>

      {showBottomLine && (
        <div className="pointer-events-none absolute right-0 bottom-0 left-0 z-10 h-0.5 animate-pulse rounded-full bg-brand-500 dark:bg-brand-400" />
      )}
    </div>
  );
}
