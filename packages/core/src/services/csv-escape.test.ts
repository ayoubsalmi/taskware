import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { escapeCsvCell } from "./batches.js";

describe("services/batches escapeCsvCell", () => {
  it("neutralizes spreadsheet formula prefixes", () => {
    assert.equal(escapeCsvCell("=CMD()"), "'=CMD()");
    assert.equal(escapeCsvCell("+1+1"), "'+1+1");
    assert.equal(escapeCsvCell("-2"), "'-2");
    assert.equal(escapeCsvCell("@SUM(A1)"), "'@SUM(A1)");
  });

  it("leaves normal strings and numbers intact", () => {
    assert.equal(escapeCsvCell("alpha"), "alpha");
    assert.equal(escapeCsvCell(42), "42");
    assert.equal(escapeCsvCell(null), "");
  });
});
