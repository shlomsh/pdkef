import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { isEntry } from './is-entry.mjs';

// DEBT-27: zero tolerance for "every catch that discards its error must report
// it or say why" (.claude/rules/tools-and-shell.md, docs/debt-17-catch-triage.md).
// A finding is a `catch` clause, a function passed to `.catch(...)` or as the
// second argument of `.then(...)`, or a named handler passed in those positions, that
//   (a) has no top-level `throw` statement in its body (a conditional rethrow
//       still swallows in the other branch),
//   (b) calls no `reportError` / `report*Error` function outside a nested
//       function definition, and
//   (c) carries no `// expected: <why>` comment inside it or on the line
//       directly above the `catch` keyword / `.catch(` / `.then(` call. On that
//       line above, `// oxlint-disable-next-line landmines/no-silent-catch -- <why losing it is fine>`
//       counts as the same comment (LAND-07): one reason, in landmines' syntax.
// A named handler (identifier or member expression, not an inline function) is
// fine only if its name starts with `report` and ends with `Error`, or the line
// above carries `// expected:`.
// A reason must be real: the text after `// expected:` on that line needs at
// least 4 words of 2 or more letters (so `ditto` or `x` fail).
// The walk covers src/, api/ and middleware.ts.
// Any finding fails, printed as path:line. `--list` prints them and exits 0.
//
// A second check, src/ only, also zero tolerance: `reportError(area, X, step)` must not get
// a raw error. X fails when it is bound by `catch (X)` or is a parameter of a `.catch(...)` /
// second-argument `.then(...)` function (TypeScript lets an `any` through), or is a
// `new Error` / `new TypeError` / `new DOMException` written in place.

const __filename = fileURLToPath(import.meta.url);
const root = path.join(path.dirname(__filename), '..');

const EXPECTED_G = /\/\/\s*(?:expected:|oxlint-disable-next-line landmines\/no-silent-catch --)([^\n]*)/g;
const MIN_REASON_WORDS = 4;
/** True when `text` holds a `// expected:` comment whose reason has enough real words. */
function hasReason(text) {
  for (const m of text.matchAll(EXPECTED_G)) {
    if ((m[1].match(/\p{L}{2,}/gu) ?? []).length >= MIN_REASON_WORDS) return true;
  }
  return false;
}
const isFn = (n) => ts.isFunctionLike(n);
const isReporter = (name) => name === 'reportError' || /^report.*Error$/.test(name);
const isInlineFn = (n) => ts.isArrowFunction(n) || ts.isFunctionExpression(n);

function calleeName(call) {
  const e = call.expression;
  if (ts.isIdentifier(e)) return e.text;
  if (ts.isPropertyAccessExpression(e)) return e.name.text;
  return '';
}

function inspectBody(body) {
  // A throw counts only as a direct statement of the block; a report call only
  // outside nested function definitions.
  const throws = ts.isBlock(body) && body.statements.some((s) => ts.isThrowStatement(s));
  let reports = false;
  const visit = (n) => {
    if (ts.isCallExpression(n) && isReporter(calleeName(n))) reports = true;
    ts.forEachChild(n, (c) => {
      if (!isFn(c)) visit(c);
    });
  };
  visit(body);
  return { throws, reports };
}

