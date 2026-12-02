import { describe, test, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import type { MockInstance } from 'vitest';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  DataSource,
  DeleteQueryBuilder,
  EntityManager,
  InsertQueryBuilder,
  QueryBuilder,
  Repository,
  UpdateQueryBuilder,
} from 'typeorm';
import { PostgresQueryRunner } from 'typeorm/driver/postgres/PostgresQueryRunner';
import { AppDataSource } from '../../config/database';
import { ProjectReportService } from '../ProjectReportService';
import { PortfolioReportService } from '../PortfolioReportService';
import { User } from '../../entities/User';
import { Project, ProjectStatus } from '../../entities/Project';
import { Milestone, MilestoneStatus } from '../../entities/Milestone';
import { Task, TaskStatus } from '../../entities/Task';
import { Budget } from '../../entities/Budget';
import { BudgetItem, BudgetCategory } from '../../entities/BudgetItem';
import type { PortfolioFilters } from './contracts';

/**
 * X-7: "No report may mutate data."
 *
 * Three independent guarantees, from cheapest to strongest:
 *   1. Source level   - the report code does not even contain a write (runs without a DB).
 *   2. Scanner level  - the scanner of (1) provably fails on injected violations (no DB).
 *   3. Runtime level  - a real report generation issues only SELECT statements and calls no
 *                       mutating method on any repository, manager or query builder (needs
 *                       the PostgreSQL the other service tests use).
 * The HTTP surface (GET only) is asserted in routes/reports.test.ts.
 */

// ---------------------------------------------------------------------------
// 1 + 2. Source-level scan
// ---------------------------------------------------------------------------

interface WriteViolation {
  rule: string;
  line: number;
  snippet: string;
}

/**
 * Calls that persist or destroy data (EntityManager / Repository / query-builder entry points),
 * plus the transaction entry points, which only exist to group writes.
 */
const WRITE_CALLS = [
  'save',
  'remove',
  'softRemove',
  'recover',
  'insert',
  'update',
  'upsert',
  'delete',
  'softDelete',
  'restore',
  'increment',
  'decrement',
  'transaction',
  'startTransaction',
  'commitTransaction',
  'rollbackTransaction',
] as const;

