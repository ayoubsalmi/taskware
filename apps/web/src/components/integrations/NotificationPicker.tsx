"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";

export interface NotificationBindingDraft {
  integrationId: string;
  events: string[];
}

interface IntegrationOption {
  id: string;
  name: string;
  type: "slack" | "discord" | "webhook";
  defaultEvents: string[];
  isActive: boolean;
}

const BATCH_EVENTS = [
  "batch.completed",
  "batch.failed",
  "batch.waiting_agent",
  "batch.started",
  "batch.cancelled",
];

const WORKFLOW_EVENTS = [
  ...BATCH_EVENTS,
  "task.completed",
  "task.failed",
  "task.waiting_agent",
  "task.cancelled",
];

const TYPE_LABEL: Record<string, string> = {
  slack: "Slack",
  discord: "Discord",
  webhook: "Webhook",
};

export function NotificationPicker({
  mode,
  value,
  onChange,
}: {
  mode: "batch" | "workflow";
  value: NotificationBindingDraft[];
  onChange: (next: NotificationBindingDraft[]) => void;
}) {
  const [options, setOptions] = useState<IntegrationOption[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch("/api/v1/integrations");
        if (res.ok) {
          const json = await res.json();
          const list = ((json.data ?? json).integrations || []) as IntegrationOption[];
          setOptions(list.filter((i) => i.isActive));
        }
      } finally {
        setLoaded(true);
      }
    })();
  }, []);

  const availableEvents = mode === "workflow" ? WORKFLOW_EVENTS : BATCH_EVENTS;

  if (!loaded) {
    return <p className="text-xs text-gray-400">Loading integrations...</p>;
  }

  if (options.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-gray-300 p-3.5 text-xs text-gray-500 dark:border-gray-700 dark:text-gray-400">
        No active outbound integrations configured yet.{" "}
        <Link href="/integrations" className="font-semibold text-brand-500 hover:underline">
          Add Slack, Discord, or Webhook →
        </Link>
      </div>
    );
  }

  const toggleIntegration = (integ: IntegrationOption, checked: boolean) => {
    if (checked) {
      const defaults = integ.defaultEvents.filter((e) => availableEvents.includes(e));
      onChange([
        ...value.filter((v) => v.integrationId !== integ.id),
        { integrationId: integ.id, events: defaults.length > 0 ? defaults : [availableEvents[0]] },
      ]);
    } else {
      onChange(value.filter((v) => v.integrationId !== integ.id));
    }
  };

  const toggleEvent = (integrationId: string, ev: string) => {
    const existing = value.find((v) => v.integrationId === integrationId);
    if (!existing) return;
    const has = existing.events.includes(ev);
    const nextEvents = has
      ? existing.events.filter((e) => e !== ev)
      : [...existing.events, ev];
    if (nextEvents.length === 0) {
      onChange(value.filter((v) => v.integrationId !== integrationId));
    } else {
      onChange(
        value.map((v) => (v.integrationId === integrationId ? { ...v, events: nextEvents } : v))
      );
    }
  };

  return (
    <div className="space-y-2.5">
      {options.map((integ) => {
        const binding = value.find((v) => v.integrationId === integ.id);
        const enabled = Boolean(binding);
        return (
          <div
            key={integ.id}
            className={`rounded-xl border p-3 transition ${
              enabled
                ? "border-brand-500/40 bg-brand-500/5"
                : "border-gray-200 dark:border-gray-800"
            }`}
          >
            <label className="flex cursor-pointer items-center justify-between gap-2">
              <span className="flex items-center gap-2.5 text-sm font-medium">
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={(e) => toggleIntegration(integ, e.target.checked)}
                  className="h-4 w-4 rounded accent-violet-600"
                />
                <span>{integ.name}</span>
              </span>
              <span className="rounded-md border border-gray-200 bg-white px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-gray-500 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-400">
                {TYPE_LABEL[integ.type] || integ.type}
              </span>
            </label>

            {enabled && binding && (
              <div className="mt-2.5 flex flex-wrap gap-1.5 pl-6">
                {availableEvents.map((ev) => {
                  const active = binding.events.includes(ev);
                  return (
                    <button
                      key={ev}
                      type="button"
                      onClick={() => toggleEvent(integ.id, ev)}
                      className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold transition cursor-pointer ${
                        active
                          ? "border-brand-500 bg-brand-500/15 text-brand-600 dark:text-brand-300"
                          : "border-gray-200 text-gray-500 hover:border-gray-300 dark:border-gray-700 dark:text-gray-400"
                      }`}
                    >
                      {ev}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
