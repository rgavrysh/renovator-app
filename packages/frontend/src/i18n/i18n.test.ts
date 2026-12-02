/**
 * Central i18n guardrail for the reporting feature (spec X-2, task T47).
 *
 * Scope is deliberately `reports.*` only: the rest of the locale files has
 * pre-existing drift, and repo-wide parity is out of scope. Individual report
 * components also carry their own en/uk tests; this file is the central check.
 *
 * Three guarantees:
 *   1. every `reports.*` key exists in both locales with a non-empty value
 *   2. no report component hardcodes a user-facing string
 *   3. every translation key a report component references exists in en.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import en from './locales/en.json';
import uk from './locales/uk.json';

// ---------------------------------------------------------------------------
// Locale helpers
// ---------------------------------------------------------------------------

type LocaleNode = { [key: string]: LocaleNode | string | undefined };

/** Flattens a nested locale object into dotted-key -> value pairs. */
function flatten(node: LocaleNode, prefix = ''): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, value] of Object.entries(node)) {
    const dotted = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') {
      out.set(dotted, value);
    } else if (value && typeof value === 'object') {
      for (const [k, v] of flatten(value, dotted)) out.set(k, v);
    }
  }
  return out;
}

/**
 * i18next plural suffixes. English uses `_one/_other`, Ukrainian uses
 * `_one/_few/_many/_other`, so keys are compared by their base (suffix-stripped)
 * form instead of by exact name.
 */
const PLURAL_SUFFIX = /_(zero|one|two|few|many|other)$/;
const stripPlural = (key: string): string => key.replace(PLURAL_SUFFIX, '');

/** base key -> every non-empty value among its plural variants. */
function nonEmptyByBase(flat: Map<string, string>): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const [key, value] of flat) {
    const base = stripPlural(key);
    const list = out.get(base) ?? [];
    if (value.trim() !== '') list.push(value);
    out.set(base, list);
  }
  return out;
}

const enFlat = flatten(en as LocaleNode);
const ukFlat = flatten(uk as LocaleNode);

const reportsOnly = (flat: Map<string, string>): Map<string, string> =>
  new Map([...flat].filter(([key]) => key.startsWith('reports.')));

// ---------------------------------------------------------------------------
// Source scanner (TypeScript compiler API; `typescript` is a frontend dependency)
// ---------------------------------------------------------------------------

interface HardcodedFinding {
  line: number;
  kind: 'jsx-text' | 'jsx-expression-literal' | 'attribute';
  /** Attribute name for `attribute` findings. */
  attribute?: string;
  text: string;
}

/**
 * Attributes/props whose value is shown to the user (or read out by assistive
 * tech), so a natural-language literal there must come from `t()`. Everything
 * else (className, data-testid, role, type, key, to, href, id, dataKey, fill,
 * stroke, ...) is intentionally not inspected.
 */
const USER_FACING_ATTRIBUTES: ReadonlySet<string> = new Set([
  'aria-label',
  'aria-description',
  'aria-roledescription',
  'aria-valuetext',
  'aria-placeholder',
  'title',
  'placeholder',
  'alt',
  'label',
  'description',
  'name',
  'unit',
  'heading',
  'caption',
  'tooltip',
  'helperText',
  'emptyText',
  'emptyMessage',
  'message',
  'text',
  'ariaLabel',
]);

const HAS_LETTER = /\p{L}/u;

const unwrap = (node: ts.Expression): ts.Expression => {
  let current = node;
  while (
    ts.isParenthesizedExpression(current) ||
    ts.isAsExpression(current) ||
    ts.isNonNullExpression(current) ||
    ts.isSatisfiesExpression(current)
  ) {
    current = current.expression;
  }
  return current;
};

/**
 * Collects the string-literal text an expression can evaluate to directly:
 * plain literals, the static parts of template literals, both branches of a
 * ternary, and the literal operands of `&&`, `||`, `??`. Anything else
 * (identifiers, calls such as `t(...)`, property reads) contributes nothing,
 * so `{t('x')}` and `{value}` are always allowed.
 */
function literalsOf(expression: ts.Expression): string[] {
  const node = unwrap(expression);
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return [node.text];
  }
  if (ts.isTemplateExpression(node)) {
    return [node.head.text, ...node.templateSpans.map((span) => span.literal.text)];
  }
  if (ts.isConditionalExpression(node)) {
    return [...literalsOf(node.whenTrue), ...literalsOf(node.whenFalse)];
  }
  if (ts.isBinaryExpression(node)) {
    const op = node.operatorToken.kind;
    if (op === ts.SyntaxKind.AmpersandAmpersandToken) return literalsOf(node.right);
    if (op === ts.SyntaxKind.BarBarToken || op === ts.SyntaxKind.QuestionQuestionToken) {
      return [...literalsOf(node.left), ...literalsOf(node.right)];
    }
  }
  return [];
}

