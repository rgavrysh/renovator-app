#!/usr/bin/env node
/**
 * Report contract fixture generator (T21).
 *
 * `packages/backend/src/services/reports/contracts.ts` is a TYPE-ONLY module,
 * so its shape does not exist at runtime. This script reads that file with the
 * TypeScript compiler API (parse only: no type-checking, no database, no
 * backend build) and emits a deterministic JSON description of every exported
 * declaration:
 *
 *   - interfaces  -> { kind: 'interface', fields: { name: 'type text' } }
 *   - union types -> { kind: 'union', members: ["'a'", "'b'"] }   (sorted)
 *   - other types -> { kind: 'alias', type: 'type text' }
 *
 * The output is checked in at
 * `packages/frontend/src/types/reports.contract.fixture.json` and consumed by
 * `reports.contract.test.ts`, which proves the frontend mirror
 * (`src/types/reports.ts`) is field-for-field identical.
 *
 * Output is a pure function of the backend source text (no timestamps, no
 * absolute paths), so regenerating without a contract change is a no-op diff.
 *
 * Usage (from the repo root):
 *   node scripts/report-contract-fixture.mjs           # rewrite the fixture
 *   node scripts/report-contract-fixture.mjs --check   # exit 1 if it is stale
 *
 * The extractor is also imported by the frontend contract test, so the
 * fixture and the frontend mirror are always described by the same code.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const here = dirname(fileURLToPath(import.meta.url));

export const BACKEND_CONTRACT_PATH = resolve(
  here,
  '../packages/backend/src/services/reports/contracts.ts'
);
export const FIXTURE_PATH = resolve(
  here,
  '../packages/frontend/src/types/reports.contract.fixture.json'
);

export const FIXTURE_COMMENT =
  'GENERATED FILE - do not edit by hand. Produced by `node scripts/report-contract-fixture.mjs` ' +
  'from packages/backend/src/services/reports/contracts.ts (TypeScript compiler API, parse only). ' +
  'Regenerate after any backend contract change; `--check` fails when this file is stale.';

/** Collapse whitespace and normalise quotes so formatting never counts as drift. */
function normalizeTypeText(text) {
  return text.replace(/\s+/g, ' ').replace(/"/g, "'").trim();
}

function isExported(node) {
  return (
    node.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) ?? false
  );
}

/**
 * Describe every exported interface and type alias in a TypeScript source
 * string. Comments are ignored; only names and type text are compared.
 *
 * @param {string} sourceText
 * @returns {Record<string, object>} declarations sorted by name
 */
export function extractContract(sourceText) {
  const sourceFile = ts.createSourceFile(
    'contract.ts',
    sourceText,
    ts.ScriptTarget.ES2022,
    true,
    ts.ScriptKind.TS
  );
  const declarations = {};

  for (const node of sourceFile.statements) {
    if (!isExported(node)) continue;

    if (ts.isInterfaceDeclaration(node)) {
      const fields = {};
      for (const member of node.members) {
        if (!ts.isPropertySignature(member) || !member.type) {
          throw new Error(
            `Unsupported member in interface ${node.name.text}: ${member.getText(sourceFile)}`
          );
        }
        const optional = member.questionToken ? '?' : '';
        fields[`${member.name.getText(sourceFile)}${optional}`] = normalizeTypeText(
          member.type.getText(sourceFile)
        );
      }
      declarations[node.name.text] = { kind: 'interface', fields };
    } else if (ts.isTypeAliasDeclaration(node)) {
      const type = node.type;
      const isLiteralUnion =
        ts.isUnionTypeNode(type) && type.types.every((member) => ts.isLiteralTypeNode(member));
      declarations[node.name.text] = isLiteralUnion
        ? {
            kind: 'union',
            members: type.types
              .map((member) => normalizeTypeText(member.getText(sourceFile)))
              .sort(),
          }
        : { kind: 'alias', type: normalizeTypeText(type.getText(sourceFile)) };
    } else {
      throw new Error(
        `Unsupported exported declaration (contracts must be type-only): ${node.getText(sourceFile).slice(0, 60)}`
      );
    }
  }

  return Object.fromEntries(
    Object.entries(declarations).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  );
}

/** Build the full fixture object from the backend contract source. */
export function buildFixture(sourceText) {
  return {
    $comment: FIXTURE_COMMENT,
    source: 'packages/backend/src/services/reports/contracts.ts',
    types: extractContract(sourceText),
  };
}

export function serializeFixture(fixture) {
  return `${JSON.stringify(fixture, null, 2)}\n`;
}

function main() {
  const expected = serializeFixture(buildFixture(readFileSync(BACKEND_CONTRACT_PATH, 'utf8')));

  if (process.argv.includes('--check')) {
    const actual = readFileSync(FIXTURE_PATH, 'utf8');
    if (actual !== expected) {
      console.error(
        'reports.contract.fixture.json is stale. Run: node scripts/report-contract-fixture.mjs'
      );
      process.exit(1);
    }
    console.log('reports.contract.fixture.json is up to date.');
    return;
  }

  writeFileSync(FIXTURE_PATH, expected);
  console.log(`Wrote ${FIXTURE_PATH}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
