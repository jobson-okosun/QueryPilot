import type { Database } from 'sql.js';
import type {
  ColumnMeta,
  ForeignKeyMeta,
  IndexMeta,
  SchemaMetadata,
  TableMeta,
} from '../types/index.ts';

function queryRows(db: Database, sql: string): Record<string, unknown>[] {
  const stmt = db.prepare(sql);
  const rows: Record<string, unknown>[] = [];
  try {
    while (stmt.step()) {
      rows.push(stmt.getAsObject());
    }
  } finally {
    stmt.free();
  }
  return rows;
}

export function introspectSchema(
  db: Database,
  databaseName = 'fintech_ops.sqlite'
): SchemaMetadata {
  const tableRows = queryRows(
    db,
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name;"
  );

  const tables: TableMeta[] = [];
  let totalRows = 0;

  for (const tRow of tableRows) {
    const tableName = String(tRow.name);

    const fkRows = queryRows(db, `PRAGMA foreign_key_list("${tableName}");`);
    const foreignKeys: ForeignKeyMeta[] = fkRows.map((fk) => ({
      column: String(fk.from),
      referencesTable: String(fk.table),
      referencesColumn: String(fk.to),
    }));
    const fkCols = new Set(foreignKeys.map((fk) => fk.column));

    const idxListRows = queryRows(db, `PRAGMA index_list("${tableName}");`);
    const indexes: IndexMeta[] = [];
    const indexedCols = new Set<string>();

    for (const idx of idxListRows) {
      const idxName = String(idx.name);
      const infoRows = queryRows(db, `PRAGMA index_info("${idxName}");`);
      const cols = infoRows.map((c) => String(c.name)).filter(Boolean);
      cols.forEach((c) => indexedCols.add(c));
      indexes.push({
        name: idxName,
        unique: Number(idx.unique) === 1,
        columns: cols,
      });
    }

    const colRows = queryRows(db, `PRAGMA table_info("${tableName}");`);
    const columns: ColumnMeta[] = colRows.map((col) => {
      const name = String(col.name);
      const isPk = Number(col.pk) > 0;
      return {
        name,
        type: String(col.type || 'TEXT'),
        notNull: Number(col.notnull) === 1,
        isPrimaryKey: isPk,
        isForeignKey: fkCols.has(name),
        isIndexed: isPk || indexedCols.has(name),
      };
    });

    const countRes = queryRows(db, `SELECT COUNT(*) AS cnt FROM "${tableName}";`);
    const rowCount = Number(countRes[0]?.cnt ?? 0);
    totalRows += rowCount;

    const sampleRows = queryRows(db, `SELECT * FROM "${tableName}" LIMIT 2;`);

    tables.push({
      name: tableName,
      rowCount,
      columns,
      foreignKeys,
      indexes,
      sampleRows,
    });
  }

  return {
    databaseName,
    tables,
    totalRows,
  };
}

export function buildSchemaPromptContext(schema: SchemaMetadata): string {
  return schema.tables
    .map((table) => {
      const colSummary = table.columns
        .map((col) => {
          const flags = [
            col.isPrimaryKey ? 'PK' : '',
            col.isForeignKey ? 'FK' : '',
            col.isIndexed && !col.isPrimaryKey ? 'IDX' : '',
          ]
            .filter(Boolean)
            .join(',');
          return `  - ${col.name} (${col.type}${flags ? `, ${flags}` : ''})`;
        })
        .join('\n');

      const fkLines =
        table.foreignKeys.length > 0
          ? `  Foreign Keys: ${table.foreignKeys
              .map((fk) => `${fk.column} -> ${fk.referencesTable}.${fk.referencesColumn}`)
              .join('; ')}`
          : '';

      const sampleLine =
        table.sampleRows.length > 0
          ? `  Sample: ${JSON.stringify(table.sampleRows[0])}`
          : '';

      return [`TABLE ${table.name} (${table.rowCount} rows):`, colSummary, fkLines, sampleLine]
        .filter(Boolean)
        .join('\n');
    })
    .join('\n\n');
}

