import type { Signals } from "../audio/SignalSource";
import type { Performer } from "../perform/performer";

export const MAX_EXPRESSION_LENGTH = 512;
export const MAX_EXPRESSION_DEPTH = 32;
const MAX_TOKENS = 256;
export const EXPRESSION_SIGNALS = ["bass", "mid", "treble", "level", "beat", "beatPhase", "kick", "snare", "hat", "brightness", "flux", "bpm", "bpmConfidence", "time"] as const;
type SignalName = typeof EXPRESSION_SIGNALS[number] | "x" | "y" | "rad" | "ang";
type Operator = "+" | "-" | "*" | "/" | "%" | "^" | "**" | "<" | "<=" | ">" | ">=" | "==" | "!=" | "&&" | "||";
type Unary = "+" | "-" | "!";
type FunctionName = "sin" | "cos" | "tan" | "asin" | "acos" | "atan" | "atan2" | "log" | "log10" | "abs" | "min" | "max" | "clamp" | "mix" | "step" | "smoothstep" | "floor" | "fract" | "noise" | "pulse";
export type ExpressionNode =
  | { type: "number"; value: number }
  | { type: "signal"; name: SignalName }
  | { type: "unary"; op: Unary; value: ExpressionNode }
  | { type: "binary"; op: Operator; left: ExpressionNode; right: ExpressionNode }
  | { type: "conditional"; condition: ExpressionNode; yes: ExpressionNode; no: ExpressionNode }
  | { type: "call"; name: FunctionName; args: ExpressionNode[] };
type Token = { kind: "number" | "name" | "symbol" | "end"; text: string; pos: number };
type Built = { node: ExpressionNode; depth: number };
export type Expression = (signals: Readonly<Signals>, time: number) => number;

const functions: Record<FunctionName, readonly [number, number]> = {
  sin: [1, 1], cos: [1, 1], tan: [1, 1], asin: [1, 1], acos: [1, 1], atan: [1, 1], atan2: [2, 2], log: [1, 1], log10: [1, 1], abs: [1, 1], floor: [1, 1], fract: [1, 1], noise: [1, 1],
  min: [2, 16], max: [2, 16], clamp: [3, 3], mix: [3, 3], step: [2, 2], smoothstep: [3, 3], pulse: [2, 2],
};
const precedence: Partial<Record<Operator, number>> = { "||": 1, "&&": 2, "==": 3, "!=": 3, "<": 4, "<=": 4, ">": 4, ">=": 4, "+": 5, "-": 5, "*": 6, "/": 6, "%": 6, "^": 7, "**": 7 };