const WRITE_CALL_PATTERN = new RegExp(`\\.\\s*(${WRITE_CALLS.join('|')})\\s*\\(`, 'g');
const QUERY_RUNNER_IDENTIFIER = /\w*QueryRunner\w*/g;
const QUERY_RUNNER_IMPORT = /(?:\bfrom\s*|\brequire\(\s*|\bimport\(\s*)['"][^'"]*query-?runner[^'"]*['"]/gi;
const RAW_QUERY_CALL = /\.\s*query\s*\(/g;
const LITERAL_SELECT = /^[`'"]\s*SELECT\b/i;

interface MaskedSource {
  /** Comments blanked, string contents kept (to read a `.query('...')` literal). */
  withStrings: string;
  /** Comments AND string contents blanked, so prose and SQL text never look like code. */
  code: string;
}

/**
 * Blanks comments (and, in `code`, string/template contents) with spaces. Length and
 * newlines are preserved, so offsets and line numbers match the original source.
 * Limitation: a regex literal containing a quote character would confuse this scanner;
 * the report files have none (the scan test would then fail loudly, not silently pass).
 */
function maskSource(source: string): MaskedSource {
  type Mode = 'code' | 'line' | 'block' | "'" | '"' | '`';
  let mode: Mode = 'code';
  let withStrings = '';
  let code = '';
  const blank = (ch: string): string => (ch === '\n' ? '\n' : ' ');

  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    const next = source[i + 1] ?? '';

    if (mode === 'code') {
      if (ch === '/' && next === '/') {
        mode = 'line';
        withStrings += '  ';
        code += '  ';
        i += 1;
      } else if (ch === '/' && next === '*') {
        mode = 'block';
        withStrings += '  ';
        code += '  ';
        i += 1;
      } else if (ch === "'" || ch === '"' || ch === '`') {
        mode = ch;
        withStrings += ch;
        code += ch;
      } else {
        withStrings += ch;
        code += ch;
      }
    } else if (mode === 'line') {
      if (ch === '\n') {
        mode = 'code';
        withStrings += ch;
        code += ch;
      } else {
        withStrings += ' ';
        code += ' ';
      }
    } else if (mode === 'block') {
      if (ch === '*' && next === '/') {
        mode = 'code';
        withStrings += '  ';
        code += '  ';
        i += 1;
      } else {
        withStrings += blank(ch);
        code += blank(ch);
      }
    } else if (ch === '\\') {
      withStrings += ch + next;
      code += blank(ch) + blank(next);
      i += 1;
    } else if (ch === mode) {
      mode = 'code';
      withStrings += ch;
      code += ch;
    } else {
      withStrings += ch;
      code += blank(ch);
    }
  }
  return { withStrings, code };
}

/** 1-based line of a character offset. */
function lineOf(text: string, offset: number): number {
  let line = 1;
  for (let i = 0; i < offset; i += 1) {
    if (text[i] === '\n') {
      line += 1;
    }
  }
  return line;
}

/**
 * Finds anything in a source file that could write: persistence/transaction calls, any use
 * of a QueryRunner, and raw `.query(...)` calls that are not a literal SELECT. Comments and
 * string contents are ignored, so prose that mentions `.save(` is not flagged.
 */
function findWriteViolations(source: string): WriteViolation[] {
  const { withStrings, code } = maskSource(source);
  const originalLines = source.split('\n');
  const violations: WriteViolation[] = [];
  const add = (rule: string, offset: number): void => {
    const line = lineOf(code, offset);
    violations.push({ rule, line, snippet: (originalLines[line - 1] ?? '').trim() });
  };

  for (const match of code.matchAll(WRITE_CALL_PATTERN)) {
    add(`.${match[1]}( call`, match.index);
  }
  for (const match of code.matchAll(QUERY_RUNNER_IDENTIFIER)) {
    add(`QueryRunner usage (${match[0]})`, match.index);
  }
  for (const match of withStrings.matchAll(QUERY_RUNNER_IMPORT)) {
    add('QueryRunner import', match.index);
  }
  for (const match of code.matchAll(RAW_QUERY_CALL)) {
    const argument = withStrings.slice(match.index + match[0].length).trimStart();
    if (!LITERAL_SELECT.test(argument)) {
      add('.query( call that is not a literal SELECT', match.index);
    }
  }
  return violations.sort((a, b) => a.line - b.line);
}

const rules = (source: string): string[] => findWriteViolations(source).map((v) => v.rule);

/** Non-test `.ts` files below a directory. */
function listSourceFiles(directory: string): string[] {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      return listSourceFiles(full);
    }
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts') ? [full] : [];
  });
}

const SERVICES_DIR = path.resolve(__dirname, '..');
const BACKEND_SRC = path.resolve(SERVICES_DIR, '..');

describe('report source files contain no write (X-7)', () => {
  // The metric kernels and contracts live in services/reports/; the two report services that
  // actually touch the database sit beside the other services, and the router is the HTTP
  // entry point. All of them are part of the report surface.
  const scanned = [
    ...listSourceFiles(__dirname),
    path.join(SERVICES_DIR, 'ProjectReportService.ts'),
    path.join(SERVICES_DIR, 'PortfolioReportService.ts'),
    path.join(BACKEND_SRC, 'routes', 'reports.ts'),
  ];
  const relative = (file: string): string => path.relative(BACKEND_SRC, file);

  test('scans the metric kernels, both report services and the router', () => {
    const names = scanned.map(relative);
    // Guard against the scan silently covering nothing (e.g. after a directory move).
    expect(names).toEqual(
      expect.arrayContaining([
        'services/reports/contracts.ts',
        'services/reports/metrics/money.ts',
        'services/reports/metrics/cohorts.ts',
        'services/ProjectReportService.ts',
        'services/PortfolioReportService.ts',
        'routes/reports.ts',
      ])
    );
    expect(names.some((name) => name.endsWith('.test.ts'))).toBe(false);
    for (const file of scanned) {
      expect(fs.existsSync(file), relative(file)).toBe(true);
    }
  });

  test('no report file imports a QueryRunner, calls .save(, or otherwise writes', () => {
    const found = scanned.flatMap((file) =>
      findWriteViolations(fs.readFileSync(file, 'utf8')).map(
        (v) => `${relative(file)}:${v.line} ${v.rule}: ${v.snippet}`
      )
    );
    expect(found).toEqual([]);
  });
});

