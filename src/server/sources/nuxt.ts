/**
 * Reads the `window.__NUXT__=(function(a,b,…){…}(v1,v2,…))` state that Nuxt embeds
 * in server-rendered pages — without executing it. Only literals, parameter
 * references, `x.k=…;` assignments and a final `return …` are understood;
 * anything else (calls, operators) is a parse error.
 */

const IDENT = /[A-Za-z_$][\w$]*/y;
const NUMBER = /-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;
const ARRAY_N = /Array\((\d+)\)/y;

type Env = Map<string, unknown>;

const SIMPLE_ESCAPES: Record<string, string> = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v', '0': '\0' };

function unescapeJs(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i]!;
    if (c !== '\\') {
      out += c;
      continue;
    }
    const n = raw[++i] ?? '';
    if (n === 'u') {
      out += String.fromCharCode(parseInt(raw.slice(i + 1, i + 5), 16));
      i += 4;
    } else if (n === 'x') {
      out += String.fromCharCode(parseInt(raw.slice(i + 1, i + 3), 16));
      i += 2;
    } else out += SIMPLE_ESCAPES[n] ?? n;
  }
  return out;
}

class Parser {
  p = 0;
  constructor(private readonly t: string, private readonly env: Env) {}

  private fail(msg: string): never {
    throw new Error(`nuxt parse: ${msg} at ${this.p}: ${this.t.slice(this.p, this.p + 60)}`);
  }

  ws(): void {
    while (this.p < this.t.length && /\s/.test(this.t[this.p]!)) this.p++;
  }

  peek(): string {
    this.ws();
    return this.t[this.p] ?? '';
  }

  startsWith(s: string): boolean {
    this.ws();
    return this.t.startsWith(s, this.p);
  }

  eat(s: string): void {
    if (!this.startsWith(s)) this.fail(`expected ${JSON.stringify(s)}`);
    this.p += s.length;
  }

  ident(): string {
    this.ws();
    IDENT.lastIndex = this.p;
    const m = IDENT.exec(this.t);
    if (!m) this.fail('expected identifier');
    this.p = IDENT.lastIndex;
    return m[0];
  }

  number(): number {
    this.ws();
    NUMBER.lastIndex = this.p;
    const m = NUMBER.exec(this.t);
    if (!m) this.fail('expected number');
    this.p = NUMBER.lastIndex;
    return Number(m[0]);
  }

  string(): string {
    this.ws();
    const q = this.t[this.p];
    if (q !== '"' && q !== "'") this.fail('expected string');
    let i = this.p + 1;
    while (i < this.t.length && this.t[i] !== q) i += this.t[i] === '\\' ? 2 : 1;
    if (i >= this.t.length) this.fail('unterminated string');
    const raw = this.t.slice(this.p + 1, i);
    this.p = i + 1;
    return unescapeJs(raw);
  }

  value(): unknown {
    const c = this.peek();
    if (c === '"' || c === "'") return this.string();
    if (c === '{') return this.object();
    if (c === '[') return this.array();
    if (c === '-' || c === '.' || /\d/.test(c)) return this.number();
    ARRAY_N.lastIndex = this.p;
    const arr = ARRAY_N.exec(this.t);
    if (arr) {
      this.p = ARRAY_N.lastIndex;
      return new Array<unknown>(Number(arr[1])).fill(null);
    }
    if (this.startsWith('void 0')) {
      this.p += 6;
      return null;
    }
    const name = this.ident();
    if (name === 'true') return true;
    if (name === 'false') return false;
    if (name === 'null' || name === 'undefined') return null;
    if (!this.env.has(name)) this.fail(`unknown identifier ${name}`);
    if (this.peek() === '(') this.fail('calls are not allowed');
    return this.env.get(name);
  }

  object(): Record<string, unknown> {
    this.eat('{');
    const o: Record<string, unknown> = {};
    while (this.peek() !== '}') {
      const c = this.peek();
      const key = c === '"' || c === "'" ? this.string() : /\d/.test(c) ? String(this.number()) : this.ident();
      this.eat(':');
      o[key] = this.value();
      if (this.peek() === ',') this.eat(',');
      else if (this.peek() !== '}') this.fail('expected , or }');
    }
    this.eat('}');
    return o;
  }

  array(): unknown[] {
    this.eat('[');
    const a: unknown[] = [];
    while (this.peek() !== ']') {
      a.push(this.value());
      if (this.peek() === ',') this.eat(',');
      else if (this.peek() !== ']') this.fail('expected , or ]');
    }
    this.eat(']');
    return a;
  }

  /** `x.k=v;`, `x["k"]=v;`, `x[0]=v;` */
  assignment(): void {
    const name = this.ident();
    if (!this.env.has(name)) this.fail(`unknown identifier ${name}`);
    let target = this.env.get(name);
    const keys: Array<string | number> = [];
    for (;;) {
      const c = this.peek();
      if (c === '.') {
        this.eat('.');
        keys.push(this.ident());
      } else if (c === '[') {
        this.eat('[');
        const k = this.peek();
        keys.push(k === '"' || k === "'" ? this.string() : this.number());
        this.eat(']');
      } else break;
    }
    if (keys.length === 0) this.fail('expected property assignment');
    this.eat('=');
    const v = this.value();
    if (this.peek() === ';') this.eat(';');
    for (const k of keys.slice(0, -1)) target = (target as Record<string | number, unknown>)[k];
    if (target === null || typeof target !== 'object') this.fail('assignment to non-object');
    (target as Record<string | number, unknown>)[keys[keys.length - 1]!] = v;
  }
}

export function parseNuxtState(html: string): unknown {
  const marker = 'window.__NUXT__=';
  const start = html.indexOf(marker);
  if (start < 0) throw new Error('no window.__NUXT__ state in page');
  const end = html.indexOf('</script>', start);
  const code = html.slice(start + marker.length, end < 0 ? undefined : end);

  const head = new Parser(code, new Map());
  head.eat('(');
  head.eat('function');
  head.eat('(');
  const params: string[] = [];
  while (head.peek() !== ')') {
    params.push(head.ident());
    if (head.peek() === ',') head.eat(',');
  }
  head.eat(')');
  head.eat('{');
  const bodyStart = head.p;

  // Argument values come after the body, so read them first.
  const env: Env = new Map();
  const body = new Parser(code, env);
  body.p = bodyStart;
  const argsStart = findArgsStart(code, bodyStart);
  const args = new Parser(code, new Map());
  args.p = argsStart;
  args.eat('(');
  const values: unknown[] = [];
  while (args.peek() !== ')') {
    values.push(args.value());
    if (args.peek() === ',') args.eat(',');
  }
  params.forEach((name, i) => env.set(name, i < values.length ? values[i] : null));

  for (;;) {
    if (body.startsWith('return')) {
      body.p += 'return'.length;
      return body.value();
    }
    body.assignment();
  }
}

/** Index of the `(` that opens the argument list, skipping strings while matching braces. */
function findArgsStart(code: string, bodyStart: number): number {
  let depth = 1;
  let i = bodyStart;
  while (i < code.length && depth > 0) {
    const c = code[i]!;
    if (c === '"' || c === "'") {
      i++;
      while (i < code.length && code[i] !== c) i += code[i] === '\\' ? 2 : 1;
    } else if (c === '{') depth++;
    else if (c === '}') depth--;
    i++;
  }
  while (i < code.length && /\s/.test(code[i]!)) i++;
  if (code[i] !== '(') throw new Error('nuxt parse: argument list not found');
  return i;
}
