import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js';
import type { ExplainStep, QueryResult } from '../types/index.ts';
import { seedDatabase } from './seed.ts';

let sqlModulePromise: Promise<SqlJsStatic> | null = null;
let dbInstance: Database | null = null;

function loadSqlJs(): Promise<SqlJsStatic> {
  if (sqlModulePromise) return sqlModulePromise;
  const loader =
    typeof window !== 'undefined'
      ? initSqlJs({
          locateFile: () => '/sql-wasm.wasm',
        })
      : initSqlJs();
  sqlModulePromise = loader;
  return loader;
}

export async function initDatabase(): Promise<Database> {
  if (dbInstance) return dbInstance;
  const SQL = await loadSqlJs();
  const db = new SQL.Database();
  seedDatabase(db);
  dbInstance = db;
  return db;
}

export async function resetDatabase(): Promise<Database> {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
  return initDatabase();
}

export async function loadDatabaseFromBytes(bytes: Uint8Array): Promise<Database> {
  const SQL = await loadSqlJs();
  const nextDb = new SQL.Database(bytes);

  const stmt = nextDb.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%';"
  );
  let tableCount = 0;
  try {
    while (stmt.step()) tableCount++;
  } finally {
    stmt.free();
  }

  if (tableCount === 0) {
    nextDb.close();
    throw new Error('The uploaded SQLite file contains no user tables.');
  }

  if (dbInstance) {
    dbInstance.close();
  }
  dbInstance = nextDb;
  return nextDb;
}

export function executeReadOnlyQuery(db: Database, safeSql: string): QueryResult {
  const start = performance.now();
  const stmt = db.prepare(safeSql);
  const columns = stmt.getColumnNames();
  const rows: Record<string, unknown>[] = [];

  try {
    while (stmt.step()) {
      rows.push(stmt.getAsObject());
    }
  } finally {
    stmt.free();
  }

  const executionMs = Number((performance.now() - start).toFixed(2));
  return {
    columns,
    rows,
    rowCount: rows.length,
    executionMs,
  };
}

export function runExplainQueryPlan(db: Database, safeSql: string): ExplainStep[] {
  const clean = safeSql.trim().replace(/;+\s*$/, '');
  const stmt = db.prepare(`EXPLAIN QUERY PLAN ${clean}`);
  const steps: ExplainStep[] = [];

  try {
    while (stmt.step()) {
      const row = stmt.getAsObject() as Record<string, unknown>;
      const detail = String(row.detail ?? '');
      const upper = detail.toUpperCase();

      let kind: ExplainStep['kind'] = 'other';
      if (upper.includes('USING INDEX') || upper.includes('USING COVERING INDEX') || upper.includes('USING INTEGER PRIMARY KEY')) {
        kind = 'index_search';
      } else if (upper.includes('SCAN ')) {
        kind = 'table_scan';
      } else if (upper.includes('USE TEMP B-TREE')) {
        kind = 'temp_btree';
      }

      const tableMatch = detail.match(/(?:SCAN|SEARCH)\s+([a-zA-Z_][a-zA-Z0-9_]*)/i);
      steps.push({
        id: Number(row.id ?? steps.length),
        parent: Number(row.parent ?? 0),
        detail,
        kind,
        tableName: tableMatch?.[1],
      });
    }
  } finally {
    stmt.free();
  }

  return steps;
}