const scriptKindFor = (fileName: string): ts.ScriptKind =>
  fileName.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;

/**
 * Finds suspicious hardcoded user-facing strings in a source file:
 *  - JSX text containing a letter (whitespace, numbers and punctuation/symbols
 *    such as "—", "•", "%", "/" are allowed)
 *  - string literals inside `{...}` JSX children that contain a letter
 *  - natural-language literals in user-facing attributes (aria-label, title,
 *    placeholder, alt, label, ...), either `attr="..."` or `attr={'...'}`
 */
function findHardcodedStrings(source: string, fileName = 'sample.tsx'): HardcodedFinding[] {
  const sourceFile = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
    scriptKindFor(fileName),
  );
  const findings: HardcodedFinding[] = [];
  const lineOf = (node: ts.Node): number =>
    sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;

  const visit = (node: ts.Node): void => {
    if (ts.isJsxText(node)) {
      const text = node.text.replace(/\s+/g, ' ').trim();
      if (HAS_LETTER.test(text)) {
        findings.push({ line: lineOf(node), kind: 'jsx-text', text });
      }
    } else if (
      ts.isJsxExpression(node) &&
      node.expression &&
      (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent))
    ) {
      for (const literal of literalsOf(node.expression)) {
        if (HAS_LETTER.test(literal)) {
          findings.push({
            line: lineOf(node),
            kind: 'jsx-expression-literal',
            text: literal.trim(),
          });
        }
      }
    } else if (ts.isJsxAttribute(node) && node.initializer) {
      const name = node.name.getText(sourceFile);
      if (USER_FACING_ATTRIBUTES.has(name)) {
        const initializer = node.initializer;
        const literals = ts.isStringLiteral(initializer)
          ? [initializer.text]
          : ts.isJsxExpression(initializer) && initializer.expression
            ? literalsOf(initializer.expression)
            : [];
        for (const literal of literals) {
          if (HAS_LETTER.test(literal)) {
            findings.push({
              line: lineOf(node),
              kind: 'attribute',
              attribute: name,
              text: literal.trim(),
            });
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return findings;
}

/** Every `t('literal.key')` call plus every `'reports.…'` literal, in a source file. */
interface KeyReference {
  line: number;
  /** Dotted key; `${…}` interpolations in template literals are kept as `*`. */
  key: string;
  dynamic: boolean;
}

function findKeyReferences(source: string, fileName = 'sample.tsx'): KeyReference[] {
  const sourceFile = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
    scriptKindFor(fileName),
  );
  const refs = new Map<string, KeyReference>();
  const lineOf = (node: ts.Node): number =>
    sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;

  const add = (node: ts.Node, key: string, dynamic: boolean): void => {
    // A template made only of interpolations carries no key information.
    if (dynamic && key.replace(/\*/g, '').replace(/\./g, '') === '') return;
    refs.set(`${node.pos}:${key}`, { line: lineOf(node), key, dynamic });
  };

  const keyOfTemplate = (node: ts.TemplateExpression): string =>
    node.head.text + node.templateSpans.map((span) => `*${span.literal.text}`).join('');

  const isTranslateCall = (node: ts.CallExpression): boolean => {
    const callee = node.expression;
    return (
      (ts.isIdentifier(callee) && callee.text === 't') ||
      (ts.isPropertyAccessExpression(callee) && callee.name.text === 't')
    );
  };

  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && isTranslateCall(node) && node.arguments.length > 0) {
      const first = unwrap(node.arguments[0]);
      if (ts.isStringLiteral(first) || ts.isNoSubstitutionTemplateLiteral(first)) {
        add(first, first.text, false);
      } else if (ts.isTemplateExpression(first)) {
        add(first, keyOfTemplate(first), true);
      }
    } else if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      // Keys passed around as data (e.g. `titleKey = 'reports.project.modal.title'`).
      if (/^reports\.[A-Za-z0-9_.]+$/.test(node.text)) add(node, node.text, false);
    } else if (ts.isTemplateExpression(node) && node.head.text.startsWith('reports.')) {
      add(node, keyOfTemplate(node), true);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return [...refs.values()];
}

/** Whether a literal key (or `*` pattern) resolves in a flattened locale, plural-aware. */
function keyExists(flat: Map<string, string>, ref: KeyReference): boolean {
  const matches = (candidate: string): boolean => {
    if (!ref.dynamic) return candidate === ref.key || stripPlural(candidate) === ref.key;
    const pattern = new RegExp(
      `^${ref.key
        .split('*')
        .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
        .join('[^.]+')}$`,
    );
    return pattern.test(candidate) || pattern.test(stripPlural(candidate));
  };
  for (const candidate of flat.keys()) if (matches(candidate)) return true;
  return false;
}

// ---------------------------------------------------------------------------
// Files under test
// ---------------------------------------------------------------------------

const SRC_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

/** Non-test report sources: `components/reports/**` (incl. `charts/`) and the portfolio page. */
function reportSourceFiles(): string[] {
  const files = [
    ...walk(path.join(SRC_DIR, 'components', 'reports')),
    path.join(SRC_DIR, 'pages', 'PortfolioReport.tsx'),
  ];
  return files
    .filter((file) => /\.(ts|tsx)$/.test(file))
    .filter((file) => !/\.test\.(ts|tsx)$/.test(file) && !file.endsWith('.d.ts'))
    .sort();
}

const relative = (file: string): string => path.relative(SRC_DIR, file);

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('reports i18n parity', () => {
  const enReports = reportsOnly(enFlat);
  const ukReports = reportsOnly(ukFlat);

  it('has uk translations for every reports key', () => {
    expect(enReports.size).toBeGreaterThan(0);

    const enBases = nonEmptyByBase(enReports);
    const ukBases = nonEmptyByBase(ukReports);

    // Every base key present in one locale has at least one non-empty variant
    // in the other (plural suffixes differ between en and uk, so compare bases).
    const missingInUk = [...enBases.keys()].filter((base) => !(ukBases.get(base)?.length ?? 0));
    const missingInEn = [...ukBases.keys()].filter((base) => !(enBases.get(base)?.length ?? 0));
    expect(missingInUk, 'reports.* keys missing or empty in uk.json').toEqual([]);
    expect(missingInEn, 'reports.* keys missing or empty in en.json').toEqual([]);

    // No individual key may be empty in either locale.
    const emptyEn = [...enReports].filter(([, value]) => value.trim() === '').map(([key]) => key);
    const emptyUk = [...ukReports].filter(([, value]) => value.trim() === '').map(([key]) => key);
    expect(emptyEn, 'empty reports.* values in en.json').toEqual([]);
    expect(emptyUk, 'empty reports.* values in uk.json').toEqual([]);
  });

  it('keeps plural variants complete for each locale', () => {
    // Guards the "naive same-key-set" trap: where a key is pluralised, each
    // locale must carry its own CLDR categories (en: one/other; uk: one/few/many/other).
    const required: Record<string, string[]> = {
      en: ['one', 'other'],
      uk: ['one', 'few', 'many', 'other'],
    };
    const check = (locale: 'en' | 'uk', flat: Map<string, string>): string[] => {
      const byBase = new Map<string, Set<string>>();
      for (const key of flat.keys()) {
        const match = PLURAL_SUFFIX.exec(key);
        if (!match) continue;
        const base = stripPlural(key);
        byBase.set(base, (byBase.get(base) ?? new Set()).add(match[1]));
      }
      const problems: string[] = [];
      for (const [base, forms] of byBase) {
        for (const form of required[locale]) {
          if (!forms.has(form)) problems.push(`${locale}: ${base}_${form}`);
        }
      }
      return problems;
    };
    expect(check('en', enReports)).toEqual([]);
    expect(check('uk', ukReports)).toEqual([]);
  });
});

describe('report components use translations for user-facing text', () => {
  const files = reportSourceFiles();

  it('scans the report components, charts and the portfolio page', () => {
    const names = files.map(relative);
    expect(names).toContain(path.join('components', 'reports', 'OutlierPanel.tsx'));
    expect(names).toContain(path.join('components', 'reports', 'charts', 'BubbleChartPanel.tsx'));
    expect(names).toContain(path.join('pages', 'PortfolioReport.tsx'));
    expect(names.every((name) => !/\.test\./.test(name))).toBe(true);
  });

  it('contains no hardcoded user-facing strings', () => {
    const offenders = files.flatMap((file) =>
      findHardcodedStrings(fs.readFileSync(file, 'utf8'), file).map(
        (finding) =>
          `${relative(file)}:${finding.line} [${finding.attribute ?? finding.kind}] "${finding.text}"`,
      ),
    );
    expect(offenders, 'hardcoded user-facing strings; use t() with en.json + uk.json').toEqual([]);
  });

  it('only references translation keys that exist in en.json', () => {
    const missing = files.flatMap((file) =>
      findKeyReferences(fs.readFileSync(file, 'utf8'), file)
        .filter((ref) => !keyExists(enFlat, ref))
        .map((ref) => `${relative(file)}:${ref.line} ${ref.key}`),
    );
    expect(missing, 'translation keys used in report components but missing from en.json').toEqual(
      [],
    );
  });
});

describe('findHardcodedStrings (scanner self-test)', () => {
  const scan = (source: string): HardcodedFinding[] => findHardcodedStrings(source);

  it('flags a hardcoded string in JSX text', () => {
    const found = scan('export const A = () => <p className="x">Total spend</p>;');
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ kind: 'jsx-text', text: 'Total spend' });
  });

  it('flags text mixed with expressions and non-Latin text', () => {
    expect(scan('const A = () => <p>{value} items left</p>;')).toHaveLength(1);
    expect(scan('const A = () => <p>Залишилось</p>;')).toHaveLength(1);
  });

  it('flags natural-language literals in user-facing attributes', () => {
    const found = scan(
      `const A = () => (
        <div>
          <button aria-label="Close report" />
          <input placeholder={'Search projects'} />
          <span title={cond ? 'Over budget' : t('x')} />
          <img alt="Chart" />
        </div>
      );`,
    );
    expect(found.map((f) => f.attribute)).toEqual(['aria-label', 'placeholder', 'title', 'alt']);
  });

  it('flags string literals and ternary branches in JSX children', () => {
    const found = scan(
      `const A = () => <p>{'Hello'}{ok ? 'Yes' : 'No'}{ok && 'Done'}{t('a') || 'Fallback'}</p>;`,
    );
    expect(found.map((f) => f.text)).toEqual(['Hello', 'Yes', 'No', 'Done', 'Fallback']);
  });

  it('flags the static part of template literals', () => {
    expect(scan('const A = () => <p>{`Total: ${n}`}</p>;')).toHaveLength(1);
    expect(scan('const A = () => <p title={`Total: ${n}`} />;')).toHaveLength(1);
  });

  it('allows whitespace, punctuation/symbols, numbers and expressions', () => {
    const found = scan(
      `const A = () => (
        <div className="flex gap-2 text-red-500" data-testid="panel" role="img" key="k">
          <span>—</span>
          <span>•</span>
          <span>{pct}%</span>
          <span>{a} / {b}</span>
          <span>(</span>
          <span>1,234.56</span>
          <span>{'   '}</span>
          <span>{' — '}</span>
          <span>{t('reports.x.y')}</span>
          <span>{formatCurrency(total, language)}</span>
          <span>{\` \${n}% \`}</span>
          <button type="button" aria-label={t('reports.x.close')} title={label} />
          <Line dataKey="actual" stroke="#fff" fill="currentColor" name={t('reports.x.series')} />
          <Link to="/projects/1" id="main" href="/x" />
          <input placeholder="" />
        </div>
      );`,
    );
    expect(found).toEqual([]);
  });

  it('ignores string literals outside JSX', () => {
    const found = scan(
      `const STATUS = 'completed';
       const Label = ({ n }: { n: number }) => <span>{n}</span>;
       export const x = { label: 'plain data', cls: 'text-sm' };`,
    );
    expect(found).toEqual([]);
  });

  it('reports the line number of the offending literal', () => {
    const [finding] = scan('const A = () => (\n  <div>\n    <p>Oops</p>\n  </div>\n);');
    expect(finding.line).toBe(3);
  });
});

