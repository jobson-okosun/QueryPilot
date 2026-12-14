# QueryPilot — Applied AI SQL & Schema Copilot

**QueryPilot** is a full-stack Applied AI database workspace that turns plain-English analytics questions into **schema-grounded, read-only SQL**, validates every query through a deterministic safety guardrail before execution, runs it live in-browser against a seeded relational fintech database (`SQLite WASM`), visualizes results automatically, and inspects `EXPLAIN QUERY PLAN` performance.

## Key Engineering Highlights

- **Schema-Aware AI Context (`src/engine/introspector.ts`):** Dynamically introspects tables, columns, primary/foreign keys, indexes, row counts, and sample rows into a compact prompt context for LLM grounding.
- **Deterministic SQL Safety Guardrail (`src/engine/guardrail.ts`):**
  - Enforces strictly read-only `SELECT` / `WITH` queries.
  - Blocks destructive DDL/DML (`DROP`, `DELETE`, `UPDATE`, `INSERT`, `ALTER`, `PRAGMA`, `ATTACH`).
  - Blocks stacked multi-statement SQL injection (`; DROP TABLE ...`) while safely ignoring keywords inside string literals and comments.
  - Verifies every referenced table and qualified column exists in the live schema (blocking LLM hallucinations).
  - Auto-applies `LIMIT 250` bounds when omitted.
- **Self-Correction Retry Loop (`src/ai/copilot.ts`):** In Live LLM mode (`OpenAI gpt-4o-mini` or `Gemini 2.0 Flash`), dry-runs generated SQL against the guardrail and SQLite `EXPLAIN QUERY PLAN`—automatically feeding errors back once to repair malformed or hallucinated SQL.
- **Zero-Signup Instant Sandbox (`src/ai/sandbox.ts`):** Ships with 2,190 deterministic seeded rows across `merchants`, `users`, `transactions`, `payouts`, `subscriptions`, and `webhook_events`, so every feature works immediately with zero API keys.
- **Query Plan Analyzer (`src/engine/explain.ts`):** Inspects `EXPLAIN QUERY PLAN` steps to distinguish `INDEX SEARCH` from full `TABLE SCAN` operations and generates actionable `CREATE INDEX` recommendations.

## Architecture

```text
Natural-Language Prompt
        │
        ▼
Schema Introspector ──► AI Provider (Sandbox / OpenAI / Gemini)
                                │  (Structured JSON + 1x Self-Correction Retry)
                                ▼
                     Deterministic SQL Guardrail
             (Read-Only ✓ | Single Stmt ✓ | Schema ✓ | LIMIT ✓)
                                │
                  ┌─────────────┴─────────────┐
                  ▼                           ▼
      Live SQLite WASM Execution      EXPLAIN QUERY PLAN
                  │                           │
                  ▼                           ▼
     Results Table + Auto-Chart      Index Recommendations
```

## Local Development & Tests

```bash
npm install
npm test        # Runs Vitest security guardrail & live SQLite integration tests
npm run dev     # Starts Vite dev server
npm run build   # Type-checks and builds production bundle
```

## Deploying to Vercel

1. Push the repository to GitHub and import it in Vercel.
2. (Optional) Add `OPENAI_API_KEY` and/or `GEMINI_API_KEY` in Vercel Environment Variables to enable server-proxied Live LLM mode via `/api/generate`. Instant Sandbox mode works without any env vars.

