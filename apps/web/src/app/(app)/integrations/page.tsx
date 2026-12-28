"use client";

import React, { useEffect, useState } from "react";
import { ModalDialog } from "@/components/ui/ModalDialog";
import { StatusBadge } from "@/components/ui/StatusBadge";

interface IntegrationRow {
  id: string;
  name: string;
  type: "slack" | "discord" | "webhook";
  configMeta: Record<string, unknown>;
  defaultEvents: string[];
  isActive: boolean;
}

interface DeliveryRow {
  id: string;
  integrationId: string;
  integrationName: string | null;
  integrationType: string | null;
  eventType: string;
  entityType: string;
  entityId: string;
  status: string;
  attempt: number;
  httpStatus: number | null;
  errorMessage: string | null;
  durationMs: number | null;
  createdAt: string;
}

const ALL_EVENTS = [
  "batch.completed",
  "batch.failed",
  "batch.waiting_agent",
  "batch.started",
  "batch.cancelled",
  "task.completed",
  "task.failed",
  "task.waiting_agent",
  "task.cancelled",
];

const PROVIDER_META = {
  slack: { label: "Slack", placeholder: "https://hooks.slack.com/services/..." },
  discord: { label: "Discord", placeholder: "https://discord.com/api/webhooks/..." },
  webhook: { label: "Signed Webhook", placeholder: "https://api.example.com/webhooks/taskware" },
} as const;

