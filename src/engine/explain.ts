import type { ExplainAnalysis, ExplainStep, SchemaMetadata } from '../types/index.ts';

const LARGE_TABLES = new Set(['transactions', 'payouts', 'webhook_events']);

export function analyzeExplainPlan(
  sql: string,
  steps: ExplainStep[],
  schema: SchemaMetadata
): ExplainAnalysis {
  const scannedTables = Array.from(
    new Set(
      steps
        .filter((s) => s.kind === 'table_scan' && s.tableName)
        .map((s) => s.tableName as string)
    )
  );

  const hasTableScan = scannedTables.length > 0;
  const recommendations: string[] = [];
  const suggestedIndexSql: string[] = [];
  const tableMap = new Map(schema.tables.map((t) => [t.name.toLowerCase(), t]));

  for (const tableName of scannedTables) {
    const tableMeta = tableMap.get(tableName.toLowerCase());
    if (!tableMeta) continue;

    // Look for WHERE / GROUP BY / JOIN columns referencing this table that aren't indexed yet
    const candidateCols = tableMeta.columns.filter((col) => {
      if (col.isIndexed) return false;
      const colRegex = new RegExp(`\\b(?:${tableName}\\.)?${col.name}\\b`, 'i');
      return colRegex.test(sql);
    });

    const targetCol = candidateCols.find((c) => !c.isPrimaryKey);
    if (targetCol && LARGE_TABLES.has(tableName.toLowerCase())) {
      recommendations.push(
        `Full table scan detected on "${tableName}" (${tableMeta.rowCount.toLocaleString()} rows). Indexing "${targetCol.name}" avoids scanning every row.`
      );
      suggestedIndexSql.push(
        `CREATE INDEX IF NOT EXISTS idx_${tableName}_${targetCol.name} ON ${tableName}(${targetCol.name});`
      );
    } else if (LARGE_TABLES.has(tableName.toLowerCase())) {
      recommendations.push(
        `Full table scan on "${tableName}" (${tableMeta.rowCount.toLocaleString()} rows) — consider adding a covering composite index for this filter.`
      );
    }
  }

  if (recommendations.length === 0) {
    const usesIndex = steps.some((s) => s.kind === 'index_search');
    recommendations.push(
      usesIndex
        ? 'Optimal query plan: SQLite uses an existing index search with minimal row reads.'
        : 'Lightweight query plan: small lookup footprint with no expensive unindexed scans.'
    );
  }

  return {
    steps,
    hasTableScan,
    scannedTables,
    recommendations,
    suggestedIndexSql,
  };
}

