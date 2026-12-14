export type AiProvider = 'sandbox' | 'openai' | 'gemini';

export interface ColumnMeta {
  name: string;
  type: string;
  notNull: boolean;
  isPrimaryKey: boolean;
  isForeignKey: boolean;
  isIndexed: boolean;
}

export interface ForeignKeyMeta {
  column: string;
  referencesTable: string;
  referencesColumn: string;
}

export interface IndexMeta {
  name: string;
  unique: boolean;
  columns: string[];
}

export interface TableMeta {
  name: string;
  rowCount: number;
  columns: ColumnMeta[];
  foreignKeys: ForeignKeyMeta[];
  indexes: IndexMeta[];
  sampleRows: Record<string, unknown>[];
}

export interface SchemaMetadata {
  databaseName: string;
  tables: TableMeta[];
  totalRows: number;
}

export interface GuardrailCheck {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
}

export interface GuardrailReport {
  safe: boolean;
  normalizedSql: string;
  limitApplied: boolean;
  referencedTables: string[];
  blockedReason?: string;
  errorCode?:
    | 'SYNTAX_EMPTY'
    | 'MULTI_STATEMENT'
    | 'BLOCKED_MUTATION'
    | 'UNKNOWN_TABLE'
    | 'UNKNOWN_COLUMN';
  checks: GuardrailCheck[];
}

export interface ExplainStep {
  id: number;
  parent: number;
  detail: string;
  kind: 'index_search' | 'table_scan' | 'temp_btree' | 'other';
  tableName?: string;
}

export interface ExplainAnalysis {
  steps: ExplainStep[];
  hasTableScan: boolean;
  scannedTables: string[];
  recommendations: string[];
  suggestedIndexSql: string[];
}

export interface ChartConfig {
  type: 'bar' | 'line' | 'none';
  xKey: string;
  yKey: string;
  title: string;
}

export interface QueryResult {
  columns: string[];
  rows: Record<string, unknown>[];
  rowCount: number;
  executionMs: number;
}

export interface CopilotGeneration {
  sql: string;
  explanation: string;
  chartConfig: ChartConfig;
  optimizationTips: string[];
  confidence: number;
  referencedTables: string[];
  provider: AiProvider;
  model: string;
  tokens?: number;
  aiLatencyMs: number;
  repaired: boolean;
  repairAttempts: number;
}

export interface HistoryEntry {
  id: string;
  prompt: string;
  sql: string;
  safe: boolean;
  blockedReason?: string;
  rowCount: number;
  executionMs: number;
  aiLatencyMs: number;
  provider: AiProvider;
  repaired: boolean;
  timestamp: string;
}

export interface TelemetryStats {
  totalQueries: number;
  passedQueries: number;
  blockedQueries: number;
  repairedQueries: number;
  avgSqlMs: number;
  avgAiMs: number;
}