describe('write scanner (proves the source scan can fail)', () => {
  test.each([
    ['repository save', 'await this.projectRepository.save(project);', '.save( call'],
    ['optional-chained save', 'await repo?.save(project);', '.save( call'],
    ['save split across lines', 'await repo\n  .save(\n  project);', '.save( call'],
    ['manager remove', 'await manager.remove(entity);', '.remove( call'],
    ['softRemove', 'await repo.softRemove(entity);', '.softRemove( call'],
    ['insert', 'repo.createQueryBuilder().insert().into(Project);', '.insert( call'],
    ['update', 'repo.createQueryBuilder().update(Project).set({});', '.update( call'],
    ['delete', 'await repo.delete({ id });', '.delete( call'],
    ['upsert', 'await repo.upsert(row, ["id"]);', '.upsert( call'],
    ['increment', "await repo.increment({ id }, 'x', 1);", '.increment( call'],
    ['transaction', 'await dataSource.transaction(async () => {});', '.transaction( call'],
    ['QueryRunner import', "import { QueryRunner } from 'typeorm';", 'QueryRunner usage (QueryRunner)'],
    ['QueryRunner type import', "import type { QueryRunner } from 'typeorm';", 'QueryRunner usage (QueryRunner)'],
    ['QueryRunner module import', "import { x } from 'typeorm/query-runner/QueryRunner';", 'QueryRunner import'],
    ['createQueryRunner', 'const runner = dataSource.createQueryRunner();', 'QueryRunner usage (createQueryRunner)'],
    ['raw UPDATE', "await manager.query('UPDATE projects SET name = $1', [n]);", '.query( call that is not a literal SELECT'],
    ['raw template DELETE', 'await manager.query(`DELETE FROM tasks`);', '.query( call that is not a literal SELECT'],
    ['raw non-literal query', 'await manager.query(sql);', '.query( call that is not a literal SELECT'],
  ])('flags an injected violation: %s', (_label, source, expectedRule) => {
    expect(rules(source)).toContain(expectedRule);
  });

  test('reports the line of the violation', () => {
    const source = ['const a = 1;', '', 'await repo.find();', 'await repo.save(a);'].join('\n');
    expect(findWriteViolations(source)).toEqual([
      { rule: '.save( call', line: 4, snippet: 'await repo.save(a);' },
    ]);
  });

  test('flags every violation in a file, not just the first', () => {
    expect(rules('repo.save(a); repo.delete(b); manager.query(sql);')).toEqual([
      '.save( call',
      '.delete( call',
      '.query( call that is not a literal SELECT',
    ]);
  });

  test.each([
    ['read calls', 'const rows = await repo.find({ where: { id } }); await repo.findOne({});'],
    ['select query builder', "await repo.createQueryBuilder('p').select('p.id').where('x = 1').getRawMany();"],
    ['literal SELECT query', "await manager.query('SELECT 1');"],
    ['literal SELECT template', 'await manager.query(`  select count(*) from projects`);'],
    ['line comment mentioning save', '// never call repo.save(x) here\nconst a = 1;'],
    ['block comment mentioning delete', '/* repo.delete( x ) and QueryRunner */\nconst a = 1;'],
    ['doc comment mentioning insert', '/**\n * No .insert( calls.\n */\nconst a = 1;'],
    ['string mentioning save', "const message = 'do not call .save( here';"],
    ['template mentioning update', 'const sql = `UPDATE is forbidden: .update(`;'],
    ['SQL string with a comment marker', "const url = 'http://example.test/x'; const a = repo.find();"],
    ['method declaration named save', 'class Foo { save() { return 1; } }'],
    ['similarly named calls', 'foo.saveAll(a); foo.updatedAt(); foo.removeListener(); foo.deleted(); foo.unsave(a);'],
    ['array and map reads', 'items.map((i) => i.id).filter(Boolean); lookup.get(key); lookup.has(key);'],
    ['an identifier containing the word query', 'const queryResult = rows.length; runQuery(rows);'],
  ])('does not flag %s', (_label, source) => {
    expect(rules(source)).toEqual([]);
  });

  test('keeps scanning correctly after an escaped quote and a comment marker inside strings', () => {
    const source = ["const a = 'it\\'s // not a comment';", 'await repo.save(a);'].join('\n');
    expect(rules(source)).toEqual(['.save( call']);
  });
});

