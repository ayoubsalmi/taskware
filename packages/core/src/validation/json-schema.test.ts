import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  extractJsonPath,
  generateSampleFromSchema,
  validateAgainstSchema,
} from "./json-schema.js";

describe("validation/json-schema", () => {
  const schema = {
    type: "object",
    required: ["item"],
    properties: {
      item: { type: "string" },
      forcePass: { type: "boolean", default: false },
    },
  };

  it("validates objects against JSON Schema and accepts empty schema", () => {
    assert.deepEqual(validateAgainstSchema({}, { anything: 123 }), { valid: true });
    assert.deepEqual(validateAgainstSchema(schema, { item: "alpha" }), { valid: true });
    const invalid = validateAgainstSchema(schema, { wrong: 1 });
    assert.equal(invalid.valid, false);
    if (!invalid.valid) {
      assert.ok(invalid.errors.length >= 1);
    }
  });

  it("generates sample objects from schema properties", () => {
    assert.deepEqual(generateSampleFromSchema(schema), {
      item: "item",
      forcePass: false,
    });
  });

  it("extracts nested output via dot/bracket path", () => {
    const data = { data: { items: [{ id: 1 }, { id: 2 }] } };
    assert.equal(extractJsonPath(data, "data.items[1].id"), 2);
    assert.deepEqual(extractJsonPath(data, null), data);
  });
});
