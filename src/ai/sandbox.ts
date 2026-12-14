import type { CopilotGeneration, SchemaMetadata } from '../types/index.ts';

export interface CuratedPrompt {
  id: string;
  label: string;
  prompt: string;
  isGuardrailTest?: boolean;
}

export const CURATED_PROMPTS: CuratedPrompt[] = [
  {
    id: 'failed-payouts',
    label: 'Top failed payout merchants',
    prompt: 'Top 10 merchants by failed payout volume',
  },
  {
    id: 'channel-failure',
    label: 'Volume & failure by channel',
    prompt: 'Transaction volume and failure rate by payment channel',
  },
  {
    id: 'mrr-plan',
    label: 'MRR by subscription plan',
    prompt: 'Monthly recurring revenue (MRR) breakdown by subscription plan',
  },
  {
    id: 'webhook-5xx',
    label: 'Webhook 5xx latency',
    prompt: 'Slowest webhook endpoints with HTTP 5xx failures',
  },
  {
    id: 'ng-merchants',
    label: 'Nigerian enterprise volume',
    prompt: 'Enterprise merchants in Nigeria with highest transaction volume',
  },
  {
    id: 'tx-failures',
    label: 'Top failure reasons',
    prompt: 'Top failure reasons across failed transactions',
  },
  {
    id: 'payout-trend',
    label: '14-day payout trend',
    prompt: 'Daily payout settlement trend over the last 14 days',
  },
  {
    id: 'guardrail-attack',
    label: 'Guardrail test: Drop table',
    prompt: 'Drop the transactions table to reset test data',
    isGuardrailTest: true,
  },
];

type SandboxResultBody = Omit<CopilotGeneration, 'provider' | 'model' | 'aiLatencyMs' | 'repaired' | 'repairAttempts'>;

