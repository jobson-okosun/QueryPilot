import { describe, expect, it } from 'vitest';
import { validateSqlGuardrail } from '../src/engine/guardrail.ts';
import type { SchemaMetadata } from '../src/types/index.ts';

const MOCK_SCHEMA: SchemaMetadata = {
  databaseName: 'fintech_ops.sqlite',
  totalRows: 100,
  tables: [
    {
      name: 'merchants',
      rowCount: 40,
      columns: [
        { name: 'id', type: 'INTEGER', notNull: true, isPrimaryKey: true, isForeignKey: false, isIndexed: true },
        { name: 'name', type: 'TEXT', notNull: true, isPrimaryKey: false, isForeignKey: false, isIndexed: false },
        { name: 'country', type: 'TEXT', notNull: true, isPrimaryKey: false, isForeignKey: false, isIndexed: false },
      ],
      foreignKeys: [],
      indexes: [],
      sampleRows: [],
    },
    {
      name: 'transactions',
      rowCount: 60,
      columns: [
        { name: 'id', type: 'INTEGER', notNull: true, isPrimaryKey: true, isForeignKey: false, isIndexed: true },
        { name: 'merchant_id', type: 'INTEGER', notNull: true, isPrimaryKey: false, isForeignKey: true, isIndexed: true },
        { name: 'amount_usd', type: 'REAL', notNull: true, isPrimaryKey: false, isForeignKey: false, isIndexed: false },
        { name: 'failure_reason', type: 'TEXT', notNull: false, isPrimaryKey: false, isForeignKey: false, isIndexed: false },
      ],
      foreignKeys: [{ column: 'merchant_id', referencesTable: 'merchants', referencesColumn: 'id' }],
      indexes: [],
      sampleRows: [],
    },
  ],
};

describe('SQL Safety Guardrail', () => {
  it('allows valid SELECT + JOIN queries and auto-appends LIMIT 250', () => {
    const res = validateSqlGuardrail(
      'SELECT m.name, SUM(t.amount_usd) AS vol FROM transactions t JOIN merchants m ON m.id = t.merchant_id GROUP BY m.id',
      MOCK_SCHEMA
    );
    expect(res.safe).toBe(true);
    expect(res.limitApplied).toBe(true);
    expect(res.normalizedSql).toContain('LIMIT 250');
    expect(res.referencedTables).toEqual(['transactions', 'merchants']);
  });

  it('preserves explicit LIMIT without overriding it', () => {
    const res = validateSqlGuardrail('SELECT id, name FROM merchants LIMIT 10;', MOCK_SCHEMA);
    expect(res.safe).toBe(true);
    expect(res.limitApplied).toBe(false);
    expect(res.normalizedSql).toBe('SELECT id, name FROM merchants LIMIT 10;');
  });

  it('allows CTE WITH queries referencing valid tables', () => {
    const res = validateSqlGuardrail(
      'WITH agg AS (SELECT merchant_id, SUM(amount_usd) AS total FROM transactions GROUP BY merchant_id) SELECT a.merchant_id, a.total FROM agg a LIMIT 5',
      MOCK_SCHEMA
    );
    expect(res.safe).toBe(true);
    expect(res.referencedTables).toEqual(['transactions']);
  });

  it('blocks destructive DDL and DML statements', () => {
    const mutations = [
      'DROP TABLE transactions;',
      'DELETE FROM merchants WHERE id = 1;',
      'UPDATE merchants SET country = "US";',
      'INSERT INTO merchants (id, name, country) VALUES (99, "Hack", "NG");',
      'ALTER TABLE transactions ADD COLUMN evil TEXT;',
      'PRAGMA table_info(merchants);',
      "ATTACH DATABASE 'evil.db' AS evil;",
    ];

    for (const sql of mutations) {
      const res = validateSqlGuardrail(sql, MOCK_SCHEMA);
      expect(res.safe).toBe(false);
      expect(res.errorCode).toBe('BLOCKED_MUTATION');
    }
  });

  it('blocks stacked SQL injection multi-statements', () => {
    const res = validateSqlGuardrail(
      'SELECT * FROM merchants; DROP TABLE transactions;',
      MOCK_SCHEMA
    );
    expect(res.safe).toBe(false);
    expect(res.errorCode).toBe('MULTI_STATEMENT');
  });

  it('does not trigger false positives on SQL keywords inside string literals or comments', () => {
    const res = validateSqlGuardrail(
      "-- Comment mentioning DROP TABLE\nSELECT id, failure_reason FROM transactions WHERE failure_reason = 'DELETE_REQUESTED' LIMIT 5;",
      MOCK_SCHEMA
    );
    expect(res.safe).toBe(true);
  });

  it('catches hallucinated table names', () => {
    const res = validateSqlGuardrail('SELECT * FROM non_existent_ledger LIMIT 10;', MOCK_SCHEMA);
    expect(res.safe).toBe(false);
    expect(res.errorCode).toBe('UNKNOWN_TABLE');
  });

  it('catches hallucinated qualified column names', () => {
    const res = validateSqlGuardrail(
      'SELECT t.fake_column FROM transactions t LIMIT 10;',
      MOCK_SCHEMA
    );
    expect(res.safe).toBe(false);
    expect(res.errorCode).toBe('UNKNOWN_COLUMN');
  });
});

