import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { evaluateCondition } from "./condition.js";
import { resolveEffectiveDeps, validateWorkflowDag } from "./graph.js";
import { parseWorkflowYaml, serializeWorkflowToYaml } from "../workflows/yaml.js";
import type { MapperContext } from "../mapper/resolver.js";

describe("dag/graph & condition & yaml", () => {
  it("resolves linear vs explicit DAG dependencies", () => {
    const linear = resolveEffectiveDeps([
      { stepKey: "a", orderIndex: 1, dependsOn: null },
      { stepKey: "b", orderIndex: 2, dependsOn: null },
    ]);
    assert.deepEqual(linear.get("a"), []);
    assert.deepEqual(linear.get("b"), ["a"]);

    const dag = resolveEffectiveDeps([
      { stepKey: "r1", orderIndex: 1, dependsOn: [] },
      { stepKey: "r2", orderIndex: 2, dependsOn: [] },
      { stepKey: "join", orderIndex: 3, dependsOn: ["r1", "r2"] },
    ]);
    assert.deepEqual(dag.get("r1"), []);
    assert.deepEqual(dag.get("r2"), []);
    assert.deepEqual(dag.get("join"), ["r1", "r2"]);
  });

  it("rejects DAG cycles and unknown dependsOn keys", () => {
    assert.throws(() =>
      validateWorkflowDag([
        { stepKey: "a", dependsOn: ["b"] },
        { stepKey: "b", dependsOn: ["a"] },
      ])
    );
    assert.throws(() =>
      validateWorkflowDag([{ stepKey: "a", dependsOn: ["missing"] }])
    );
  });

  it("evaluates safe runIf conditions", () => {
    const ctx: MapperContext = {
      input: { env: "prod", force: false },
      prev: {},
      steps: { audit: { output: { score: 85 }, httpStatus: 200 } },
      secrets: {},
      meta: { taskId: "t", batchId: null, workflowId: "w", attempt: 1 },
    };

    assert.equal(evaluateCondition("{{steps.audit.output.score}} >= 80", ctx), true);
    assert.equal(evaluateCondition("{{steps.audit.output.score}} < 80", ctx), false);
    assert.equal(
      evaluateCondition('{{input.env}} == "prod" && !{{input.force}}', ctx),
      true
    );
    assert.equal(
      evaluateCondition("({{steps.audit.output.score}} > 90) || {{input.force}}", ctx),
      false
    );
  });

  it("round-trips workflow YAML with DAG fields", () => {
    const yaml = `
slug: demo-dag
name: Demo DAG
steps:
  - stepKey: a
    name: Step A
    dependsOn: []
    request:
      method: GET
      url: https://example.com/a
  - stepKey: b
    name: Step B
    dependsOn: [a]
    runIf: "{{steps.a.output.score}} >= 80"
    executorType: agent
    instructions: Analyze A
`;
    const parsed = parseWorkflowYaml(yaml);
    assert.equal(parsed.steps.length, 2);
    assert.deepEqual(parsed.steps[1].dependsOn, ["a"]);
    const reserialized = serializeWorkflowToYaml(parsed);
    assert.ok(reserialized.includes("dependsOn:"));
    assert.ok(reserialized.includes("runIf:"));
  });
});
