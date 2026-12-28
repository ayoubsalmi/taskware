import { ValidationError } from "../validation/json-schema.js";

export interface DagStepLike {
  stepKey: string;
  orderIndex?: number;
  dependsOn?: string[] | null;
}

export function isDagWorkflow(steps: Array<{ dependsOn?: string[] | null }>): boolean {
  return steps.some((s) => Array.isArray(s.dependsOn));
}

export function resolveEffectiveDeps<T extends DagStepLike>(steps: T[]): Map<string, string[]> {
  const sorted = [...steps].sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0));
  const dagMode = isDagWorkflow(sorted);
  const map = new Map<string, string[]>();

  for (let i = 0; i < sorted.length; i++) {
    const s = sorted[i];
    if (dagMode) {
      map.set(s.stepKey, Array.isArray(s.dependsOn) ? Array.from(new Set(s.dependsOn)) : []);
    } else {
      map.set(s.stepKey, i === 0 ? [] : [sorted[i - 1].stepKey]);
    }
  }

  return map;
}

export function validateWorkflowDag(steps: DagStepLike[]): void {
  const keys = new Set<string>();
  for (const s of steps) {
    if (keys.has(s.stepKey)) {
      throw new ValidationError(`Duplicate stepKey "${s.stepKey}" in workflow.`);
    }
    keys.add(s.stepKey);
  }

  if (!isDagWorkflow(steps)) return;

  for (const s of steps) {
    for (const dep of s.dependsOn ?? []) {
      if (dep === s.stepKey) {
        throw new ValidationError(`Step "${s.stepKey}" cannot depend on itself.`);
      }
      if (!keys.has(dep)) {
        throw new ValidationError(
          `Step "${s.stepKey}" depends on unknown stepKey "${dep}".`
        );
      }
    }
  }

  const effective = resolveEffectiveDeps(steps);
  const inDegree = new Map<string, number>();
  const dependents = new Map<string, string[]>();

  for (const s of steps) {
    inDegree.set(s.stepKey, 0);
    dependents.set(s.stepKey, []);
  }

  for (const [key, deps] of effective.entries()) {
    inDegree.set(key, deps.length);
    for (const d of deps) {
      dependents.get(d)?.push(key);
    }
  }

  const queue: string[] = [];
  for (const [key, deg] of inDegree.entries()) {
    if (deg === 0) queue.push(key);
  }

  let visited = 0;
  while (queue.length > 0) {
    const cur = queue.shift()!;
    visited++;
    for (const next of dependents.get(cur) ?? []) {
      const nextDeg = (inDegree.get(next) ?? 1) - 1;
      inDegree.set(next, nextDeg);
      if (nextDeg === 0) queue.push(next);
    }
  }

  if (visited !== steps.length) {
    throw new ValidationError("Workflow DAG contains a circular dependency.");
  }
}
