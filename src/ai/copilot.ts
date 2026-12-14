import type { Database } from 'sql.js';
import type { AiProvider, ChartConfig, CopilotGeneration, SchemaMetadata } from '../types/index.ts';
import { buildSchemaPromptContext } from '../engine/introspector.ts';
import { validateSqlGuardrail } from '../engine/guardrail.ts';
import { runExplainQueryPlan } from '../db/sqlite.ts';
import { generateSandboxQuery } from './sandbox.ts';

export interface GenerateCopilotOptions {
  prompt: string;
  provider: AiProvider;
  apiKey?: string;
  schema: SchemaMetadata;
  db: Database;
}

interface RawLlmPayload {
  sql: string;
  explanation: string;
  chartConfig?: Partial<ChartConfig>;
  optimizationTips?: string[];
  confidence?: number;
  referencedTables?: string[];
  tokens?: number;
  model?: string;
}

const SYSTEM_INSTRUCTIONS = `You are QueryPilot, a principal database & SQL engineering copilot.
Given a user question and a live SQLite database schema, generate a single read-only SQLite SELECT or WITH query.

Rules:
1. ONLY generate read-only SELECT or WITH CTE queries. Never emit DROP, DELETE, UPDATE, INSERT, ALTER, PRAGMA, or multiple statements.
2. Only use tables and columns explicitly listed in the provided schema.
3. Prefer SQLite-compatible functions (ROUND, COALESCE, SUBSTR, COUNT, SUM, AVG, CASE).
4. Include a sensible LIMIT (<= 250).
5. Return ONLY valid JSON matching this exact structure:
{
  "sql": "SELECT ...",
  "explanation": "1-2 concise sentences explaining what the query computes.",
  "chartConfig": {
    "type": "bar" | "line" | "none",
    "xKey": "column_name_for_x",
    "yKey": "numeric_column_name_for_y",
    "title": "Short chart title"
  },
  "optimizationTips": ["1-2 concrete indexing or query-plan tips"],
  "confidence": 0.95,
  "referencedTables": ["table1"]
}`;

function extractJsonObject(rawText: string): RawLlmPayload {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned) as RawLlmPayload;
}

async function callDirectProvider(
  provider: 'openai' | 'gemini',
  apiKey: string,
  userMessage: string
): Promise<RawLlmPayload> {
  if (provider === 'openai') {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        temperature: 0.1,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: SYSTEM_INSTRUCTIONS },
          { role: 'user', content: userMessage },
        ],
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`OpenAI error (${res.status}): ${errText.slice(0, 180)}`);
    }

    const data = await res.json();
    const content = data.choices?.[0]?.message?.content ?? '{}';
    const parsed = extractJsonObject(content);
    return {
      ...parsed,
      tokens: data.usage?.total_tokens,
      model: data.model ?? 'gpt-4o-mini',
    };
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(
    apiKey
  )}`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM_INSTRUCTIONS }] },
      contents: [{ role: 'user', parts: [{ text: userMessage }] }],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json',
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gemini error (${res.status}): ${errText.slice(0, 180)}`);
  }

  const data = await res.json();
  const content = data.candidates?.[0]?.content?.parts?.[0]?.text ?? '{}';
  const parsed = extractJsonObject(content);
  return {
    ...parsed,
    tokens: data.usageMetadata?.totalTokenCount,
    model: 'gemini-3.5-flash-lite',
  };
}

export async function detectServerProviders(): Promise<{ gemini: boolean; openai: boolean }> {
  try {
    const res = await fetch('/api/generate', { method: 'GET' });
    if (!res.ok) return { gemini: false, openai: false };
    const data = (await res.json()) as { providers?: { gemini?: boolean; openai?: boolean } };
    return {
      gemini: Boolean(data.providers?.gemini),
      openai: Boolean(data.providers?.openai),
    };
  } catch {
    return { gemini: false, openai: false };
  }
}

async function callServerProxy(
  provider: 'openai' | 'gemini',
  userMessage: string
): Promise<RawLlmPayload> {
  const res = await fetch('/api/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider, userMessage, systemPrompt: SYSTEM_INSTRUCTIONS }),
  });

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(errBody.error || `API proxy failed (${res.status})`);
  }

  return (await res.json()) as RawLlmPayload;
}

function normalizeChartConfig(raw?: Partial<ChartConfig>): ChartConfig {
  const type = raw?.type === 'bar' || raw?.type === 'line' ? raw.type : 'none';
  return {
    type,
    xKey: raw?.xKey ?? '',
    yKey: raw?.yKey ?? '',
    title: raw?.title ?? '',
  };
}

function dryRunValidation(sql: string, schema: SchemaMetadata, db: Database): string | null {
  const report = validateSqlGuardrail(sql, schema);
  if (!report.safe) {
    return report.blockedReason ?? 'Blocked by SQL guardrail.';
  }
  try {
    runExplainQueryPlan(db, report.normalizedSql);
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : 'SQLite prepare error.';
  }
}

export async function generateCopilotSql({
  prompt,
  provider,
  apiKey,
  schema,
  db,
}: GenerateCopilotOptions): Promise<CopilotGeneration> {
  if (provider === 'sandbox') {
    return generateSandboxQuery(prompt, schema);
  }

  const start = performance.now();
  const schemaContext = buildSchemaPromptContext(schema);
  const basePrompt = `LIVE DATABASE SCHEMA:\n${schemaContext}\n\nUSER QUESTION:\n${prompt}`;

  const invoke = (msg: string) =>
    apiKey?.trim()
      ? callDirectProvider(provider, apiKey.trim(), msg)
      : callServerProxy(provider, msg);

  let payload = await invoke(basePrompt);
  let repaired = false;
  let repairAttempts = 0;

  // Self-correction retry loop: if guardrail or SQLite EXPLAIN fails, feed exact error back once
  const firstError = dryRunValidation(payload.sql ?? '', schema, db);
  if (firstError && !/\b(drop|delete|truncate|update|insert|alter)\b/i.test(prompt)) {
    repairAttempts = 1;
    const repairMsg = `${basePrompt}\n\nYour previous SQL failed validation:\nSQL: ${payload.sql}\nError: ${firstError}\n\nFix the SQL using only existing tables and columns and return valid JSON.`;
    payload = await invoke(repairMsg);
    repaired = true;
  }

  const aiLatencyMs = Number((performance.now() - start).toFixed(1));

  return {
    sql: payload.sql ?? '',
    explanation: payload.explanation ?? 'Generated SQL query from live schema.',
    chartConfig: normalizeChartConfig(payload.chartConfig),
    optimizationTips: Array.isArray(payload.optimizationTips) ? payload.optimizationTips : [],
    confidence: typeof payload.confidence === 'number' ? payload.confidence : 0.9,
    referencedTables: Array.isArray(payload.referencedTables) ? payload.referencedTables : [],
    provider,
    model: payload.model ?? (provider === 'openai' ? 'gpt-4o-mini' : 'gemini-3.5-flash-lite'),
    tokens: payload.tokens,
    aiLatencyMs,
    repaired,
    repairAttempts,
  };
}