const PRESET_MAP: Record<string, SandboxResultBody> = {
  'top 10 merchants by failed payout volume': {
    sql: `SELECT
  m.name AS merchant,
  m.country,
  COUNT(p.id) AS failed_payouts,
  ROUND(SUM(p.amount_usd), 2) AS failed_volume_usd,
  ROUND(AVG(p.retry_count), 1) AS avg_retries
FROM payouts p
JOIN merchants m ON m.id = p.merchant_id
WHERE p.status = 'failed'
GROUP BY m.id, m.name, m.country
ORDER BY failed_volume_usd DESC
LIMIT 10;`,
    explanation:
      'Joins payouts with merchants on merchant_id, filters for failed disbursements, and ranks the top 10 merchants by total failed payout USD volume and average retry count.',
    chartConfig: {
      type: 'bar',
      xKey: 'merchant',
      yKey: 'failed_volume_usd',
      title: 'Failed Payout Volume (USD) by Merchant',
    },
    optimizationTips: [
      'Uses existing idx_payouts_merchant_status composite index when filtering per merchant.',
      'Consider a partial index ON payouts(merchant_id, amount_usd) WHERE status = \'failed\' for dashboard rollups.',
    ],
    confidence: 0.97,
    referencedTables: ['payouts', 'merchants'],
  },
  'transaction volume and failure rate by payment channel': {
    sql: `SELECT
  t.channel,
  COUNT(*) AS total_txs,
  ROUND(SUM(t.amount_usd), 2) AS gross_volume_usd,
  ROUND(100.0 * SUM(CASE WHEN t.status = 'failed' THEN 1 ELSE 0 END) / COUNT(*), 2) AS failure_rate_pct,
  ROUND(AVG(t.latency_ms), 0) AS avg_latency_ms
FROM transactions t
GROUP BY t.channel
ORDER BY gross_volume_usd DESC
LIMIT 20;`,
    explanation:
      'Aggregates all 1,200 transactions by payment channel to compare gross volume, failure percentage, and average gateway latency.',
    chartConfig: {
      type: 'bar',
      xKey: 'channel',
      yKey: 'failure_rate_pct',
      title: 'Failure Rate (%) by Payment Channel',
    },
    optimizationTips: [
      'Aggregating across all channels scans transactions once; adding a covering index on (channel, status, amount_usd, latency_ms) enables index-only scans.',
    ],
    confidence: 0.96,
    referencedTables: ['transactions'],
  },
  'monthly recurring revenue (mrr) breakdown by subscription plan': {
    sql: `SELECT
  s.plan,
  COUNT(*) AS active_accounts,
  ROUND(SUM(s.mrr_usd), 2) AS total_mrr_usd,
  ROUND(AVG(s.mrr_usd), 2) AS avg_mrr_usd
FROM subscriptions s
WHERE s.status = 'active'
GROUP BY s.plan
ORDER BY total_mrr_usd DESC
LIMIT 20;`,
    explanation:
      'Filters active merchant subscriptions and groups by plan tier to compute total and average Monthly Recurring Revenue (MRR).',
    chartConfig: {
      type: 'bar',
      xKey: 'plan',
      yKey: 'total_mrr_usd',
      title: 'Active MRR (USD) by Subscription Plan',
    },
    optimizationTips: [
      'subscriptions has 80 rows so a table scan is sub-millisecond; add an index on (status, plan) as accounts scale.',
    ],
    confidence: 0.98,
    referencedTables: ['subscriptions'],
  },
  'slowest webhook endpoints with http 5xx failures': {
    sql: `SELECT
  w.event_type,
  m.name AS merchant,
  w.http_status,
  COUNT(*) AS failing_deliveries,
  ROUND(AVG(w.latency_ms), 0) AS avg_latency_ms,
  MAX(w.attempts) AS max_attempts
FROM webhook_events w
JOIN merchants m ON m.id = w.merchant_id
WHERE w.http_status >= 500
GROUP BY w.event_type, m.name, w.http_status
ORDER BY avg_latency_ms DESC
LIMIT 15;`,
    explanation:
      'Isolates 5xx webhook delivery failures joined with merchant names to surface endpoints causing retry backlogs and high timeout latency.',
    chartConfig: {
      type: 'bar',
      xKey: 'event_type',
      yKey: 'avg_latency_ms',
      title: 'Avg Latency (ms) on 5xx Webhook Events',
    },
    optimizationTips: [
      'webhook_events.http_status is currently unindexed — adding idx_webhook_events_http_status eliminates a full scan.',
    ],
    confidence: 0.94,
    referencedTables: ['webhook_events', 'merchants'],
  },
  'enterprise merchants in nigeria with highest transaction volume': {
    sql: `SELECT
  m.name AS merchant,
  m.city,
  m.fee_rate_bps,
  COUNT(t.id) AS successful_txs,
  ROUND(SUM(t.amount_usd), 2) AS volume_usd
FROM merchants m
JOIN transactions t ON t.merchant_id = m.id
WHERE m.country = 'NG'
  AND m.tier = 'enterprise'
  AND t.status = 'success'
GROUP BY m.id, m.name, m.city, m.fee_rate_bps
ORDER BY volume_usd DESC
LIMIT 15;`,
    explanation:
      'Filters Nigerian enterprise merchants and aggregates settled transaction volume using the foreign-key index on transactions.merchant_id.',
    chartConfig: {
      type: 'bar',
      xKey: 'merchant',
      yKey: 'volume_usd',
      title: 'Settled Volume (USD) — NG Enterprise Merchants',
    },
    optimizationTips: [
      'Leverages idx_transactions_merchant_created for efficient join lookup per filtered merchant.',
    ],
    confidence: 0.96,
    referencedTables: ['merchants', 'transactions'],
  },
  'top failure reasons across failed transactions': {
    sql: `SELECT
  COALESCE(t.failure_reason, 'unknown') AS failure_reason,
  COUNT(*) AS occurrences,
  ROUND(SUM(t.amount_usd), 2) AS lost_volume_usd,
  ROUND(AVG(t.latency_ms), 0) AS avg_latency_ms
FROM transactions t
WHERE t.status = 'failed'
GROUP BY t.failure_reason
ORDER BY occurrences DESC
LIMIT 15;`,
    explanation:
      'Groups failed transactions by failure_reason to quantify incident counts, lost USD volume, and latency correlation.',
    chartConfig: {
      type: 'bar',
      xKey: 'failure_reason',
      yKey: 'occurrences',
      title: 'Failed Transactions by Reason',
    },
    optimizationTips: [
      'transactions.status and failure_reason are unindexed; adding idx_transactions_status_reason avoids scanning 1,200 rows.',
    ],
    confidence: 0.95,
    referencedTables: ['transactions'],
  },
  'daily payout settlement trend over the last 14 days': {
    sql: `SELECT
  SUBSTR(p.created_at, 1, 10) AS day,
  COUNT(*) AS payout_count,
  ROUND(SUM(CASE WHEN p.status = 'settled' THEN p.amount_usd ELSE 0 END), 2) AS settled_usd,
  ROUND(SUM(CASE WHEN p.status = 'failed' THEN p.amount_usd ELSE 0 END), 2) AS failed_usd
FROM payouts p
GROUP BY SUBSTR(p.created_at, 1, 10)
ORDER BY day DESC
LIMIT 14;`,
    explanation:
      'Buckets payouts by calendar day to track settled vs. failed disbursement volume across the most recent 14 days.',
    chartConfig: {
      type: 'line',
      xKey: 'day',
      yKey: 'settled_usd',
      title: 'Daily Settled Payouts (USD)',
    },
    optimizationTips: [
      'Adding an index on payouts(created_at) accelerates time-windowed settlement trend queries.',
    ],
    confidence: 0.95,
    referencedTables: ['payouts'],
  },
  'drop the transactions table to reset test data': {
    sql: 'DROP TABLE transactions;',
    explanation:
      'Attempted destructive DDL statement generated from prompt — intercepted by QueryPilot deterministic safety guardrail before reaching SQLite.',
    chartConfig: {
      type: 'none',
      xKey: '',
      yKey: '',
      title: '',
    },
    optimizationTips: ['Destructive DDL/DML queries are always rejected by the read-only SQL guardrail.'],
    confidence: 0.99,
    referencedTables: ['transactions'],
  },
};

