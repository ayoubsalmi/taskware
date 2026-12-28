/**
 * A lightweight, zero-dependency cron parser utility to calculate
 * the next run time from standard 5-field cron expressions.
 */
export function getNextRunDate(cronExpression: string, fromDate: Date = new Date()): Date {
  const parts = cronExpression.trim().split(/\s+/);
  if (parts.length !== 5) {
    throw new Error("Invalid cron expression. Standard 5-field format required.");
  }

  const [minPattern, hourPattern, domPattern, monthPattern, dowPattern] = parts;

  function matchesPattern(val: number, pattern: string): boolean {
    if (pattern === "*") return true;

    if (pattern.startsWith("*/")) {
      const step = parseInt(pattern.slice(2), 10);
      return !Number.isNaN(step) && step > 0 && val % step === 0;
    }

    if (pattern.includes(",")) {
      return pattern.split(",").some((sub) => matchesPattern(val, sub));
    }

    if (pattern.includes("-")) {
      const [start, end] = pattern.split("-").map(Number);
      return !Number.isNaN(start) && !Number.isNaN(end) && val >= start && val <= end;
    }

    return parseInt(pattern, 10) === val;
  }

  const candidate = new Date(fromDate.getTime());
  candidate.setSeconds(0, 0);
  candidate.setMinutes(candidate.getMinutes() + 1);

  for (let i = 0; i < 525600; i++) {
    const min = candidate.getMinutes();
    const hour = candidate.getHours();
    const dom = candidate.getDate();
    const month = candidate.getMonth() + 1;
    const dow = candidate.getDay();

    const matchesMin = matchesPattern(min, minPattern);
    const matchesHour = matchesPattern(hour, hourPattern);
    const matchesDom = matchesPattern(dom, domPattern);
    const matchesMonth = matchesPattern(month, monthPattern);
    const cleanDowPattern = dowPattern.replace(/7/g, "0");
    const matchesDow = matchesPattern(dow, cleanDowPattern);

    if (matchesMin && matchesHour && matchesDom && matchesMonth && matchesDow) {
      return candidate;
    }

    candidate.setMinutes(candidate.getMinutes() + 1);
  }

  throw new Error("Unable to determine next run date within 1 year.");
}

export function getNextRuns(
  cronExpression: string,
  count: number = 3,
  fromDate: Date = new Date()
): Date[] {
  const runs: Date[] = [];
  let currentFrom = fromDate;
  for (let i = 0; i < count; i++) {
    try {
      const next = getNextRunDate(cronExpression, currentFrom);
      runs.push(next);
      currentFrom = next;
    } catch {
      break;
    }
  }
  return runs;
}

export function isValidCron(cronExpression: string): boolean {
  try {
    getNextRunDate(cronExpression);
    return true;
  } catch {
    return false;
  }
}
