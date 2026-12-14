import { describe, expect, it } from 'vitest';
import { executeReadOnlyQuery, initDatabase, resetDatabase } from '../src/db/sqlite.ts';
import { importCsvIntoDatabase, importJsonIntoDatabase, parseCsv } from '../src/db/importer.ts';
import { introspectSchema } from '../src/engine/introspector.ts';
import { validateSqlGuardrail } from '../src/engine/guardrail.ts';
import { generateSandboxQuery } from '../src/ai/sandbox.ts';

describe('Bring-Your-Own-Data Importer (CSV & JSON)', () => {
  it('parses RFC 4180 CSV with quoted commas, escaped quotes, and messy headers', () => {
    const csv = `\uFEFF"Order ID","Customer, Name",Amount USD,"Order ID"\r\n101,"Acme, ""Corp""",249.50,dup1\r\n102,"Beta Labs",99.00,dup2\r\n`;
    const parsed = parseCsv(csv);

    expect(parsed.headers).toEqual(['order_id', 'customer_name', 'amount_usd', 'order_id_2']);
    expect(parsed.rows).toEqual([
      ['101', 'Acme, "Corp"', '249.50', 'dup1'],
      ['102', 'Beta Labs', '99.00', 'dup2'],
    ]);
  });

  it('imports CSV with inferred types, introspects it, and answers custom Demo mode queries', async () => {
    const db = await resetDatabase();
    const csv = [
      'region,orders,revenue_usd',
      'Lagos,42,12500.50',
      'Abuja,28,8400.25',
      'Accra,15,4100.00',
    ].join('\n');

    const res = importCsvIntoDatabase(db, '2026-regional-sales.csv', csv);
    expect(res.tableName).toBe('t_2026_regional_sales');
    expect(res.rowCount).toBe(3);
    expect(res.columnCount).toBe(3);

    const schema = introspectSchema(db);
    const importedTable = schema.tables.find((t) => t.name === 't_2026_regional_sales');
    expect(importedTable).toBeDefined();
    expect(importedTable?.columns.map((c) => c.type)).toEqual(['TEXT', 'INTEGER', 'REAL']);

    const gen = generateSandboxQuery('total revenue by region in t_2026_regional_sales', schema);
    const report = validateSqlGuardrail(gen.sql, schema);
    expect(report.safe).toBe(true);

    const queryOut = executeReadOnlyQuery(db, report.normalizedSql);
    expect(queryOut.rowCount).toBe(3);
    expect(queryOut.rows[0]?.region).toBe('Lagos');
  });

  it('imports JSON array records with nested objects cleanly', async () => {
    const db = await initDatabase();
    const json = JSON.stringify([
      { id: 1, plan: 'Pro', mrr: 199, meta: { region: 'NG' } },
      { id: 2, plan: 'Starter', mrr: 49, meta: { region: 'GH' } },
    ]);

    const res = importJsonIntoDatabase(db, 'custom-plans.json', json);
    expect(res.tableName).toBe('custom_plans');
    expect(res.rowCount).toBe(2);

    const out = executeReadOnlyQuery(db, 'SELECT plan, mrr FROM custom_plans ORDER BY mrr DESC LIMIT 10;');
    expect(out.rows[0]?.plan).toBe('Pro');
    expect(out.rows[0]?.mrr).toBe(199);
  });
});