// ---------------------------------------------------------------------------
// 3. Runtime guarantee (real PostgreSQL, like the other service tests)
// ---------------------------------------------------------------------------

/** `true` when a SQL statement can only read. Anything else (including BEGIN/COMMIT) is not read-only. */
function isReadOnlySql(sql: string): boolean {
  return /^\s*SELECT\b/i.test(sql);
}

describe('SQL classifier (proves the runtime SQL check can fail)', () => {
  test.each([
    'SELECT 1',
    '  select * from projects',
    'SELECT "Project"."id" AS "Project_id" FROM "projects" "Project" WHERE x = $1',
  ])('treats %s as read-only', (sql) => {
    expect(isReadOnlySql(sql)).toBe(true);
  });

  test.each([
    'INSERT INTO projects(id) VALUES (DEFAULT)',
    'UPDATE projects SET name = $1',
    'DELETE FROM projects',
    'START TRANSACTION',
    'COMMIT',
    'WITH x AS (DELETE FROM projects RETURNING id) SELECT * FROM x',
    'TRUNCATE projects',
    '',
  ])('does not treat %s as read-only', (sql) => {
    expect(isReadOnlySql(sql)).toBe(false);
  });
});

// Local noon on 2026-06-15, so the local calendar date is 2026-06-15 in any timezone.
const TODAY = new Date(2026, 5, 15, 12, 0, 0);

const PORTFOLIO_FILTERS: PortfolioFilters = {
  statuses: ['planning', 'active', 'on_hold', 'completed', 'archived'],
  from: '2026-01-01',
  to: '2026-12-31',
};

interface TrackedWrite {
  name: string;
  spy: MockInstance;
  /** Performs a real mutation through the spied entry point (used only by the control test). */
  trigger: () => Promise<unknown>;
}