/** Line numbers (1-based) of every swallowed catch in `text`. */
export function findSwallowed(text, fileName = 'x.ts') {
  const sf = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true);
  const lines = text.split('\n');
  const found = [];
  const lineOf = (pos) => sf.getLineAndCharacterOfPosition(pos).line;
  const annotatedAbove = (line) => line > 0 && hasReason(lines[line - 1]);
  const flag = (line) => found.push(line + 1);
  const check = (node, keywordPos, body) => {
    const { throws, reports } = inspectBody(body);
    if (throws || reports) return;
    const line = lineOf(keywordPos);
    if (hasReason(text.slice(node.getStart(sf), node.end))) return;
    if (annotatedAbove(line)) return;
    flag(line);
  };
  const checkNamed = (arg, namePos, callPos) => {
    const name = ts.isIdentifier(arg) ? arg.text : ts.isPropertyAccessExpression(arg) ? arg.name.text : null;
    if (name === null) return;
    if (name.startsWith('report') && name.endsWith('Error')) return;
    const line = lineOf(namePos);
    if (annotatedAbove(line) || annotatedAbove(lineOf(callPos))) return;
    flag(line);
  };
  const visit = (n) => {
    if (ts.isCatchClause(n)) {
      check(n, n.getStart(sf), n.block);
    } else if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression)) {
      const method = n.expression.name.text;
      const handler = method === 'catch' ? n.arguments[0] : method === 'then' ? n.arguments[1] : undefined;
      if (handler) {
        const namePos = n.expression.name.getStart(sf);
        if (isInlineFn(handler)) check(handler, namePos, handler.body);
        else checkNamed(handler, namePos, n.getStart(sf));
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return [...new Set(found)].sort((a, b) => a - b);
}

const NAME_IT = 'name it: documentFailed / codeFailed / workFailed (src/lib/telemetry/failed.ts)';
const RAW_CLASSES = new Set(['Error', 'TypeError', 'DOMException']);

function unwrap(e) {
  while (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isNonNullExpression(e)
    || ts.isTypeAssertionExpression(e) || ts.isSatisfiesExpression(e)) e = e.expression;
  return e;
}

function isRejectionHandler(fn) {
  let node = fn;
  while (ts.isParenthesizedExpression(node.parent)) node = node.parent;
  const call = node.parent;
  if (!ts.isCallExpression(call) || !ts.isPropertyAccessExpression(call.expression)) return false;
  const method = call.expression.name.text;
  return (method === 'catch' && call.arguments[0] === node) || (method === 'then' && call.arguments[1] === node);
}

/** True when the nearest binding of `id` is a caught error: a `catch` variable or a rejection handler's parameter. */
function isCaught(id) {
  const binds = (d) => ts.isIdentifier(d.name) && d.name.text === id.text;
  for (let n = id.parent; n; n = n.parent) {
    if (ts.isCatchClause(n) && n.variableDeclaration && binds(n.variableDeclaration)) return true;
    if (isFn(n) && n.parameters.some(binds)) return isRejectionHandler(n);
    // A local of the same name hides an outer caught error.
    if (ts.isBlock(n) && n.statements.some((s) => ts.isVariableStatement(s) && s.declarationList.declarations.some(binds))) return false;
  }
  return false;
}

/** Line numbers (1-based) of every `reportError` call in `text` that is handed a raw error. */
export function findUnnamed(text, fileName = 'x.ts') {
  const sf = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true);
  const found = [];
  const visit = (n) => {
    if (ts.isCallExpression(n) && calleeName(n) === 'reportError' && n.arguments[1]) {
      const x = unwrap(n.arguments[1]);
      const raw = ts.isNewExpression(x) && ts.isIdentifier(x.expression) && RAW_CLASSES.has(x.expression.text);
      if (raw || (ts.isIdentifier(x) && isCaught(x))) found.push(sf.getLineAndCharacterOfPosition(x.getStart(sf)).line + 1);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return [...new Set(found)].sort((a, b) => a - b);
}

const SKIP_FILE = /\.(test|spec)\.[^/]*$/;
function collect(root, dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    const rel = path.relative(root, full).split(path.sep).join('/');
    if (e.isDirectory()) {
      if (e.name === 'e2e' || rel === 'src/test') continue;
      collect(root, full, out);
    } else if (/\.(ts|tsx|js|mjs)$/.test(e.name) && !SKIP_FILE.test(e.name)) {
      out.push({ full, rel });
    }
  }
  return out;
}

export function scan(base = root, find = findSwallowed) {
  const result = {};
  const files = [];
  for (const d of ['src', 'api']) {
    const dir = path.join(base, d);
    if (fs.existsSync(dir)) collect(base, dir, files);
  }
  const mw = path.join(base, 'middleware.ts');
  if (fs.existsSync(mw)) files.push({ full: mw, rel: 'middleware.ts' });
  for (const { full, rel } of files) {
    const lines = find(fs.readFileSync(full, 'utf8'), full);
    if (lines.length) result[rel] = lines;
  }
  return result;
}

export function main(argv = [], { base = root, log = console.log, err = console.error } = {}) {
  const list = argv.includes('--list');
  const out = list ? log : err;
  const report = (found, header, line, summary) => {
    const files = Object.keys(found).sort();
    const total = files.reduce((n, f) => n + found[f].length, 0);
    if (total === 0) return 0;
    if (!list) out(header);
    for (const f of files) for (const l of found[f]) out(line(f, l));
    out(`swallowed-errors: ${total} findings ${summary}in ${files.length} files`);
    return total;
  };
  const swallowed = report(
    scan(base),
    'swallowed-errors: each catch must report with reportError(area, err, step), rethrow, or carry "// expected: <why>". Findings:',
    (f, l) => `${f}:${l}`,
    '',
  );
  const unnamed = report(
    Object.fromEntries(Object.entries(scan(base, findUnnamed)).filter(([f]) => f.startsWith('src/'))),
    'swallowed-errors: reportError must get a named error, not a raw one. Findings:',
    (f, l) => `${f}:${l} ${NAME_IT}`,
    'of an unnamed error ',
  );
  if (swallowed + unnamed === 0) {
    log('swallowed-errors: PASS (0 findings)');
    return 0;
  }
  if (!list) {
    err('swallowed-errors: FAIL');
    return 1;
  }
  return 0;
}

if (isEntry(import.meta.url)) process.exitCode = main(process.argv.slice(2));
