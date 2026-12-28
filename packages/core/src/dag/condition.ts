import { resolveExpression, type MapperContext } from "../mapper/resolver.js";

type Token =
  | { type: "op"; value: "||" | "&&" | "!" | "==" | "!=" | ">=" | "<=" | ">" | "<" }
  | { type: "lparen" | "rparen" }
  | { type: "value"; value: unknown };

function tokenize(input: string, ctx: MapperContext): Token[] {
  const tokens: Token[] = [];
  let i = 0;

  while (i < input.length) {
    const ch = input[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    if (input.startsWith("{{", i)) {
      const end = input.indexOf("}}", i + 2);
      if (end === -1) throw new Error(`Unterminated placeholder in condition: "${input}"`);
      const expr = input.slice(i + 2, end).trim();
      tokens.push({ type: "value", value: resolveExpression(expr, ctx) });
      i = end + 2;
      continue;
    }

    const two = input.slice(i, i + 2);
    if (two === "||" || two === "&&" || two === "==" || two === "!=" || two === ">=" || two === "<=") {
      tokens.push({ type: "op", value: two });
      i += 2;
      continue;
    }

    if (ch === "!" || ch === ">" || ch === "<") {
      tokens.push({ type: "op", value: ch });
      i++;
      continue;
    }

    if (ch === "(") {
      tokens.push({ type: "lparen" });
      i++;
      continue;
    }
    if (ch === ")") {
      tokens.push({ type: "rparen" });
      i++;
      continue;
    }

    if (ch === '"' || ch === "'") {
      const quote = ch;
      let str = "";
      i++;
      while (i < input.length && input[i] !== quote) {
        if (input[i] === "\\" && i + 1 < input.length) {
          i++;
        }
        str += input[i++];
      }
      if (input[i] !== quote) throw new Error(`Unterminated string literal in condition: "${input}"`);
      i++;
      tokens.push({ type: "value", value: str });
      continue;
    }

    const numMatch = input.slice(i).match(/^-?\d+(\.\d+)?/);
    if (numMatch) {
      tokens.push({ type: "value", value: Number(numMatch[0]) });
      i += numMatch[0].length;
      continue;
    }

    const identMatch = input.slice(i).match(/^[a-zA-Z_][a-zA-Z0-9_.-]*/);
    if (identMatch) {
      const word = identMatch[0];
      if (word === "true") tokens.push({ type: "value", value: true });
      else if (word === "false") tokens.push({ type: "value", value: false });
      else if (word === "null") tokens.push({ type: "value", value: null });
      else tokens.push({ type: "value", value: resolveExpression(word, ctx) });
      i += word.length;
      continue;
    }

    throw new Error(`Unexpected token "${ch}" in condition: "${input}"`);
  }

  return tokens;
}

function compareValues(op: string, left: unknown, right: unknown): boolean {
  if (op === "==") return left === right;
  if (op === "!=") return left !== right;
  const ln = Number(left);
  const rn = Number(right);
  if (!Number.isNaN(ln) && !Number.isNaN(rn)) {
    if (op === ">") return ln > rn;
    if (op === ">=") return ln >= rn;
    if (op === "<") return ln < rn;
    if (op === "<=") return ln <= rn;
  }
  const ls = String(left ?? "");
  const rs = String(right ?? "");
  if (op === ">") return ls > rs;
  if (op === ">=") return ls >= rs;
  if (op === "<") return ls < rs;
  if (op === "<=") return ls <= rs;
  return false;
}

/**
 * Safely evaluates a step `runIf` expression with zero `eval`.
 * Empty/null expressions always evaluate to `true`.
 */
export function evaluateCondition(
  expr: string | null | undefined,
  ctx: MapperContext
): boolean {
  if (!expr || !expr.trim()) return true;
  const tokens = tokenize(expr.trim(), ctx);
  let pos = 0;

  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  function parseOr(): unknown {
    let left = parseAnd();
    while (peek()?.type === "op" && (peek() as { value: string }).value === "||") {
      consume();
      const right = parseAnd();
      left = Boolean(left) || Boolean(right);
    }
    return left;
  }

  function parseAnd(): unknown {
    let left = parseComparison();
    while (peek()?.type === "op" && (peek() as { value: string }).value === "&&") {
      consume();
      const right = parseComparison();
      left = Boolean(left) && Boolean(right);
    }
    return left;
  }

  function parseComparison(): unknown {
    const left = parseUnary();
    const tok = peek();
    if (
      tok?.type === "op" &&
      (tok.value === "==" ||
        tok.value === "!=" ||
        tok.value === ">=" ||
        tok.value === "<=" ||
        tok.value === ">" ||
        tok.value === "<")
    ) {
      consume();
      const right = parseUnary();
      return compareValues(tok.value, left, right);
    }
    return left;
  }

  function parseUnary(): unknown {
    const tok = peek();
    if (tok?.type === "op" && tok.value === "!") {
      consume();
      return !Boolean(parseUnary());
    }
    return parsePrimary();
  }

  function parsePrimary(): unknown {
    const tok = consume();
    if (!tok) return false;
    if (tok.type === "lparen") {
      const val = parseOr();
      if (peek()?.type === "rparen") consume();
      return val;
    }
    if (tok.type === "value") return tok.value;
    return false;
  }

  return Boolean(parseOr());
}