describe('findKeyReferences / keyExists (key check self-test)', () => {
  const flat = new Map<string, string>([
    ['reports.a.title', 'T'],
    ['reports.a.count_one', '1'],
    ['reports.a.count_other', 'n'],
    ['reports.a.status.open', 'Open'],
    ['reports.a.status.closed', 'Closed'],
  ]);
  const check = (source: string): string[] =>
    findKeyReferences(source)
      .filter((ref) => !keyExists(flat, ref))
      .map((ref) => ref.key);

  it('accepts existing keys, plural base keys and dynamic keys with a match', () => {
    expect(
      check(
        "t('reports.a.title'); t('reports.a.count', { count: 2 }); t(`reports.a.status.${s}`); const k = 'reports.a.title';",
      ),
    ).toEqual([]);
  });

  it('reports missing literal, data and dynamic keys', () => {
    expect(check("t('reports.a.nope')")).toEqual(['reports.a.nope']);
    expect(check("const titleKey = 'reports.a.gone';")).toEqual(['reports.a.gone']);
    expect(check('t(`reports.b.${s}.x`)')).toEqual(['reports.b.*.x']);
  });

  it('skips fully dynamic keys and non-literal arguments', () => {
    expect(check('t(key); t(`${prefix}`); t(`${a}.${b}`);')).toEqual([]);
  });
});
