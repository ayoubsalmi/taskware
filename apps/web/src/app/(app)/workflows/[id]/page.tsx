"use client";

import React, { use, useEffect, useState } from "react";
import Link from "next/link";
import {
  NotificationPicker,
  type NotificationBindingDraft,
} from "@/components/integrations/NotificationPicker";
import { ModalDialog } from "@/components/ui/ModalDialog";
import { ToastContainer, type ToastItem } from "@/components/ui/ToastContainer";
import type { StepIconType } from "@/components/ui/WorkflowIcons";
import { ActionLibrary } from "@/components/workflows/ActionLibrary";
import { ExportWorkflowModal } from "@/components/workflows/ExportWorkflowModal";
import { StepCard } from "@/components/workflows/StepCard";
import { StepConfigDrawer } from "@/components/workflows/StepConfigDrawer";
import {
  DEFAULT_ACTION_PRESETS,
  type ActionPreset,
  type WorkflowStepDraft,
} from "@/components/workflows/types";

function uniqueStepKey(base: string, existing: WorkflowStepDraft[]): string {
  const used = new Set(existing.map((s) => s.stepKey));
  if (!used.has(base)) return base;
  let i = 2;
  while (used.has(`${base}_${i}`)) i++;
  return `${base}_${i}`;
}

export default function WorkflowBuilderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [description, setDescription] = useState("");
  const [steps, setSteps] = useState<WorkflowStepDraft[]>([]);
  const [loading, setLoading] = useState(true);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedStep, setSelectedStep] = useState<WorkflowStepDraft | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [defaultNotifications, setDefaultNotifications] = useState<NotificationBindingDraft[]>([]);
  const [viewMode, setViewMode] = useState<"visual" | "yaml">("visual");
  const [yamlText, setYamlText] = useState("");
  const [yamlSaving, setYamlSaving] = useState(false);

  const [draggedStepId, setDraggedStepId] = useState<string | null>(null);
  const [draggedPresetIndex, setDraggedPresetIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [dragOverPos, setDragOverPos] = useState<"top" | "bottom" | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const showToast = (message: string, type: ToastItem["type"] = "success") => {
    const tid = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev, { id: tid, message, type }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== tid)), 3000);
  };

  useEffect(() => {
    const dragging = draggedStepId !== null || draggedPresetIndex !== null;
    document.body.classList.toggle("dragging-active", dragging);
    return () => document.body.classList.remove("dragging-active");
  }, [draggedStepId, draggedPresetIndex]);

  useEffect(() => {
    void (async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/v1/workflows/${id}`);
        if (!res.ok) return;
        const json = await res.json();
        const workflow = (json.data ?? json).workflow;
        setName(workflow.name);
        setSlug(workflow.slug);
        setDescription(workflow.description || "");
        setDefaultNotifications(workflow.defaultNotifications || []);
        setSteps(
          (workflow.steps || []).map((s: Record<string, unknown>, idx: number) => {
            const req = (s.request && typeof s.request === "object" ? s.request : {}) as Record<string, unknown>;
            const rp = (s.retryPolicy && typeof s.retryPolicy === "object" ? s.retryPolicy : {}) as Record<string, unknown>;
            const contract = (s.contract && typeof s.contract === "object" ? s.contract : {}) as Record<string, unknown>;
            const bodyMode = req.bodyMode ?? s.mappingMode;
            const bodyVal = req.body ?? s.bodyTemplate;
            const retryStatuses = Array.isArray(rp.retryOnStatuses)
              ? (rp.retryOnStatuses as number[]).join(",")
              : "408,429,500,502,503,504";
            return {
              id: String(s.id || `step-${idx}`),
              stepKey: String(s.stepKey),
              name: String(s.name),
              orderIndex: Number(s.orderIndex || idx + 1),
              dependsOn: Array.isArray(s.dependsOn) ? (s.dependsOn as string[]) : null,
              runIf: String(s.runIf || ""),
              executorType: s.executorType === "agent" ? "agent" : "http",
              instructions: String(s.instructions || ""),
              method: (req.method ?? s.method ?? "POST") as WorkflowStepDraft["method"],
              urlTemplate: String(req.url ?? s.urlTemplate ?? ""),
              queryTemplate: (req.query ?? s.queryTemplate ?? {}) as Record<string, string>,
              headersTemplate: (req.headers ?? s.headersTemplate ?? {}) as Record<string, string>,
              mappingMode: bodyMode === "template" ? "template" : "passthrough",
              bodyTemplateText: bodyVal ? JSON.stringify(bodyVal, null, 2) : "{}",
              timeoutSeconds: Number(s.timeoutSeconds || 60),
              maxRetries: Number(rp.maxRetries ?? s.maxRetries ?? 3),
              retryBackoffSec: Number(rp.backoffSeconds ?? s.retryBackoffSec ?? 15),
              retryOnStatusesText: retryStatuses,
              inputSchema: (contract.inputSchema ?? s.inputSchema ?? {}) as Record<string, unknown>,
              outputSchemaText: JSON.stringify(contract.outputSchema ?? s.outputSchema ?? {}, null, 2),
              outputExtractPath: String(contract.outputExtractPath ?? s.outputExtractPath ?? ""),
              isActive: s.isActive !== false,
              iconType: (s.iconType as StepIconType) || "custom",
            };
          })
        );
      } finally {
        setLoading(false);
      }
    })();
  }, [id]);

  const persistSteps = async (nextSteps: WorkflowStepDraft[], successMsg?: string) => {
    const normalized = nextSteps.map((s, idx) => ({ ...s, orderIndex: idx + 1 }));
    setSteps(normalized);
    try {
      const payload = {
        name,
        slug,
        description,
        steps: normalized.map((s) => ({
          stepKey: s.stepKey,
          name: s.name,
          orderIndex: s.orderIndex,
          dependsOn: s.dependsOn ?? null,
          runIf: s.runIf?.trim() || null,
          executorType: s.executorType,
          instructions: s.instructions,
          timeoutSeconds: s.timeoutSeconds,
          isActive: s.isActive,
          iconType: s.iconType,
          request: {
            method: s.method,
            url: s.urlTemplate,
            query: s.queryTemplate ?? {},
            headers: s.headersTemplate,
            bodyMode: s.mappingMode,
            body: s.mappingMode === "template" ? JSON.parse(s.bodyTemplateText || "{}") : null,
          },
          retryPolicy: {
            maxRetries: s.maxRetries,
            backoffSeconds: s.retryBackoffSec,
            retryOnStatuses: s.retryOnStatusesText
              .split(",")
              .map((v) => Number(v.trim()))
              .filter((n) => Number.isInteger(n) && n >= 100 && n <= 599),
          },
          contract: {
            inputSchema: s.inputSchema ?? {},
            outputSchema: JSON.parse(s.outputSchemaText || "{}"),
            outputExtractPath: s.outputExtractPath.trim() || null,
          },
        })),
      };
      const res = await fetch(`/api/v1/workflows/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const data = await res.json();
        showToast(data.error?.message || data.error || "Failed to save workflow", "error");
        return;
      }
      if (successMsg) showToast(successMsg, "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Save failed", "error");
    }
  };

  const presetToDraft = (preset: ActionPreset, current: WorkflowStepDraft[]): WorkflowStepDraft => ({
    id: `temp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    stepKey: uniqueStepKey(preset.stepKeyBase, current),
    name: preset.name,
    orderIndex: current.length + 1,
    dependsOn: null,
    runIf: "",
    executorType: preset.executorType ?? "http",
    instructions: preset.instructions ?? "",
    method: preset.method,
    urlTemplate: preset.urlTemplate,
    queryTemplate: {},
    headersTemplate: { ...preset.headersTemplate },
    mappingMode: preset.mappingMode,
    bodyTemplateText: preset.bodyTemplate ? JSON.stringify(preset.bodyTemplate, null, 2) : "{}",
    timeoutSeconds: preset.timeoutSeconds,
    maxRetries: preset.maxRetries,
    retryBackoffSec: preset.retryBackoffSec,
    retryOnStatusesText: "408,429,500,502,503,504",
    inputSchema: {},
    outputSchemaText: JSON.stringify(preset.outputSchema ?? {}, null, 2),
    outputExtractPath: "",
    isActive: true,
    iconType: preset.iconType,
  });

  const handleDropAt = (e: React.DragEvent, targetIdx: number) => {
    e.preventDefault();
    const insertIndex = dragOverPos === "bottom" ? targetIdx + 1 : targetIdx;

    if (draggedPresetIndex !== null) {
      const preset = DEFAULT_ACTION_PRESETS[draggedPresetIndex];
      if (preset) {
        const next = [...steps];
        next.splice(insertIndex, 0, presetToDraft(preset, steps));
        void persistSteps(next, `Injected "${preset.name}"`);
      }
    } else if (draggedStepId !== null) {
      const dragIdx = steps.findIndex((s) => s.id === draggedStepId);
      if (dragIdx !== -1) {
        const finalIdx = dragIdx < insertIndex ? insertIndex - 1 : insertIndex;
        if (dragIdx !== finalIdx) {
          const next = [...steps];
          const [moved] = next.splice(dragIdx, 1);
          next.splice(finalIdx, 0, moved);
          void persistSteps(next, "Pipeline reordered");
        }
      }
    }

    setDraggedStepId(null);
    setDraggedPresetIndex(null);
    setDragOverIndex(null);
    setDragOverPos(null);
  };

  const handleEndDrop = (e: React.DragEvent) => {
    e.preventDefault();
    if (draggedPresetIndex !== null) {
      const preset = DEFAULT_ACTION_PRESETS[draggedPresetIndex];
      if (preset) {
        void persistSteps([...steps, presetToDraft(preset, steps)], `Injected "${preset.name}"`);
      }
    } else if (draggedStepId !== null) {
      const dragIdx = steps.findIndex((s) => s.id === draggedStepId);
      if (dragIdx !== -1 && dragIdx !== steps.length - 1) {
        const next = [...steps];
        const [moved] = next.splice(dragIdx, 1);
        next.push(moved);
        void persistSteps(next, "Pipeline reordered");
      }
    }
    setDraggedStepId(null);
    setDraggedPresetIndex(null);
    setDragOverIndex(null);
    setDragOverPos(null);
  };

  const handleSaveDrawer = (draft: WorkflowStepDraft) => {
    const exists = steps.some((s) => s.id === draft.id);
    const updated = exists
      ? steps.map((s) => (s.id === draft.id ? draft : s))
      : [...steps, draft];
    const targetOrder = Math.min(Math.max(1, draft.orderIndex), updated.length);
    const without = updated.filter((s) => s.id !== draft.id);
    without.splice(targetOrder - 1, 0, draft);
    setDrawerOpen(false);
    setSelectedStep(null);
    void persistSteps(without, exists ? "Step updated" : "Step added");
  };

  const openNewStep = () => {
    setSelectedStep({
      id: `temp-${Date.now()}`,
      stepKey: uniqueStepKey(`step_${steps.length + 1}`, steps),
      name: "",
      orderIndex: steps.length + 1,
      dependsOn: null,
      runIf: "",
      executorType: "http",
      instructions: "",
      method: "POST",
      urlTemplate: "https://",
      queryTemplate: {},
      headersTemplate: { "Content-Type": "application/json" },
      mappingMode: "passthrough",
      bodyTemplateText: "{}",
      timeoutSeconds: 30,
      maxRetries: 2,
      retryBackoffSec: 10,
      retryOnStatusesText: "408,429,500,502,503,504",
      inputSchema: {},
      outputSchemaText: "{}",
      outputExtractPath: "",
      isActive: true,
      iconType: "http",
    });
    setDrawerOpen(true);
  };

  if (loading) {
    return <div className="py-16 text-center text-sm text-gray-400">Loading workflow builder...</div>;
  }

  return (
    <div className="space-y-8 pb-12">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
        <div className="flex items-start gap-3.5">
          <Link
            href="/workflows"
            className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-gray-200 text-gray-500 hover:bg-gray-50 dark:border-gray-800 dark:text-gray-300 dark:hover:bg-white/5"
            title="Back to Workflows"
          >
            ←
          </Link>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-sm border border-brand-500/20 bg-brand-500/10 px-2 py-0.5 font-mono text-xs font-bold text-brand-600 dark:text-brand-400">
                {slug}
              </span>
              <h1 className="text-2xl font-bold tracking-tight md:text-3xl">{name}</h1>
            </div>
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
              Drag and drop step cards to reorder execution. Changes auto-save to Postgres.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex rounded-lg border border-gray-200 bg-gray-100 p-0.5 dark:border-gray-800 dark:bg-white/5">
            <button
              type="button"
              onClick={() => setViewMode("visual")}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                viewMode === "visual"
                  ? "bg-white text-gray-900 shadow-xs dark:bg-brand-500 dark:text-white"
                  : "text-gray-500 dark:text-gray-400"
              }`}
            >
              Visual
            </button>
            <button
              type="button"
              onClick={async () => {
                setViewMode("yaml");
                const res = await fetch(`/api/v1/workflows/${id}/export-yaml?format=json`);
                if (res.ok) {
                  const json = await res.json();
                  setYamlText((json.data ?? json).yaml || "");
                }
              }}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                viewMode === "yaml"
                  ? "bg-white text-gray-900 shadow-xs dark:bg-brand-500 dark:text-white"
                  : "text-gray-500 dark:text-gray-400"
              }`}
            >
              YAML
            </button>
          </div>
          <button
            type="button"
            onClick={() => setNotifOpen(true)}
            className="rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm font-semibold transition hover:bg-gray-50 dark:border-gray-800 dark:bg-white/5 dark:hover:bg-white/10 cursor-pointer"
          >
            Notifications{defaultNotifications.length > 0 ? ` (${defaultNotifications.length})` : ""}
          </button>
          <button
            type="button"
            onClick={() => setExportOpen(true)}
            className="rounded-lg border border-brand-500/30 bg-brand-500/10 px-4 py-2 text-sm font-semibold text-brand-600 transition hover:bg-brand-500/20 dark:text-brand-400 cursor-pointer"
          >
            Export API / MCP
          </button>
          <Link
            href={`/batches/new?workflow=${slug}`}
            className="rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm font-semibold transition hover:bg-gray-50 dark:border-gray-800 dark:bg-white/5 dark:hover:bg-white/10"
          >
            Run Batch
          </Link>
          <button
            type="button"
            onClick={openNewStep}
            className="rounded-lg bg-brand-500 px-4 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-brand-600 cursor-pointer"
          >
            + Add Step
          </button>
        </div>
      </div>

      {/* Visual Builder or YAML Editor */}
      {viewMode === "yaml" ? (
        <div className="space-y-3 rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Edit DAG <code className="font-mono">dependsOn</code>, <code className="font-mono">runIf</code>, and actions directly in YAML. Saving validates against cycles and updates Postgres.
            </p>
            <div className="flex gap-2">
              <a
                href={`/api/v1/workflows/${id}/export-yaml`}
                className="rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-semibold hover:bg-gray-50 dark:border-gray-700 dark:hover:bg-white/5"
              >
                Download .yaml
              </a>
              <button
                type="button"
                disabled={yamlSaving}
                onClick={async () => {
                  setYamlSaving(true);
                  try {
                    const res = await fetch("/api/v1/workflows/import-yaml", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ yaml: yamlText, upsert: true }),
                    });
                    const json = await res.json();
                    if (!res.ok) {
                      showToast(json.error?.message || "Invalid YAML", "error");
                      return;
                    }
                    showToast("YAML workflow saved", "success");
                    window.location.reload();
                  } finally {
                    setYamlSaving(false);
                  }
                }}
                className="rounded-lg bg-brand-500 px-4 py-1.5 text-xs font-semibold text-white hover:bg-brand-600 disabled:opacity-50 cursor-pointer"
              >
                {yamlSaving ? "Saving..." : "Save YAML"}
              </button>
            </div>
          </div>
          <textarea
            rows={22}
            value={yamlText}
            onChange={(e) => setYamlText(e.target.value)}
            className="w-full rounded-xl border border-gray-200 bg-gray-950 p-4 font-mono text-xs leading-relaxed text-emerald-300 focus:border-brand-500 focus:outline-none dark:border-gray-800"
          />
        </div>
      ) : (
      <>
      {/* Step Cards Stack */}
      <div className="space-y-3">
        {steps.map((step, index) => {
          const isDraggingAny = draggedStepId !== null || draggedPresetIndex !== null;
          const isDragged = step.id === draggedStepId;
          const showTopLine =
            isDraggingAny &&
            !isDragged &&
            ((dragOverIndex === index && dragOverPos === "top") ||
              (dragOverIndex === index - 1 && dragOverPos === "bottom"));
          const showBottomLine =
            isDraggingAny &&
            !isDragged &&
            dragOverIndex === index &&
            dragOverPos === "bottom" &&
            index === steps.length - 1;

          return (
            <StepCard
              key={step.id}
              step={step}
              index={index}
              total={steps.length}
              isDragged={isDragged}
              showTopLine={showTopLine}
              showBottomLine={showBottomLine}
              onDragStart={(e) => {
                setDraggedStepId(step.id);
                e.dataTransfer.effectAllowed = "move";
              }}
              onDragOver={(e) => {
                e.preventDefault();
                const rect = e.currentTarget.getBoundingClientRect();
                const mid = rect.top + rect.height / 2;
                setDragOverIndex(index);
                setDragOverPos(e.clientY < mid ? "top" : "bottom");
              }}
              onDrop={(e) => handleDropAt(e, index)}
              onDragEnd={() => {
                setDraggedStepId(null);
                setDragOverIndex(null);
                setDragOverPos(null);
              }}
              onToggleActive={() => {
                const next = steps.map((s) =>
                  s.id === step.id ? { ...s, isActive: !s.isActive } : s
                );
                void persistSteps(next, `Step "${step.name}" ${step.isActive ? "paused" : "activated"}`);
              }}
              onMove={(dir) => {
                const target = index + dir;
                if (target < 0 || target >= steps.length) return;
                const next = [...steps];
                [next[index], next[target]] = [next[target], next[index]];
                void persistSteps(next, "Pipeline reordered");
              }}
              onEdit={() => {
                setSelectedStep({ ...step });
                setDrawerOpen(true);
              }}
              onDelete={() => {
                const next = steps.filter((s) => s.id !== step.id);
                void persistSteps(next, `Removed "${step.name}"`);
              }}
            />
          );
        })}

        {/* Dotted Drop Zone */}
        <div
          onClick={openNewStep}
          onDragOver={(e) => e.preventDefault()}
          onDrop={handleEndDrop}
          className="flex cursor-pointer items-center justify-center rounded-xl border-2 border-dashed border-gray-300 bg-gray-50/50 p-5 text-sm font-semibold text-gray-500 transition hover:border-brand-500/60 hover:text-brand-500 dark:border-gray-700 dark:bg-white/[0.01] dark:text-gray-400"
        >
          + Drag a step here or click to add
        </div>
      </div>

      {/* Action Library */}
      <ActionLibrary
        presets={DEFAULT_ACTION_PRESETS}
        draggedPresetIndex={draggedPresetIndex}
        onDragStart={(e, idx) => {
          setDraggedPresetIndex(idx);
          e.dataTransfer.effectAllowed = "copy";
        }}
        onDragEnd={() => {
          setDraggedPresetIndex(null);
          setDragOverIndex(null);
          setDragOverPos(null);
        }}
        onInject={(preset) =>
          void persistSteps([...steps, presetToDraft(preset, steps)], `Injected "${preset.name}"`)
        }
        onCreateCustom={openNewStep}
      />
      </>
      )}

      <StepConfigDrawer
        open={drawerOpen}
        workflowId={id}
        step={selectedStep}
        isExisting={steps.some((s) => s.id === selectedStep?.id)}
        totalSteps={steps.length}
        previousStepKeys={steps
          .filter((s) => s.id !== selectedStep?.id)
          .map((s) => s.stepKey)}
        onClose={() => {
          setDrawerOpen(false);
          setSelectedStep(null);
        }}
        onSave={handleSaveDrawer}
      />

      <ExportWorkflowModal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        workflow={{ id, slug, name, description, steps }}
      />

      <ModalDialog
        open={notifOpen}
        onClose={() => setNotifOpen(false)}
        title="Default Workflow Notifications"
        maxWidthClass="max-w-lg"
      >
        <div className="space-y-4">
          <p className="text-xs text-gray-500 dark:text-gray-400">
            Batches and standalone Tasks launched from this workflow inherit these destinations by default (can be overridden per run).
          </p>
          <NotificationPicker
            mode="workflow"
            value={defaultNotifications}
            onChange={setDefaultNotifications}
          />
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setNotifOpen(false)}
              className="rounded-lg border border-gray-200 px-4 py-2 text-xs font-semibold dark:border-gray-800 cursor-pointer"
            >
              Close
            </button>
            <button
              type="button"
              onClick={async () => {
                const res = await fetch(`/api/v1/workflows/${id}`, {
                  method: "PUT",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ defaultNotifications }),
                });
                if (res.ok) {
                  showToast("Default notifications saved", "success");
                  setNotifOpen(false);
                } else {
                  showToast("Failed to save notifications", "error");
                }
              }}
              className="rounded-lg bg-brand-500 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-600 cursor-pointer"
            >
              Save Defaults
            </button>
          </div>
        </div>
      </ModalDialog>

      <ToastContainer toasts={toasts} />
    </div>
  );
}
