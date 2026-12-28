import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  claimStepBodySchema,
  completeStepBodySchema,
  failStepBodySchema,
  flexibleStepInputSchema,
} from "./api-schemas.js";

describe("contracts/api-schemas (agent pull steps)", () => {
  it("accepts executorType=agent with empty or omitted request.url and preserves instructions", () => {
    const parsed = flexibleStepInputSchema.parse({
      stepKey: "agent_enrich",
      name: "Agent Enrich",
      executorType: "agent",
      instructions: "Analyze metadata and return { summary, score }.",
    });

    assert.equal(parsed.executorType, "agent");
    assert.equal(parsed.instructions, "Analyze metadata and return { summary, score }.");
    assert.equal(parsed.request.url, "");
  });

  it("rejects executorType=http when request.url is empty", () => {
    const res = flexibleStepInputSchema.safeParse({
      stepKey: "fetch",
      name: "Fetch",
      executorType: "http",
      request: { method: "POST", url: "" },
    });

    assert.equal(res.success, false);
  });

  it("validates claim, complete, and fail body schemas", () => {
    assert.deepEqual(
      claimStepBodySchema.parse({ workerId: "openclaw-1", leaseSeconds: 120 }),
      { workerId: "openclaw-1", leaseSeconds: 120 }
    );

    assert.deepEqual(
      completeStepBodySchema.parse({ output: { summary: "ok", score: 90 }, logs: ["done"] }),
      { output: { summary: "ok", score: 90 }, logs: ["done"] }
    );

    assert.deepEqual(failStepBodySchema.parse({ error: "timeout", retryable: true }), {
      error: "timeout",
      retryable: true,
    });
    assert.equal(failStepBodySchema.safeParse({ error: "" }).success, false);
  });
});
