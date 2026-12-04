/** Evaluator for the subset of GitHub Actions expressions the workflow templates use. Anything else throws. */
export type Ctx = Record<string, unknown>;

type Tok = { t: 'str' | 'id' | 'op' | 'num'; v: string };

function lex(src: string): Tok[] {
  const out: Tok[] = [];
  for (let i = 0; i < src.length;) {
    const c = src[i]!;
    if (/\s/.test(c)) i++;
    else if (c === "'") {
      let j = i + 1;
      let v = '';
      while (j < src.length) {
        if (src[j] === "'" && src[j + 1] === "'") {
          v += "'";
          j += 2;
        } else if (src[j] === "'") break;
        else v += src[j++];
      }
      out.push({ t: 'str', v });
      i = j + 1;
    } else if (/[0-9]/.test(c)) {
      const m = /^[0-9.]+/.exec(src.slice(i))![0];
      out.push({ t: 'num', v: m });
      i += m.length;
    } else if (/[A-Za-z_]/.test(c)) {
      const m = /^[A-Za-z_][\w.-]*/.exec(src.slice(i))![0];
      out.push({ t: 'id', v: m });
      i += m.length;
    } else {
      const op = ['&&', '||', '==', '!='].find((o) => src.startsWith(o, i)) ?? c;
      if (!'&|=!(),'.includes(op[0]!)) throw new Error(`unsupported expression character: ${c}`);
      out.push({ t: 'op', v: op });
      i += op.length;
    }
  }
  return out;
}

const truthy = (v: unknown): boolean =>
  !(v === '' || v === false || v === null || v === undefined || v === 0);

export interface Status {
  success: boolean;
  failure: boolean;
}

export function evaluate(expr: string, ctx: Ctx, status: Status): unknown {
  const toks = lex(expr);
  let p = 0;
  const peek = (): Tok | undefined => toks[p];
  const eat = (v: string): void => {
    if (toks[p]?.v !== v) throw new Error(`expected ${v} in: ${expr}`);
    p++;
  };
  const lookup = (path: string): unknown => {
    let cur: unknown = ctx;
    for (const part of path.split('.')) cur = (cur as Ctx | undefined)?.[part];
    return cur ?? '';
  };
  const call = (name: string, args: unknown[]): unknown => {
    switch (name) {
      case 'always':
        return true;
      case 'success':
        return status.success;
      case 'failure':
        return status.failure;
      case 'cancelled':
        return false;
      case 'fromJSON':
        return JSON.parse(String(args[0]));
      case 'contains':
        return Array.isArray(args[0])
          ? args[0].map(String).includes(String(args[1]))
          : String(args[0]).toLowerCase().includes(String(args[1]).toLowerCase());
      default:
        throw new Error(`unsupported function: ${name}`);
    }
  };
  function primary(): unknown {
    const t = toks[p++];
    if (!t) throw new Error(`unexpected end of: ${expr}`);
    if (t.t === 'str' || t.t === 'num') return t.t === 'num' ? Number(t.v) : t.v;
    if (t.v === '(') {
      const v = or();
      eat(')');
      return v;
    }
    if (t.v === '!') return !truthy(primary());
    if (t.t !== 'id') throw new Error(`unexpected ${t.v} in: ${expr}`);
    if (peek()?.v === '(') {
      p++;
      const args: unknown[] = [];
      while (peek()?.v !== ')') {
        args.push(or());
        if (peek()?.v === ',') p++;
      }
      eat(')');
      return call(t.v, args);
    }
    if (t.v === 'true' || t.v === 'false') return t.v === 'true';
    return lookup(t.v);
  }
  const eq = (): unknown => {
    let l = primary();
    while (peek()?.v === '==' || peek()?.v === '!=') {
      const op = toks[p++]!.v;
      const r = primary();
      const same = String(l).toLowerCase() === String(r).toLowerCase();
      l = op === '==' ? same : !same;
    }
    return l;
  };
  const and = (): unknown => {
    let l = eq();
    while (peek()?.v === '&&') {
      p++;
      const r = eq();
      l = truthy(l) ? r : l;
    }
    return l;
  };
  function or(): unknown {
    let l = and();
    while (peek()?.v === '||') {
      p++;
      const r = and();
      l = truthy(l) ? l : r;
    }
    return l;
  }
  const v = or();
  if (p !== toks.length) throw new Error(`trailing tokens in: ${expr}`);
  return v;
}

export { truthy };
const HAS_STATUS = /\b(always|success|failure|cancelled)\(/;

/** GitHub semantics: an `if` without a status function implicitly means `success() && (...)`. */
export function condition(expr: string | undefined, ctx: Ctx, status: Status): boolean {
  if (expr === undefined) return status.success;
  const body = expr.replace(/^\$\{\{|\}\}$/g, '').trim();
  const v = truthy(evaluate(body, ctx, status));
  return HAS_STATUS.test(body) ? v : status.success && v;
}

/** `${{ expr }}` interpolation of an env value (the templates only use a whole-value expression). */
export function interpolate(value: string, ctx: Ctx, status: Status): string {
  return value.replace(/\$\{\{([\s\S]*?)\}\}/g, (_m, e: string) =>
    String(evaluate(e.trim(), ctx, status)),
  );
}
