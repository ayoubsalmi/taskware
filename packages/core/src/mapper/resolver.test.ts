import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { resolveStepRequest, resolveTemplate, type MapperContext } from "./resolver.js";

const baseCtx: MapperContext = {
  input: { model: "alpha", limit: 25, query: "hello world" },
  prev: {
    organic: [
      { link: "https://a.example/1", title: "One" },
      { link: "https://b.example/2", title: "Two" },
    ],
  },
  steps: {
    search: {
      output: {
        items: [{ id: 10, url: "https://x.example" }, { id: 20, url: "https://y.example" }],
      },
      httpStatus: 200,
    },
  },
  secrets: {
    API_KEY: "super-secret-value-1234",
  },
  meta: {
    taskId: "task-1",
    batchId: null,
    workflowId: "wf-1",
    attempt: 1,
  },
};

describe("mapper/resolver", () => {
  it("preserves native types for exact single placeholders", () => {
    const { value } = resolveTemplate(
      {
        limit: "{{input.limit}}",
        urls: "{{prev.organic[].link}}",
        firstId: "{{steps.search.output.items[0].id}}",
        missingFallback: "{{input.vertical ?? 'general'}}",
        boolFallback: "{{input.forcePass ?? false}}",
      },
      baseCtx
    );
    assert.deepEqual(value, {
      limit: 25,
      urls: ["https://a.example/1", "https://b.example/2"],
      firstId: 10,
      missingFallback: "general",
      boolFallback: false,
    });
  });

  it("applies pipes and string interpolation", () => {
    const { value } = resolveTemplate(
      "https://api.example.com/search?q={{input.query | urlencode}}&urls={{prev.organic[].link | join(',')}}",
      baseCtx
    );
    assert.equal(
      value,
      "https://api.example.com/search?q=hello%20world&urls=https://a.example/1,https://b.example/2"
    );
  });

  it("redacts secrets from requestSnapshot while preserving them in live headers", () => {
    const resolved = resolveStepRequest(
      {
        method: "POST",
        urlTemplate: "https://api.example.com/run",
        headersTemplate: { Authorization: "Bearer {{secrets.API_KEY}}" },
        mappingMode: "passthrough",
      },
      baseCtx
    );
    assert.equal(resolved.headers.Authorization, "Bearer super-secret-value-1234");
    assert.equal(resolved.redactedSnapshot.headers.Authorization, "Bearer [REDACTED]");
    assert.deepEqual(resolved.body, baseCtx.prev);
  });
});