describe('report services are read-only at runtime (X-7)', () => {
  let projectReports: ProjectReportService;
  let portfolioReports: PortfolioReportService;
  let owner: User;
  let otherUser: User;

  const projectRepo = () => AppDataSource.getRepository(Project);

  async function createUser(label: string): Promise<User> {
    const repo = AppDataSource.getRepository(User);
    return repo.save(
      repo.create({
        email: `readonly-contract-${label}-${randomUUID()}@example.com`,
        firstName: 'Readonly',
        lastName: label,
        idpUserId: `readonly-contract-${label}-${randomUUID()}`,
      })
    );
  }

  async function seedProject(overrides: Partial<Project> = {}): Promise<Project> {
    return projectRepo().save(
      projectRepo().create({
        name: 'Readonly Project',
        clientName: 'Readonly Client',
        startDate: new Date('2026-01-01'),
        estimatedEndDate: new Date('2026-12-31'),
        ownerId: owner.id,
        status: ProjectStatus.ACTIVE,
        ...overrides,
      })
    );
  }

  /** A project with milestones, tasks (assigned and unassigned) and budget items, so every report block has data. */
  async function seedRichProject(): Promise<Project> {
    const project = await seedProject({ name: 'Rich', areaSqm: 80 });
    const budget = await AppDataSource.getRepository(Budget).save(
      AppDataSource.getRepository(Budget).create({
        projectId: project.id,
        totalEstimated: 10000,
        totalActual: 4200,
      })
    );
    const milestoneRepo = AppDataSource.getRepository(Milestone);
    const done = await milestoneRepo.save(
      milestoneRepo.create({
        projectId: project.id,
        name: 'Demolition',
        orderIndex: 1,
        targetDate: new Date('2026-02-01'),
        completedDate: new Date('2026-02-10'),
        status: MilestoneStatus.COMPLETED,
      })
    );
    const late = await milestoneRepo.save(
      milestoneRepo.create({
        projectId: project.id,
        name: 'Plumbing',
        orderIndex: 2,
        targetDate: new Date('2026-04-01'),
        status: MilestoneStatus.IN_PROGRESS,
      })
    );
    const taskRepo = AppDataSource.getRepository(Task);
    await taskRepo.save([
      taskRepo.create({
        projectId: project.id,
        milestoneId: done.id,
        name: 'Strip walls',
        status: TaskStatus.COMPLETED,
        completedDate: new Date('2026-02-09'),
        actualPrice: 1200,
      }),
      taskRepo.create({
        projectId: project.id,
        milestoneId: late.id,
        name: 'Lay pipes',
        status: TaskStatus.IN_PROGRESS,
        actualPrice: 800,
      }),
      taskRepo.create({ projectId: project.id, name: 'Unassigned errand', actualPrice: 100 }),
    ]);
    const itemRepo = AppDataSource.getRepository(BudgetItem);
    await itemRepo.save([
      itemRepo.create({
        budgetId: budget.id,
        milestoneId: done.id,
        name: 'Skip hire',
        category: BudgetCategory.OTHER,
        customCategory: 'Skips',
        actualCost: 600,
        expenseDate: new Date('2026-02-05'),
      }),
      itemRepo.create({
        budgetId: budget.id,
        name: 'Pipes',
        category: BudgetCategory.MATERIALS,
        actualCost: 1500,
      }),
    ]);
    return project;
  }

  async function seedPortfolio(): Promise<void> {
    const budgetRepo = AppDataSource.getRepository(Budget);
    const withCost = async (project: Project, totalActual: number): Promise<void> => {
      await budgetRepo.save(budgetRepo.create({ projectId: project.id, totalActual }));
    };
    await withCost(
      await seedProject({
        name: 'Finished',
        areaSqm: 60,
        status: ProjectStatus.COMPLETED,
        startDate: new Date('2026-01-10'),
        estimatedEndDate: new Date('2026-03-01'),
        actualEndDate: new Date('2026-03-05'),
      }),
      6000
    );
    await withCost(await seedProject({ name: 'Running', areaSqm: 45 }), 2000);
    await withCost(await seedProject({ name: 'No area' }), 500);
    await withCost(await seedProject({ name: 'Excluded', areaSqm: 50, excludeFromReporting: true }), 90000);
    await withCost(await seedProject({ name: 'Old', areaSqm: 70, status: ProjectStatus.ARCHIVED }), 300);
  }

  beforeAll(async () => {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
    }
    projectReports = new ProjectReportService(() => TODAY);
    portfolioReports = new PortfolioReportService(() => TODAY);
    owner = await createUser('owner');
    otherUser = await createUser('other');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    if (AppDataSource.isInitialized) {
      // Projects cascade to milestones, tasks and budgets (and budget items).
      await projectRepo().delete({ ownerId: owner.id });
      await projectRepo().delete({ ownerId: otherUser.id });
      const userRepo = AppDataSource.getRepository(User);
      await userRepo.delete({ id: owner.id });
      await userRepo.delete({ id: otherUser.id });
      await AppDataSource.destroy();
    }
  });

  /**
   * Spies (call-through) on every mutating entry point reachable from a TypeORM repository:
   * `Repository`, `EntityManager` (which every repository delegates to, including
   * `AppDataSource.manager`), `DataSource`, the query-builder factories and executors, and
   * the query runner that every statement finally goes through.
   *
   * The services obtain repositories via `AppDataSource.getRepository`, so prototype spies
   * cover them whichever instance they hold.
   */
  function installSpies(target: Project, removable: Project) {
    const repo = projectRepo();
    const row = (label: string) => ({
      name: `Control ${label}`,
      clientName: 'Control',
      startDate: new Date('2026-01-01'),
      estimatedEndDate: new Date('2026-12-31'),
      ownerId: owner.id,
    });
    const where = { id: target.id };

    const repositoryTriggers = {
      save: () => repo.save(repo.create(row('save'))),
      insert: () => repo.insert(row('insert')),
      update: () => repo.update(where, { description: 'changed' }),
      upsert: () => repo.upsert({ ...row('upsert'), id: target.id }, ['id']),
      delete: () => repo.delete({ id: randomUUID() }),
      remove: () => repo.remove(removable),
      // `Project` has no deleted-at column, so TypeORM rejects these AFTER the entry point is
      // entered; the spy still records the call, which is all the control needs.
      softRemove: () => repo.softRemove(target),
      recover: () => repo.recover(target),
      softDelete: () => repo.softDelete(where),
      restore: () => repo.restore(where),
      increment: () => repo.increment(where, 'areaSqm', 1),
      decrement: () => repo.decrement(where, 'areaSqm', 1),
    };

    const writes: TrackedWrite[] = [
      { name: 'Repository.save', spy: vi.spyOn(Repository.prototype, 'save'), trigger: repositoryTriggers.save },
      { name: 'Repository.insert', spy: vi.spyOn(Repository.prototype, 'insert'), trigger: repositoryTriggers.insert },
      { name: 'Repository.update', spy: vi.spyOn(Repository.prototype, 'update'), trigger: repositoryTriggers.update },
      { name: 'Repository.upsert', spy: vi.spyOn(Repository.prototype, 'upsert'), trigger: repositoryTriggers.upsert },
      { name: 'Repository.delete', spy: vi.spyOn(Repository.prototype, 'delete'), trigger: repositoryTriggers.delete },
      { name: 'Repository.remove', spy: vi.spyOn(Repository.prototype, 'remove'), trigger: repositoryTriggers.remove },
      { name: 'Repository.softRemove', spy: vi.spyOn(Repository.prototype, 'softRemove'), trigger: repositoryTriggers.softRemove },
      { name: 'Repository.recover', spy: vi.spyOn(Repository.prototype, 'recover'), trigger: repositoryTriggers.recover },
      { name: 'Repository.softDelete', spy: vi.spyOn(Repository.prototype, 'softDelete'), trigger: repositoryTriggers.softDelete },
      { name: 'Repository.restore', spy: vi.spyOn(Repository.prototype, 'restore'), trigger: repositoryTriggers.restore },
      { name: 'Repository.increment', spy: vi.spyOn(Repository.prototype, 'increment'), trigger: repositoryTriggers.increment },
      { name: 'Repository.decrement', spy: vi.spyOn(Repository.prototype, 'decrement'), trigger: repositoryTriggers.decrement },

      // A repository call delegates to the manager, so the same triggers fire these.
      { name: 'EntityManager.save', spy: vi.spyOn(EntityManager.prototype, 'save'), trigger: repositoryTriggers.save },
      { name: 'EntityManager.insert', spy: vi.spyOn(EntityManager.prototype, 'insert'), trigger: repositoryTriggers.insert },
      { name: 'EntityManager.update', spy: vi.spyOn(EntityManager.prototype, 'update'), trigger: repositoryTriggers.update },
      { name: 'EntityManager.upsert', spy: vi.spyOn(EntityManager.prototype, 'upsert'), trigger: repositoryTriggers.upsert },
      { name: 'EntityManager.delete', spy: vi.spyOn(EntityManager.prototype, 'delete'), trigger: repositoryTriggers.delete },
      { name: 'EntityManager.remove', spy: vi.spyOn(EntityManager.prototype, 'remove'), trigger: () => AppDataSource.manager.remove(Project, repo.create(row('remove'))) },
      { name: 'EntityManager.softRemove', spy: vi.spyOn(EntityManager.prototype, 'softRemove'), trigger: repositoryTriggers.softRemove },
      { name: 'EntityManager.recover', spy: vi.spyOn(EntityManager.prototype, 'recover'), trigger: repositoryTriggers.recover },
      { name: 'EntityManager.softDelete', spy: vi.spyOn(EntityManager.prototype, 'softDelete'), trigger: repositoryTriggers.softDelete },
      { name: 'EntityManager.restore', spy: vi.spyOn(EntityManager.prototype, 'restore'), trigger: repositoryTriggers.restore },
      { name: 'EntityManager.increment', spy: vi.spyOn(EntityManager.prototype, 'increment'), trigger: repositoryTriggers.increment },
      { name: 'EntityManager.decrement', spy: vi.spyOn(EntityManager.prototype, 'decrement'), trigger: repositoryTriggers.decrement },

      // Transactions only exist to group writes.
      { name: 'EntityManager.transaction', spy: vi.spyOn(EntityManager.prototype, 'transaction'), trigger: () => AppDataSource.manager.transaction(async () => undefined) },
      { name: 'DataSource.transaction', spy: vi.spyOn(DataSource.prototype, 'transaction'), trigger: () => AppDataSource.transaction(async () => undefined) },

      // Query builders: a service can only write by leaving the SELECT builder.
      { name: 'QueryBuilder.insert', spy: vi.spyOn(QueryBuilder.prototype, 'insert'), trigger: async () => repo.createQueryBuilder('p').insert() },
      { name: 'QueryBuilder.update', spy: vi.spyOn(QueryBuilder.prototype, 'update'), trigger: async () => repo.createQueryBuilder('p').update() },
      { name: 'QueryBuilder.delete', spy: vi.spyOn(QueryBuilder.prototype, 'delete'), trigger: async () => repo.createQueryBuilder('p').delete() },
      { name: 'QueryBuilder.softDelete', spy: vi.spyOn(QueryBuilder.prototype, 'softDelete'), trigger: async () => repo.createQueryBuilder('p').softDelete() },
      { name: 'QueryBuilder.restore', spy: vi.spyOn(QueryBuilder.prototype, 'restore'), trigger: async () => repo.createQueryBuilder('p').restore() },
      { name: 'QueryBuilder.relation', spy: vi.spyOn(QueryBuilder.prototype, 'relation'), trigger: async () => repo.createQueryBuilder('p').relation('milestones') },
      {
        name: 'InsertQueryBuilder.execute',
        spy: vi.spyOn(InsertQueryBuilder.prototype, 'execute'),
        trigger: () => repo.createQueryBuilder().insert().into(Project).values(row('qb-insert')).execute(),
      },
      {
        name: 'UpdateQueryBuilder.execute',
        spy: vi.spyOn(UpdateQueryBuilder.prototype, 'execute'),
        trigger: () => repo.createQueryBuilder().update().set({ description: 'qb' }).where('id = :id', where).execute(),
      },
      {
        name: 'DeleteQueryBuilder.execute',
        spy: vi.spyOn(DeleteQueryBuilder.prototype, 'execute'),
        trigger: () => repo.createQueryBuilder().delete().where('id = :id', { id: randomUUID() }).execute(),
      },
    ];

    // Raw SQL is allowed only when it reads, so these are inspected rather than banned.
    const managerQuery = vi.spyOn(EntityManager.prototype, 'query');
    const dataSourceQuery = vi.spyOn(DataSource.prototype, 'query');
    const runnerQuery = vi.spyOn(PostgresQueryRunner.prototype, 'query');
    const sqlOf = (spy: MockInstance): string[] => spy.mock.calls.map((call) => String(call[0]));

    return {
      writes,
      writeSql: () => ({
        manager: sqlOf(managerQuery),
        dataSource: sqlOf(dataSourceQuery),
        runner: sqlOf(runnerQuery),
      }),
      resetSql: () => [managerQuery, dataSourceQuery, runnerQuery].forEach((spy) => spy.mockClear()),
      // `DataSource.query` talks to the query runner directly, so each entry point needs its own call.
      rawQuery: async (sql: string, parameters: unknown[]) => {
        await AppDataSource.query(sql, parameters);
        await AppDataSource.manager.query(sql, parameters);
      },
    };
  }

  test('report services never call save, remove, insert, update, or delete', async () => {
    // Seed first: seeding legitimately writes, so it must happen before the spies exist.
    await projectRepo().delete({ ownerId: owner.id });
    const rich = await seedRichProject();
    const empty = await seedProject({ name: 'Empty', areaSqm: 40 });
    await seedProject({ name: 'Theirs', ownerId: otherUser.id });
    await seedPortfolio();
    // Flagged out of the portfolio so they do not change its figures; they are only spy fixtures.
    const target = await seedProject({ name: 'Spy target', excludeFromReporting: true });
    const removable = await seedProject({ name: 'Spy removable', excludeFromReporting: true });

    const spies = installSpies(target, removable);
    // Nothing from seeding or setup may leak into the assertion window.
    spies.writes.forEach(({ spy }) => spy.mockClear());
    spies.resetSql();

    const project = await projectReports.getProjectReport(rich.id, owner.id);
    const noBudget = await projectReports.getProjectReport(empty.id, owner.id);
    await expect(projectReports.getProjectReport(rich.id, otherUser.id)).rejects.toThrow('Project not found');
    const portfolio = await portfolioReports.getPortfolioReport(owner.id, PORTFOLIO_FILTERS);
    const defaults = await portfolioReports.getPortfolioReport(owner.id, {
      ...PORTFOLIO_FILTERS,
      statuses: ['planning', 'active', 'on_hold', 'completed'],
    });

    // The generation was real, not an empty shortcut that would trivially "write nothing".
    expect(project.milestones.length).toBeGreaterThan(2);
    expect(project.spendByCategory.length).toBeGreaterThan(0);
    expect(project.header.totalEstimated).toBe(10000);
    expect(noBudget.header.totalEstimated).toBe(0);
    expect(portfolio.projects.length).toBeGreaterThanOrEqual(3);
    expect(portfolio.projectsWithoutArea.length).toBe(1);
    expect(defaults.projects.length).toBe(portfolio.projects.length - 1);

    const called = spies.writes.filter(({ spy }) => spy.mock.calls.length > 0).map(({ name }) => name);
    expect(called, `mutating methods called: ${called.join(', ')}`).toEqual([]);
    for (const { name, spy } of spies.writes) {
      expect(spy, name).not.toHaveBeenCalled();
    }

    // Whatever else was issued, every statement that reached the database was a SELECT.
    const sql = spies.writeSql();
    expect(sql.runner.length).toBeGreaterThan(0);
    expect(sql.runner.some((statement) => /FROM "milestones"/i.test(statement))).toBe(true);
    expect(sql.runner.some((statement) => /FROM "projects"/i.test(statement))).toBe(true);
    expect(sql.runner.filter((statement) => !isReadOnlySql(statement))).toEqual([]);
    expect(sql.manager.filter((statement) => !isReadOnlySql(statement))).toEqual([]);
    expect(sql.dataSource.filter((statement) => !isReadOnlySql(statement))).toEqual([]);
  });

  test('control: every spy fires when its mutation is performed (the guarantee is not vacuous)', async () => {
    const target = await seedProject({ name: 'Control target' });
    const removable = await seedProject({ name: 'Control removable' });
    const spies = installSpies(target, removable);

    for (const write of spies.writes) {
      write.spy.mockClear();
      // Some controls end in a TypeORM error after the spied entry point was entered
      // (e.g. soft-delete on a table without a deleted-at column); the call is still recorded.
      await write.trigger().catch(() => undefined);
      expect(write.spy, `${write.name} did not record a call`).toHaveBeenCalled();
    }

    // Raw SQL path: a write is visible to the statement log, and the classifier rejects it.
    spies.resetSql();
    await spies.rawQuery('UPDATE projects SET description = description WHERE id = $1', [target.id]);
    const sql = spies.writeSql();
    expect(sql.dataSource.some((statement) => !isReadOnlySql(statement))).toBe(true);
    expect(sql.manager.some((statement) => !isReadOnlySql(statement))).toBe(true);
    expect(sql.runner.some((statement) => /^\s*UPDATE\b/i.test(statement))).toBe(true);
    expect(sql.runner.filter((statement) => !isReadOnlySql(statement)).length).toBeGreaterThan(0);

    // A reset really clears the recorded calls, so the main test starts from a clean window.
    spies.writes.forEach(({ spy }) => spy.mockClear());
    spies.resetSql();
    expect(spies.writes.every(({ spy }) => spy.mock.calls.length === 0)).toBe(true);
    expect(spies.writeSql().runner).toEqual([]);
  });
});
