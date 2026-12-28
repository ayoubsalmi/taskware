import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { getNextRunDate, getNextRuns, isValidCron } from "./cron.js";

describe("utils/cron", () => {
  it("validates 5-field cron expressions", () => {
    assert.equal(isValidCron("0 */6 * * *"), true);
    assert.equal(isValidCron("*/15 * * * 1-5"), true);
    assert.equal(isValidCron("not a cron"), false);
    assert.equal(isValidCron("0 0 * *"), false);
  });

  it("computes sequential next run dates", () => {
    const base = new Date("2026-01-01T00:00:00.000Z");
    const next = getNextRunDate("0 * * * *", base);
    assert.equal(next.toISOString(), "2026-01-01T01:00:00.000Z");

    const runs = getNextRuns("*/30 * * * *", 3, base);
    assert.equal(runs.length, 3);
    assert.equal(runs[0].toISOString(), "2026-01-01T00:30:00.000Z");
    assert.equal(runs[1].toISOString(), "2026-01-01T01:00:00.000Z");
    assert.equal(runs[2].toISOString(), "2026-01-01T01:30:00.000Z");
  });
});