export default function IntegrationsPage() {
  const [items, setItems] = useState<IntegrationRow[]>([]);
  const [deliveries, setDeliveries] = useState<DeliveryRow[]>([]);
  const [modalOpen, setModalOpen] = useState(false);

  const [type, setType] = useState<"slack" | "discord" | "webhook">("slack");
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [channelLabel, setChannelLabel] = useState("");
  const [signingSecret, setSigningSecret] = useState("");
  const [defaultEvents, setDefaultEvents] = useState<string[]>([
    "batch.completed",
    "batch.failed",
    "task.failed",
  ]);
  const [formError, setFormError] = useState("");
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testFeedback, setTestFeedback] = useState<Record<string, string>>({});

  const load = async () => {
    const [iRes, dRes] = await Promise.all([
      fetch("/api/v1/integrations"),
      fetch("/api/v1/integrations/deliveries"),
    ]);
    if (iRes.ok) {
      const iJson = await iRes.json();
      setItems((iJson.data ?? iJson).integrations || []);
    }
    if (dRes.ok) {
      const dJson = await dRes.json();
      setDeliveries((dJson.data ?? dJson).deliveries || []);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");
    const config =
      type === "slack"
        ? { webhookUrl: url.trim(), ...(channelLabel.trim() ? { channelLabel: channelLabel.trim() } : {}) }
        : type === "discord"
          ? { webhookUrl: url.trim(), ...(channelLabel.trim() ? { username: channelLabel.trim() } : {}) }
          : { url: url.trim(), ...(signingSecret.trim() ? { signingSecret: signingSecret.trim() } : {}) };

    const res = await fetch("/api/v1/integrations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, type, config, defaultEvents, isActive: true }),
    });
    const json = await res.json();
    if (!res.ok) {
      setFormError(json.error?.message || "Failed to create integration.");
      return;
    }
    setModalOpen(false);
    setName("");
    setUrl("");
    setChannelLabel("");
    setSigningSecret("");
    await load();
  };

  const handleTest = async (id: string) => {
    setTestingId(id);
    try {
      const res = await fetch(`/api/v1/integrations/${id}/test`, { method: "POST" });
      const json = await res.json();
      const d = (json.data ?? json).delivery;
      setTestFeedback((prev) => ({
        ...prev,
        [id]:
          d?.status === "SENT"
            ? `SENT (HTTP ${d.httpStatus})`
            : `FAILED: ${d?.errorMessage || json.error?.message || "Unknown error"}`,
      }));
      await load();
    } finally {
      setTestingId(null);
    }
  };

  const toggleActive = async (item: IntegrationRow) => {
    await fetch(`/api/v1/integrations/${item.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isActive: !item.isActive }),
    });
    await load();
  };

  const remove = async (id: string) => {
    await fetch(`/api/v1/integrations/${id}`, { method: "DELETE" });
    await load();
  };

  const replay = async (deliveryId: string) => {
    await fetch(`/api/v1/integrations/deliveries/${deliveryId}/replay`, { method: "POST" });
    await load();
  };

  const toggleDefaultEvent = (ev: string) => {
    setDefaultEvents((prev) =>
      prev.includes(ev) ? prev.filter((e) => e !== ev) : [...prev, ev]
    );
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Integrations</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Configure encrypted outbound destinations (Slack, Discord, Signed Webhooks) and inspect delivery logs.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setFormError("");
            setModalOpen(true);
          }}
          className="rounded-xl bg-brand-500 px-4 py-2 text-sm font-semibold text-white transition hover:bg-brand-600 cursor-pointer"
        >
          + Add Integration
        </button>
      </div>

      {/* Destinations */}
      <div className="grid gap-4 md:grid-cols-2">
        {items.length === 0 ? (
          <div className="col-span-full rounded-2xl border border-dashed border-gray-300 bg-white p-10 text-center text-sm text-gray-500 dark:border-gray-700 dark:bg-gray-900">
            No integrations yet. Add a Slack webhook, Discord webhook, or signed HTTP endpoint to receive lifecycle events per Batch or Task.
          </div>
        ) : (
          items.map((item) => (
            <div
              key={item.id}
              className="flex flex-col justify-between gap-4 rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="font-bold">{item.name}</h2>
                      <span className="rounded-md border border-brand-500/20 bg-brand-500/10 px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-brand-600 dark:text-brand-400">
                        {item.type}
                      </span>
                    </div>
                    <p className="mt-1 font-mono text-xs text-gray-500">
                      {String(item.configMeta?.host || item.configMeta?.urlHost || "")}
                      {item.configMeta?.signed ? " · HMAC-SHA256" : ""}
                      {item.configMeta?.channelLabel ? ` · ${String(item.configMeta.channelLabel)}` : ""}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={item.isActive}
                    onClick={() => void toggleActive(item)}
                    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition cursor-pointer ${
                      item.isActive ? "bg-brand-500" : "bg-gray-300 dark:bg-gray-700"
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 rounded-full bg-white shadow-xs transition-transform ${
                        item.isActive ? "translate-x-4" : "translate-x-0"
                      }`}
                    />
                  </button>
                </div>

                <div className="mt-3 flex flex-wrap gap-1.5">
                  {item.defaultEvents.map((ev) => (
                    <span
                      key={ev}
                      className="rounded-full bg-gray-100 px-2 py-0.5 font-mono text-[10px] text-gray-600 dark:bg-white/5 dark:text-gray-400"
                    >
                      {ev}
                    </span>
                  ))}
                </div>
              </div>

              <div className="space-y-2 border-t border-gray-100 pt-3 dark:border-gray-800">
                {testFeedback[item.id] && (
                  <p
                    className={`font-mono text-[11px] ${
                      testFeedback[item.id].startsWith("SENT")
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-rose-500"
                    }`}
                  >
                    {testFeedback[item.id]}
                  </p>
                )}
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={testingId === item.id}
                    onClick={() => void handleTest(item.id)}
                    className="rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-semibold hover:bg-gray-50 disabled:opacity-50 dark:border-gray-700 dark:hover:bg-white/5 cursor-pointer"
                  >
                    {testingId === item.id ? "Sending..." : "Send Test"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void remove(item.id)}
                    className="rounded-lg border border-rose-500/30 px-3 py-1.5 text-xs font-semibold text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                  >
                    Delete
                  </button>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Recent Deliveries */}
      <section className="space-y-3">
        <h2 className="text-base font-bold">Recent Deliveries</h2>
        <div className="table-wrapper rounded-2xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900">
          <table>
            <thead className="bg-gray-50 text-left text-xs uppercase tracking-wider text-gray-500 dark:bg-gray-900">
              <tr>
                <th className="px-4 py-3">Destination</th>
                <th className="px-4 py-3">Event</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">HTTP</th>
                <th className="px-4 py-3">Error</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 text-xs dark:divide-gray-800">
              {deliveries.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-gray-500">
                    No deliveries recorded yet.
                  </td>
                </tr>
              ) : (
                deliveries.map((d) => (
                  <tr key={d.id}>
                    <td className="px-4 py-3 font-medium">
                      {d.integrationName || "Deleted"}{" "}
                      <span className="font-mono text-[10px] uppercase text-gray-400">
                        {d.integrationType}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono">{d.eventType}</td>
                    <td className="px-4 py-3">
                      <StatusBadge status={d.status === "SENT" ? "COMPLETED" : d.status} />
                    </td>
                    <td className="px-4 py-3 font-mono text-gray-500">
                      {d.httpStatus ?? "—"}
                      {d.durationMs !== null ? ` · ${d.durationMs}ms` : ""}
                    </td>
                    <td className="max-w-xs truncate px-4 py-3 text-rose-500">
                      {d.errorMessage || ""}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {d.status === "FAILED" && (
                        <button
                          type="button"
                          onClick={() => void replay(d.id)}
                          className="rounded-lg border border-gray-200 px-2.5 py-1 text-[11px] font-semibold hover:bg-gray-50 dark:border-gray-700 dark:hover:bg-white/5 cursor-pointer"
                        >
                          Replay
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <ModalDialog
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Add Outbound Integration"
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-gray-100 p-1 dark:bg-white/5">
            {(Object.keys(PROVIDER_META) as Array<keyof typeof PROVIDER_META>).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setType(k)}
                className={`rounded-lg px-3 py-2 text-xs font-semibold transition cursor-pointer ${
                  type === k
                    ? "bg-white text-gray-900 shadow-xs dark:bg-brand-500 dark:text-white"
                    : "text-gray-500 dark:text-gray-400"
                }`}
              >
                {PROVIDER_META[k].label}
              </button>
            ))}
          </div>

          <label className="block text-xs font-semibold uppercase text-gray-500">
            Name
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={type === "slack" ? "#ops-alerts" : type === "discord" ? "Discord Ops" : "Backend Webhook"}
              className="mt-1.5 w-full rounded-xl border border-gray-200 bg-transparent px-3 py-2 text-sm font-normal normal-case dark:border-gray-800"
            />
          </label>

          <label className="block text-xs font-semibold uppercase text-gray-500">
            Webhook URL
            <input
              required
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder={PROVIDER_META[type].placeholder}
              className="mt-1.5 w-full rounded-xl border border-gray-200 bg-transparent px-3 py-2 font-mono text-xs font-normal normal-case dark:border-gray-800"
            />
          </label>

          {type !== "webhook" ? (
            <label className="block text-xs font-semibold uppercase text-gray-500">
              {type === "slack" ? "Channel Label (optional)" : "Bot Username (optional)"}
              <input
                value={channelLabel}
                onChange={(e) => setChannelLabel(e.target.value)}
                placeholder={type === "slack" ? "#ops-alerts" : "Taskware"}
                className="mt-1.5 w-full rounded-xl border border-gray-200 bg-transparent px-3 py-2 text-sm font-normal normal-case dark:border-gray-800"
              />
            </label>
          ) : (
            <label className="block text-xs font-semibold uppercase text-gray-500">
              Signing Secret (optional, HMAC-SHA256)
              <input
                type="password"
                value={signingSecret}
                onChange={(e) => setSigningSecret(e.target.value)}
                placeholder="whsec_..."
                className="mt-1.5 w-full rounded-xl border border-gray-200 bg-transparent px-3 py-2 font-mono text-xs font-normal normal-case dark:border-gray-800"
              />
            </label>
          )}

          <div>
            <span className="mb-1.5 block text-xs font-semibold uppercase text-gray-500">
              Default Events
            </span>
            <div className="flex flex-wrap gap-1.5">
              {ALL_EVENTS.map((ev) => (
                <button
                  key={ev}
                  type="button"
                  onClick={() => toggleDefaultEvent(ev)}
                  className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold transition cursor-pointer ${
                    defaultEvents.includes(ev)
                      ? "border-brand-500 bg-brand-500/15 text-brand-600 dark:text-brand-300"
                      : "border-gray-200 text-gray-500 dark:border-gray-700"
                  }`}
                >
                  {ev}
                </button>
              ))}
            </div>
          </div>

          {formError && <p className="text-xs text-rose-500">{formError}</p>}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-xl border border-gray-200 px-4 py-2 text-xs font-semibold dark:border-gray-800 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl bg-brand-500 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-600 cursor-pointer"
            >
              Save Integration
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
