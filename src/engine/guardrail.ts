import type { GuardrailCheck, GuardrailReport, SchemaMetadata } from '../types/index.ts';

const FORBIDDEN_KEYWORDS = [
  'INSERT',
  'UPDATE',
  'DELETE',
  'DROP',
  'ALTER',
  'CREATE',
  'REPLACE',
  'TRUNCATE',
  'ATTACH',
  'DETACH',
  'PRAGMA',
  'VACUUM',
  'REINDEX',
  'TRIGGER',
  'GRANT',
  'REVOKE',
] as const;

const SQL_CLAUSE_KEYWORDS = new Set([
  'ON',
  'USING',
  'WHERE',
  'GROUP',
  'ORDER',
  'HAVING',
  'LIMIT',
  'OFFSET',
  'UNION',
  'INTERSECT',
  'EXCEPT',
  'JOIN',
  'INNER',
  'LEFT',
  'RIGHT',
  'FULL',
  'CROSS',
  'NATURAL',
  'OUTER',
  'SET',
  'VALUES',
  'AS',
  'AND',
  'OR',
  'NOT',
  'CASE',
  'WHEN',
  'THEN',
  'ELSE',
  'END',
]);

/**
 * Strips SQL comments and replaces single-quoted string literals with empty placeholders
 * so keyword/table/column scanning is immune to strings like WHERE status = 'DELETE'.
 */
function sanitizeForInspection(sql: string): string {
  let out = '';
  let i = 0;
  const len = sql.length;

  while (i < len) {
    const ch = sql[i];
    const next = sql[i + 1];

    // Single-line comment --
    if (ch === '-' && next === '-') {
      while (i < len && sql[i] !== '\n') i++;
      out += ' ';
      continue;
    }

    // Block comment /* ... */
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < len && !(sql[i] === '*' && sql[i + 1] === '/')) i++;
      i += 2;
      out += ' ';
      continue;
    }

    // Single-quoted string literal '...'
    if (ch === "'") {
      i++;
      while (i < len) {
        if (sql[i] === "'" && sql[i + 1] === "'") {
          i += 2;
          continue;
        }
        if (sql[i] === "'") {
          i++;
          break;
        }
        i++;
      }
      out += "''";
      continue;
    }

    out += ch;
    i++;
  }

  return out;
}