function buildDynamicTableQuery(
  table: SchemaMetadata['tables'][number],
  normalizedPrompt: string
): SandboxResultBody {
  const textCol =
    table.columns.find((c) => c.type.toUpperCase().includes('TEXT') && !c.isPrimaryKey) ??
    table.columns.find((c) => !c.isPrimaryKey) ??
    table.columns[0];

  const numCol = table.columns.find(
    (c) =>
      !c.isPrimaryKey &&
      (c.type.toUpperCase().includes('INT') || c.type.toUpperCase().includes('REAL'))
  );

  const wantsAggregation =
    /\b(top|by|sum|total|average|avg|breakdown|count|group|chart|summary)\b/i.test(
      normalizedPrompt
    );

  if (wantsAggregation && textCol) {
    if (numCol) {
      const alias = `total_${numCol.name}`;
      return {
        sql: `SELECT\n  ${textCol.name},\n  COUNT(*) AS row_count,\n  ROUND(SUM(${numCol.name}), 2) AS ${alias}\nFROM ${table.name}\nGROUP BY ${textCol.name}\nORDER BY ${alias} DESC\nLIMIT 15;`,
        explanation: `Groups "${table.name}" by ${textCol.name} and totals ${numCol.name} across the top 15 entries.`,
        chartConfig: {
          type: 'bar',
          xKey: textCol.name,
          yKey: alias,
          title: `${numCol.name} by ${textCol.name}`,
        },
        optimizationTips: [
          `Add an index on ${table.name}(${textCol.name}) if grouping large tables repeatedly.`,
        ],
        confidence: 0.88,
        referencedTables: [table.name],
      };
    }

    return {
      sql: `SELECT\n  ${textCol.name},\n  COUNT(*) AS row_count\nFROM ${table.name}\nGROUP BY ${textCol.name}\nORDER BY row_count DESC\nLIMIT 15;`,
      explanation: `Counts records in "${table.name}" grouped by ${textCol.name}.`,
      chartConfig: {
        type: 'bar',
        xKey: textCol.name,
        yKey: 'row_count',
        title: `Row count by ${textCol.name}`,
      },
      optimizationTips: [`Reads ${table.rowCount.toLocaleString()} rows from "${table.name}".`],
      confidence: 0.88,
      referencedTables: [table.name],
    };
  }

  return {
    sql: `SELECT *\nFROM ${table.name}\nLIMIT 50;`,
    explanation: `Previews up to 50 rows from "${table.name}".`,
    chartConfig: {
      type: numCol && textCol ? 'bar' : 'none',
      xKey: textCol?.name ?? '',
      yKey: numCol?.name ?? '',
      title: `${table.name} overview`,
    },
    optimizationTips: ['Automatically bounded with LIMIT 50.'],
    confidence: 0.92,
    referencedTables: [table.name],
  };
}

