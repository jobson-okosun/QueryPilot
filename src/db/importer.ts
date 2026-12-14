import type { Database } from 'sql.js';

export interface ImportResult {
  tableName: string;
  rowCount: number;
  columnCount: number;
}

export function sanitizeIdentifier(raw: string, fallback: string): string {
  const withoutExt = raw.replace(/\.[^.]+$/, '');
  let cleaned = withoutExt
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');

  if (!cleaned) cleaned = fallback;
  if (/^[0-9]/.test(cleaned)) cleaned = `t_${cleaned}`;
  return cleaned;
}

function deduplicateIdentifiers(rawNames: string[], prefix: string): string[] {
  const seen = new Map<string, number>();
  return rawNames.map((raw, idx) => {
    const base = sanitizeIdentifier(raw, `${prefix}_${idx + 1}`);
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return count === 0 ? base : `${base}_${count + 1}`;
  });
}

export function parseCsv(text: string): { headers: string[]; rows: string[][] } {
  const cleaned = text.replace(/^\uFEFF/, '');
  const records: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    const next = cleaned[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field.trim());
      if (row.some((cell) => cell !== '')) records.push(row);
      row = [];
      field = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field.trim());
      if (row.some((cell) => cell !== '')) records.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  row.push(field.trim());
  if (row.some((cell) => cell !== '')) {
    records.push(row);
  }

  if (records.length === 0) {
    throw new Error('CSV file is empty.');
  }

  const headers = deduplicateIdentifiers(records[0], 'col');
  const dataRows = records.slice(1).map((r) =>
    headers.map((_, colIdx) => (colIdx < r.length ? r[colIdx] : ''))
  );

  if (dataRows.length === 0) {
    throw new Error('CSV file has headers but no data rows.');
  }

  return { headers, rows: dataRows };
}

export function inferColumnType(values: string[]): 'INTEGER' | 'REAL' | 'TEXT' {
  const sample = values.filter((v) => v !== '' && v !== null && v !== undefined).slice(0, 200);
  if (sample.length === 0) return 'TEXT';

  const allInt = sample.every((v) => /^-?\d+$/.test(v));
  if (allInt) return 'INTEGER';

  const allReal = sample.every((v) => /^-?\d+(?:\.\d+)?$/.test(v));
  if (allReal) return 'REAL';

  return 'TEXT';
}

function insertTableData(
  db: Database,
  tableName: string,
  columns: string[],
  types: Array<'INTEGER' | 'REAL' | 'TEXT'>,
  rows: unknown[][]
): ImportResult {
  const colDefs = columns.map((c, idx) => `"${c}" ${types[idx]}`).join(', ');
  const placeholders = columns.map(() => '?').join(', ');
  const quotedCols = columns.map((c) => `"${c}"`).join(', ');

  db.run('BEGIN TRANSACTION;');
  try {
    db.run(`DROP TABLE IF EXISTS "${tableName}";`);
    db.run(`CREATE TABLE "${tableName}" (${colDefs});`);

    const stmt = db.prepare(`INSERT INTO "${tableName}" (${quotedCols}) VALUES (${placeholders});`);
    try {
      for (const r of rows) {
        const coerced = r.map((val, idx) => {
          if (val === '' || val === null || val === undefined) return null;
          if (types[idx] === 'INTEGER') return Number.parseInt(String(val), 10);
          if (types[idx] === 'REAL') return Number.parseFloat(String(val));
          return String(val);
        });
        stmt.run(coerced);
      }
    } finally {
      stmt.free();
    }
    db.run('COMMIT;');
  } catch (err) {
    db.run('ROLLBACK;');
    throw err;
  }

  return {
    tableName,
    rowCount: rows.length,
    columnCount: columns.length,
  };
}

export function importCsvIntoDatabase(
  db: Database,
  filename: string,
  csvText: string
): ImportResult {
  const tableName = sanitizeIdentifier(filename, 'uploaded_data');
  const { headers, rows } = parseCsv(csvText);

  const types = headers.map((_, colIdx) =>
    inferColumnType(rows.map((r) => r[colIdx] ?? ''))
  );

  return insertTableData(db, tableName, headers, types, rows);
}

export function importJsonIntoDatabase(
  db: Database,
  filename: string,
  jsonText: string
): ImportResult {
  const parsed: unknown = JSON.parse(jsonText.replace(/^\uFEFF/, ''));

  let items: unknown[] | null = null;
  if (Array.isArray(parsed)) {
    items = parsed;
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.data)) items = obj.data;
    else {
      const firstArr = Object.values(obj).find((v) => Array.isArray(v));
      if (Array.isArray(firstArr)) items = firstArr;
    }
  }

  if (!items || items.length === 0) {
    throw new Error('JSON file must contain a non-empty array of records.');
  }

  const objects = items.filter(
    (item): item is Record<string, unknown> =>
      Boolean(item) && typeof item === 'object' && !Array.isArray(item)
  );

  if (objects.length === 0) {
    throw new Error('JSON records must be objects with key/value properties.');
  }

  const rawKeySet = new Set<string>();
  for (const obj of objects) {
    Object.keys(obj).forEach((k) => rawKeySet.add(k));
  }
  const rawKeys = Array.from(rawKeySet);
  const columns = deduplicateIdentifiers(rawKeys, 'col');

  const stringRows = objects.map((obj) =>
    rawKeys.map((k) => {
      const val = obj[k];
      if (val === null || val === undefined) return '';
      if (typeof val === 'object') return JSON.stringify(val);
      return String(val);
    })
  );

  const types = columns.map((_, colIdx) =>
    inferColumnType(stringRows.map((r) => r[colIdx] ?? ''))
  );

  const tableName = sanitizeIdentifier(filename, 'uploaded_json');
  return insertTableData(db, tableName, columns, types, stringRows);
}