function extractCteNames(sanitizedSql: string): Set<string> {
  const ctes = new Set<string>();
  const trimmed = sanitizedSql.trim();
  if (!/^WITH\b/i.test(trimmed)) return ctes;

  const ctePattern = /(?:^WITH\s+(?:RECURSIVE\s+)?|,\s*)([a-zA-Z_][a-zA-Z0-9_]*)\s+AS\s*\(/gi;
  let match: RegExpExecArray | null;
  while ((match = ctePattern.exec(trimmed)) !== null) {
    ctes.add(match[1].toLowerCase());
  }
  return ctes;
}

function extractTableAndAliasMap(
  sanitizedSql: string,
  cteNames: Set<string>
): { referencedTables: string[]; aliasToTable: Map<string, string> } {
  const referencedSet = new Set<string>();
  const aliasToTable = new Map<string, string>();

  // Match FROM/JOIN followed by an unparenthesized table identifier and optional alias
  const tableRefRegex =
    /\b(?:FROM|JOIN)\s+(?!\()(?:"?([a-zA-Z_][a-zA-Z0-9_]*)"?)(?:\s+(?:AS\s+)?(?:"?([a-zA-Z_][a-zA-Z0-9_]*)"?))?/gi;

  let match: RegExpExecArray | null;
  while ((match = tableRefRegex.exec(sanitizedSql)) !== null) {
    const rawTable = match[1];
    if (!rawTable) continue;
    const tableLower = rawTable.toLowerCase();

    if (cteNames.has(tableLower)) continue;

    referencedSet.add(tableLower);
    aliasToTable.set(tableLower, tableLower);

    const maybeAlias = match[2];
    if (maybeAlias && !SQL_CLAUSE_KEYWORDS.has(maybeAlias.toUpperCase())) {
      aliasToTable.set(maybeAlias.toLowerCase(), tableLower);
    }
  }

  return {
    referencedTables: Array.from(referencedSet),
    aliasToTable,
  };
}

function findUnknownQualifiedColumns(
  sanitizedSql: string,
  aliasToTable: Map<string, string>,
  tableColumnMap: Map<string, Set<string>>
): string[] {
  const unknown: string[] = [];
  const qualifiedRegex = /\b([a-zA-Z_][a-zA-Z0-9_]*)\.([a-zA-Z_][a-zA-Z0-9_]*)\b/g;

  let match: RegExpExecArray | null;
  while ((match = qualifiedRegex.exec(sanitizedSql)) !== null) {
    const qualifier = match[1].toLowerCase();
    const column = match[2].toLowerCase();
    const resolvedTable = aliasToTable.get(qualifier);

    if (!resolvedTable) continue;
    const cols = tableColumnMap.get(resolvedTable);
    if (cols && !cols.has(column)) {
      unknown.push(`${match[1]}.${match[2]}`);
    }
  }

  return Array.from(new Set(unknown));
}

export function validateSqlGuardrail(
  rawSql: string,
  schema: SchemaMetadata,
  defaultLimit = 250
): GuardrailReport {
  const trimmed = rawSql.trim();
  const sanitized = sanitizeForInspection(trimmed).trim();

  const buildFailure = (
    errorCode: GuardrailReport['errorCode'],
    blockedReason: string,
    failedCheckId: string,
    referencedTables: string[] = []
  ): GuardrailReport => {
    const checkDefs: Array<{ id: string; label: string; okDetail: string }> = [
      { id: 'read_only', label: 'Read-Only Verified', okDetail: 'Only SELECT / WITH statements permitted' },
      { id: 'single_stmt', label: 'Single Statement', okDetail: 'Multi-statement chaining blocked' },
      { id: 'schema_grounded', label: 'Schema Grounded', okDetail: 'All tables and qualified columns exist' },
      { id: 'row_limit', label: 'Row Limit Guard', okDetail: `Bounded to <= ${defaultLimit} rows` },
    ];

    const failedIdx = checkDefs.findIndex((c) => c.id === failedCheckId);
    const checks: GuardrailCheck[] = checkDefs.map((def, idx) => ({
      id: def.id,
      label: def.label,
      passed: idx < failedIdx,
      detail: idx === failedIdx ? blockedReason : idx < failedIdx ? def.okDetail : 'Skipped after earlier block',
    }));

    return {
      safe: false,
      normalizedSql: trimmed,
      limitApplied: false,
      referencedTables,
      blockedReason,
      errorCode,
      checks,
    };
  };

  if (!sanitized) {
    return buildFailure('SYNTAX_EMPTY', 'Query is empty.', 'read_only');
  }

  // 1. Check multi-statement chaining (any semicolon followed by non-whitespace)
  const withoutTrailingSemi = sanitized.replace(/;+\s*$/, '');
  if (withoutTrailingSemi.includes(';')) {
    return buildFailure(
      'MULTI_STATEMENT',
      'Blocked multiple SQL statements in a single request.',
      'single_stmt'
    );
  }

  // 2. Check read-only leading statement & forbidden keywords
  const startsReadOnly = /^(SELECT|WITH)\b/i.test(withoutTrailingSemi);
  const forbiddenRegex = new RegExp(`\\b(${FORBIDDEN_KEYWORDS.join('|')})\\b`, 'i');
  const forbiddenMatch = withoutTrailingSemi.match(forbiddenRegex);

  if (!startsReadOnly || forbiddenMatch) {
    const keyword = forbiddenMatch ? forbiddenMatch[1].toUpperCase() : 'NON-SELECT';
    return buildFailure(
      'BLOCKED_MUTATION',
      `Blocked ${keyword} operation: QueryPilot enforces strictly read-only SELECT queries.`,
      'read_only'
    );
  }

  // 3. Schema grounding: verify tables & qualified columns exist in live schema
  const tableMap = new Map(schema.tables.map((t) => [t.name.toLowerCase(), t]));
  const tableColumnMap = new Map(
    schema.tables.map((t) => [t.name.toLowerCase(), new Set(t.columns.map((c) => c.name.toLowerCase()))])
  );

  const cteNames = extractCteNames(withoutTrailingSemi);
  const { referencedTables, aliasToTable } = extractTableAndAliasMap(withoutTrailingSemi, cteNames);

  const unknownTables = referencedTables.filter((t) => !tableMap.has(t));
  if (unknownTables.length > 0) {
    return buildFailure(
      'UNKNOWN_TABLE',
      `Hallucinated or unknown table(s): ${unknownTables.join(', ')}.`,
      'schema_grounded',
      referencedTables
    );
  }

  const unknownCols = findUnknownQualifiedColumns(withoutTrailingSemi, aliasToTable, tableColumnMap);
  if (unknownCols.length > 0) {
    return buildFailure(
      'UNKNOWN_COLUMN',
      `Hallucinated or unknown column(s): ${unknownCols.join(', ')}.`,
      'schema_grounded',
      referencedTables
    );
  }

  // 4. Auto-apply LIMIT guard if missing
  const hasLimit = /\bLIMIT\s+\d+/i.test(withoutTrailingSemi);
  const cleanRawNoSemi = trimmed.replace(/;+\s*$/, '');
  const normalizedSql = hasLimit ? `${cleanRawNoSemi};` : `${cleanRawNoSemi}\nLIMIT ${defaultLimit};`;

  const checks: GuardrailCheck[] = [
    { id: 'read_only', label: 'Read-Only Verified', passed: true, detail: 'Read-only SELECT / WITH query' },
    { id: 'single_stmt', label: 'Single Statement', passed: true, detail: 'Zero chained statements' },
    {
      id: 'schema_grounded',
      label: 'Schema Grounded',
      passed: true,
      detail:
        referencedTables.length > 0
          ? `Verified ${referencedTables.join(', ')}`
          : 'No table hallucinations detected',
    },
    {
      id: 'row_limit',
      label: 'Row Limit Guard',
      passed: true,
      detail: hasLimit ? 'Explicit LIMIT detected' : `Auto-capped at LIMIT ${defaultLimit}`,
    },
  ];

  return {
    safe: true,
    normalizedSql,
    limitApplied: !hasLimit,
    referencedTables,
    checks,
  };
}