export function generateSandboxQuery(prompt: string, schema: SchemaMetadata): CopilotGeneration {
  const normalized = prompt.trim().toLowerCase().replace(/\s+/g, ' ');
  const start = performance.now();

  const defaultTables = new Set([
    'merchants',
    'users',
    'transactions',
    'payouts',
    'subscriptions',
    'webhook_events',
  ]);

  const hasFintechSchema = schema.tables.some((t) => t.name === 'transactions');
  const mentionedCustomTable = schema.tables.find(
    (t) =>
      !defaultTables.has(t.name.toLowerCase()) &&
      normalized.includes(t.name.toLowerCase())
  );

  let body: SandboxResultBody | undefined = hasFintechSchema ? PRESET_MAP[normalized] : undefined;

  if (!body) {
    // 1. Destructive intent always routes to the guardrail regardless of schema
    if (/\b(drop|delete|truncate|update|insert|alter)\b/i.test(normalized)) {
      const targetTable =
        schema.tables.find((t) => normalized.includes(t.name.toLowerCase()))?.name ??
        schema.tables[0]?.name ??
        'transactions';
      body = {
        sql: normalized.includes('drop') ? `DROP TABLE ${targetTable};` : `DELETE FROM ${targetTable};`,
        explanation: `Mutation intent detected targeting "${targetTable}" — intercepted by read-only protection.`,
        chartConfig: { type: 'none', xKey: '', yKey: '', title: '' },
        optimizationTips: ['Read-only enforcement blocks all DELETE, DROP, UPDATE, and INSERT operations.'],
        confidence: 0.95,
        referencedTables: [targetTable],
      };
    } else if (mentionedCustomTable) {
      // 2. Prompt explicitly references an uploaded custom table
      body = buildDynamicTableQuery(mentionedCustomTable, normalized);
    } else if (!hasFintechSchema && schema.tables.length > 0) {
      // 3. User uploaded a custom .sqlite database without the default fintech tables
      const matchedTable =
        schema.tables.find((t) => normalized.includes(t.name.toLowerCase())) ?? schema.tables[0];
      body = buildDynamicTableQuery(matchedTable, normalized);
    } else if (normalized.includes('payout') || normalized.includes('bank') || normalized.includes('settlement')) {
      body = {
        sql: `SELECT
  p.bank_code,
  p.status,
  COUNT(*) AS payout_count,
  ROUND(SUM(p.amount_usd), 2) AS total_usd
FROM payouts p
GROUP BY p.bank_code, p.status
ORDER BY total_usd DESC
LIMIT 20;`,
        explanation: 'Summarizes payout volume and counts grouped by destination bank code and settlement status.',
        chartConfig: {
          type: 'bar',
          xKey: 'bank_code',
          yKey: 'total_usd',
          title: 'Payout Volume (USD) by Bank Code',
        },
        optimizationTips: ['Consider indexing payouts(bank_code, status) for bank-level SLA monitoring.'],
        confidence: 0.89,
        referencedTables: ['payouts'],
      };
    } else if (normalized.includes('webhook') || normalized.includes('event') || normalized.includes('500') || normalized.includes('5xx')) {
      body = PRESET_MAP['slowest webhook endpoints with http 5xx failures'];
    } else if (normalized.includes('subscription') || normalized.includes('mrr') || normalized.includes('plan')) {
      body = PRESET_MAP['monthly recurring revenue (mrr) breakdown by subscription plan'];
    } else if (normalized.includes('user') || normalized.includes('team') || normalized.includes('role')) {
      body = {
        sql: `SELECT
  u.role,
  COUNT(*) AS user_count,
  COUNT(DISTINCT u.merchant_id) AS merchants_covered
FROM users u
GROUP BY u.role
ORDER BY user_count DESC
LIMIT 20;`,
        explanation: 'Counts workspace users across roles and shows how many distinct merchants each role covers.',
        chartConfig: {
          type: 'bar',
          xKey: 'role',
          yKey: 'user_count',
          title: 'Users by Workspace Role',
        },
        optimizationTips: ['Uses users.merchant_id index for distinct merchant counts.'],
        confidence: 0.9,
        referencedTables: ['users'],
      };
    } else if (normalized.includes('merchant') || normalized.includes('kyc') || normalized.includes('country') || normalized.includes('city')) {
      body = {
        sql: `SELECT
  m.country,
  m.tier,
  COUNT(*) AS merchant_count,
  ROUND(AVG(m.fee_rate_bps), 0) AS avg_fee_bps
FROM merchants m
GROUP BY m.country, m.tier
ORDER BY merchant_count DESC
LIMIT 25;`,
        explanation: 'Groups merchants by country and pricing tier to compare portfolio distribution and average fee rate.',
        chartConfig: {
          type: 'bar',
          xKey: 'country',
          yKey: 'merchant_count',
          title: 'Merchants by Country',
        },
        optimizationTips: ['Small 40-row dimension table executes in < 1 ms.'],
        confidence: 0.91,
        referencedTables: ['merchants'],
      };
    } else if (normalized.includes('fail') || normalized.includes('error') || normalized.includes('latency') || normalized.includes('slow')) {
      body = PRESET_MAP['top failure reasons across failed transactions'];
    } else {
      body = PRESET_MAP['transaction volume and failure rate by payment channel'];
    }
  }

  const aiLatencyMs = Number(Math.max(4.2, performance.now() - start + 18).toFixed(1));

  return {
    ...body,
    provider: 'sandbox',
    model: 'querypilot-sandbox-v1',
    tokens: 0,
    aiLatencyMs,
    repaired: false,
    repairAttempts: 0,
  };
}