function tokenize(source: string): Token[] {
  if (source.length > MAX_EXPRESSION_LENGTH) throw new Error(`Expression exceeds ${MAX_EXPRESSION_LENGTH} characters`);
  const result: Token[] = []; let pos = 0;
  while (pos < source.length) {
    if (/\s/.test(source[pos])) { pos++; continue; }
    const remaining = source.slice(pos);
    const number = /^(?:(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)/.exec(remaining);
    const name = /^[A-Za-z_][A-Za-z_0-9]*/.exec(remaining);
    const symbol = /^(?:\*\*|<=|>=|==|!=|&&|\|\||[+\-*/%^<>()?:,!])/.exec(remaining);
    const found = number ?? name ?? symbol;
    if (!found) throw new Error(`Unexpected character at ${pos + 1}`);
    result.push({ kind: number ? "number" : name ? "name" : "symbol", text: found[0], pos });
    if (result.length > MAX_TOKENS) throw new Error("Expression has too many tokens");
    pos += found[0].length;
  }
  result.push({ kind: "end", text: "", pos });
  return result;
}

/** Produces a data-only AST suitable for later importers. No identifier accesses an object property. */
export function parseExpression(source: string, pixel = false): ExpressionNode {
  const tokens = tokenize(source); let index = 0;
  const peek = () => tokens[index];
  const take = () => tokens[index++];
  function requireSymbol(text: string) { if (peek().text !== text) throw new Error(`Expected '${text}' at ${peek().pos + 1}`); take(); }
  function node(value: ExpressionNode, ...children: Built[]): Built {
    const depth = 1 + Math.max(0, ...children.map(c => c.depth));
    if (depth > MAX_EXPRESSION_DEPTH) throw new Error(`Expression exceeds depth ${MAX_EXPRESSION_DEPTH}`);
    return { node: value, depth };
  }
  function parse(min: number, nesting: number): Built {
    if (nesting > MAX_EXPRESSION_DEPTH) throw new Error(`Expression exceeds depth ${MAX_EXPRESSION_DEPTH}`);
    const token = take(); let left: Built;
    if (token.kind === "number") {
      const value = Number(token.text); if (!Number.isFinite(value)) throw new Error(`Invalid number at ${token.pos + 1}`);
      left = node({ type: "number", value });
    } else if (token.text === "(" && token.kind === "symbol") {
      left = parse(0, nesting + 1); requireSymbol(")");
    } else if (token.kind === "symbol" && (token.text === "+" || token.text === "-" || token.text === "!")) {
      const value = parse(7, nesting + 1); left = node({ type: "unary", op: token.text, value: value.node }, value);
    } else if (token.kind === "name") {
      if (token.text === "constructor" || token.text === "__proto__") throw new Error(`Forbidden identifier '${token.text}'`);
      if (peek().text === "(") {
        if (!Object.hasOwn(functions, token.text)) throw new Error(`Unknown function '${token.text}'`);
        take(); const args: Built[] = [];
        if (peek().text !== ")") {
          do { args.push(parse(0, nesting + 1)); if (peek().text !== ",") break; take(); } while (true);
        }
        requireSymbol(")");
        const name = token.text as FunctionName, [minArgs, maxArgs] = functions[name];
        if (args.length < minArgs || args.length > maxArgs) throw new Error(`${name} expects ${minArgs === maxArgs ? minArgs : `${minArgs}–${maxArgs}`} arguments`);
        left = node({ type: "call", name, args: args.map(a => a.node) }, ...args);
      } else {
        if (!(EXPRESSION_SIGNALS as readonly string[]).includes(token.text) && !(pixel && ["x", "y", "rad", "ang"].includes(token.text))) throw new Error(`Unknown identifier '${token.text}'`);
        left = node({ type: "signal", name: token.text as SignalName });
      }
    } else throw new Error(`Expected an expression at ${token.pos + 1}`);
    while (true) {
      if (peek().text === "?" && min <= 0) {
        take(); const yes = parse(0, nesting + 1); requireSymbol(":"); const no = parse(0, nesting + 1);
        left = node({ type: "conditional", condition: left.node, yes: yes.node, no: no.node }, left, yes, no); continue;
      }
      const op = peek().text as Operator, priority = Object.hasOwn(precedence, op) ? precedence[op] : undefined;
      if (priority === undefined || priority < min) break;
      take(); const right = parse(priority + (op === "^" || op === "**" ? 0 : 1), nesting + 1);
      left = node({ type: "binary", op, left: left.node, right: right.node }, left, right);
    }
    return left;
  }
  const result = parse(0, 0);
  if (peek().kind !== "end") throw new Error(`Unexpected '${peek().text}' at ${peek().pos + 1}`);
  return result.node;
}

/** Compiles trusted AST nodes to fixed closures, without creating code or allocating during a frame. */
function compileNode(node: ExpressionNode): Expression {
  if (node.type === "number") { const n = node.value; return () => n; }
  if (node.type === "signal") {
    if (node.name === "time") return (_signals, time) => time;
    const name = node.name; return signals => (signals as Readonly<Signals> & Record<Exclude<SignalName, typeof EXPRESSION_SIGNALS[number]>, number>)[name];
  }
  if (node.type === "unary") {
    const value = compileNode(node.value);
    if (node.op === "-") return (s, t) => -value(s, t);
    if (node.op === "!") return (s, t) => value(s, t) ? 0 : 1;
    return value;
  }
  if (node.type === "conditional") {
    const condition = compileNode(node.condition), yes = compileNode(node.yes), no = compileNode(node.no);
    return (s, t) => condition(s, t) ? yes(s, t) : no(s, t);
  }
  if (node.type === "binary") {
    const a = compileNode(node.left), b = compileNode(node.right);
    switch (node.op) {
      case "+": return (s, t) => a(s, t) + b(s, t);
      case "-": return (s, t) => a(s, t) - b(s, t);
      case "*": return (s, t) => a(s, t) * b(s, t);
      case "/": return (s, t) => a(s, t) / b(s, t);
      case "%": return (s, t) => a(s, t) % b(s, t);
      case "^": case "**": return (s, t) => Math.pow(a(s, t), b(s, t));
      case "<": return (s, t) => a(s, t) < b(s, t) ? 1 : 0;
      case "<=": return (s, t) => a(s, t) <= b(s, t) ? 1 : 0;
      case ">": return (s, t) => a(s, t) > b(s, t) ? 1 : 0;
      case ">=": return (s, t) => a(s, t) >= b(s, t) ? 1 : 0;
      case "==": return (s, t) => a(s, t) === b(s, t) ? 1 : 0;
      case "!=": return (s, t) => a(s, t) !== b(s, t) ? 1 : 0;
      case "&&": return (s, t) => a(s, t) && b(s, t) ? 1 : 0;
      case "||": return (s, t) => a(s, t) || b(s, t) ? 1 : 0;
    }
  }
  const args = node.args.map(compileNode), a = args[0], b = args[1], c = args[2];
  switch (node.name) {
    case "sin": return (s, t) => Math.sin(a(s, t));
    case "cos": return (s, t) => Math.cos(a(s, t));
    case "tan": return (s, t) => Math.tan(a(s, t));
    case "asin": return (s, t) => Math.asin(a(s, t));
    case "acos": return (s, t) => Math.acos(a(s, t));
    case "atan": return (s, t) => Math.atan(a(s, t));
    case "atan2": return (s, t) => Math.atan2(a(s, t), b(s, t));
    case "log": return (s, t) => Math.log(a(s, t));
    case "log10": return (s, t) => Math.log10(a(s, t));
    case "abs": return (s, t) => Math.abs(a(s, t));
    case "floor": return (s, t) => Math.floor(a(s, t));
    case "fract": return (s, t) => { const x = a(s, t); return x - Math.floor(x); };
    case "noise": return (s, t) => { const x = Math.sin(a(s, t) * 12.9898) * 43758.5453; return x - Math.floor(x); };
    case "min": return (s, t) => { let x = Infinity; for (let i = 0; i < args.length; i++) x = Math.min(x, args[i](s, t)); return x; };
    case "max": return (s, t) => { let x = -Infinity; for (let i = 0; i < args.length; i++) x = Math.max(x, args[i](s, t)); return x; };
    case "clamp": return (s, t) => Math.max(b(s, t), Math.min(c(s, t), a(s, t)));
    case "mix": return (s, t) => { const x = a(s, t); return x + (b(s, t) - x) * c(s, t); };
    case "step": return (s, t) => b(s, t) < a(s, t) ? 0 : 1;
    case "smoothstep": return (s, t) => { const lo = a(s, t), hi = b(s, t), x = Math.max(0, Math.min(1, (c(s, t) - lo) / (hi - lo))); return x * x * (3 - 2 * x); };
    case "pulse": return (s, t) => { const phase = a(s, t), width = Math.max(0, Math.min(1, b(s, t))); return phase - Math.floor(phase) < width ? 1 : 0; };
  }
}
export function compileExpression(source: string): Expression { return compileNode(parseExpression(source)); }
export function compileWarpExpression(source: string): Expression { return compileNode(parseExpression(source, true)); }

/** Keep the final output limiter active for every expression-driven parameter. */
export function protectExpressionOutput(links: readonly { source: string }[], performer: Pick<Performer, "protect">): void {
  for (let i = 0; i < links.length; i++) if (links[i].source === "expression") { performer.protect(); return; }
}
