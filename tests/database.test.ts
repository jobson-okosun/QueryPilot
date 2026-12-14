import { describe, expect, it } from 'vitest';
import { executeReadOnlyQuery, initDatabase, runExplainQueryPlan } from '../src/db/sqlite.ts';
import { introspectSchema } from '../src/engine/introspector.ts';
import { validateSqlGuardrail } from '../src/engine/guardrail.ts';
import { analyzeExplainPlan } from '../src/engine/explain.ts';
import { CURATED_PROMPTS, generateSandboxQuery } from '../src/ai/sandbox.ts';

describe('SQLite Seed, Introspector, and Curated Sandbox Pipeline', () => {
  it('seeds all 6 relational tables and introspects metadata accurately', async () => {
    const db = await initDatabase();
    const schema = introspectSchema(db);

    expect(schema.tables.map((t) => t.name)).toEqual([
      'merchants',
      'payouts',
      'subscriptions',
      'transactions',
      'users',
      'webhook_events',
    ]);
    expect(schema.totalRows).toBe(2190);

    const txTable = schema.tables.find((t) => t.name === 'transactions');
    expect(txTable?.rowCount).toBe(1200);
    expect(txTable?.foreignKeys[0]?.referencesTable).toBe('merchants');
  });

  it('validates and executes every curated analytical prompt against live SQLite', async () => {
    const db = await initDatabase();
    const schema = introspectSchema(db);

    for (const item of CURATED_PROMPTS) {
      const gen = generateSandboxQuery(item.prompt, schema);
      const report = validateSqlGuardrail(gen.sql, schema);

      if (item.isGuardrailTest) {
        expect(report.safe).toBe(false);
        expect(report.errorCode).toBe('BLOCKED_MUTATION');
        continue;
      }

      expect(report.safe).toBe(true);
      const result = executeReadOnlyQuery(db, report.normalizedSql);
      expect(result.rows.length).toBeGreaterThan(0);

      const planSteps = runExplainQueryPlan(db, report.normalizedSql);
      expect(planSteps.length).toBeGreaterThan(0);

      const analysis = analyzeExplainPlan(report.normalizedSql, planSteps, schema);
      expect(analysis.recommendations.length).toBeGreaterThan(0);
    }
  });
});

