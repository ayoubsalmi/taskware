import os from "node:os";
import { requireAuth } from "@/lib/auth";
import { ok } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireAuth(request, { requiredScope: "admin" });
  if (!auth.authorized) return auth.response!;

  const cpus = os.cpus();
  const load = os.loadavg();
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const usedMem = totalMem - freeMem;

  return ok({
    uptimeSec: Math.round(os.uptime()),
    cpu: {
      cores: cpus.length,
      usagePercent: Math.min(100, Math.round((load[0] / Math.max(1, cpus.length)) * 100)),
      loadAvg: load.map((n) => Number(n.toFixed(2))),
    },
    ram: {
      totalGB: (totalMem / 1024 ** 3).toFixed(1),
      usedGB: (usedMem / 1024 ** 3).toFixed(1),
      usagePercent: Math.round((usedMem / totalMem) * 100),
    },
    ssrfProtectionEnabled: process.env.ALLOW_PRIVATE_NETWORKS === "false",
    payloadRetentionHours: Number(process.env.PAYLOAD_RETENTION_HOURS || 48),
  });
}
