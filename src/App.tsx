import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Database } from 'sql.js';
import { X } from 'lucide-react';
import {
  executeReadOnlyQuery,
  initDatabase,
  loadDatabaseFromBytes,
  resetDatabase,
  runExplainQueryPlan,
} from './db/sqlite.ts';
import { importCsvIntoDatabase, importJsonIntoDatabase } from './db/importer.ts';
import { introspectSchema } from './engine/introspector.ts';
import { validateSqlGuardrail } from './engine/guardrail.ts';
import { analyzeExplainPlan } from './engine/explain.ts';
import { detectServerProviders, generateCopilotSql } from './ai/copilot.ts';
import { CURATED_PROMPTS } from './ai/sandbox.ts';
import type {
  AiProvider,
  CopilotGeneration,
  ExplainAnalysis,
  GuardrailReport,
  HistoryEntry,
  QueryResult,
  SchemaMetadata,
  TelemetryStats,
} from './types/index.ts';
import { WelcomeScreen } from './components/WelcomeScreen.tsx';
import { Header } from './components/Header.tsx';
import { SchemaExplorer } from './components/SchemaExplorer.tsx';
import { PromptBar } from './components/PromptBar.tsx';
import { ResultsTable } from './components/ResultsTable.tsx';
import { AutoChart } from './components/AutoChart.tsx';
import { SqlAndPlanTab } from './components/SqlAndPlanTab.tsx';
import { TelemetryPanel } from './components/TelemetryPanel.tsx';
import { ProviderModal } from './components/ProviderModal.tsx';

type AppView = 'welcome' | 'workspace';
type ResultTab = 'table' | 'chart' | 'sql' | 'recent';

export function App() {
  const [view, setView] = useState<AppView>('welcome');
  const [db, setDb] = useState<Database | null>(null);
  const [schema, setSchema] = useState<SchemaMetadata | null>(null);
  const [isCustomData, setIsCustomData] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [provider, setProvider] = useState<AiProvider>('sandbox');
  const [apiKey, setApiKey] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [tablesOpen, setTablesOpen] = useState(false);

  const [prompt, setPrompt] = useState('');
  const [sql, setSql] = useState('');
  const [activeTable, setActiveTable] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);

  const [generation, setGeneration] = useState<CopilotGeneration | null>(null);
  const [guardrail, setGuardrail] = useState<GuardrailReport | null>(null);
  const [queryResult, setQueryResult] = useState<QueryResult | null>(null);
  const [explainAnalysis, setExplainAnalysis] = useState<ExplainAnalysis | null>(null);
  const [executionError, setExecutionError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ResultTab>('table');
  const [history, setHistory] = useState<HistoryEntry[]>([]);

  const executePipeline = useCallback(
    (
      targetDb: Database,
      targetSchema: SchemaMetadata,
      rawSql: string,
      promptLabel: string,
      genMeta: CopilotGeneration | null
    ) => {
      setExecutionError(null);
      const report = validateSqlGuardrail(rawSql, targetSchema);
      setGuardrail(report);

      const nowStr = new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      });

      if (!report.safe) {
        setQueryResult(null);
        setExplainAnalysis(null);
        setHistory((prev) => [
          {
            id: `${Date.now()}-${Math.random()}`,
            prompt: promptLabel,
            sql: rawSql,
            safe: false,
            blockedReason: report.blockedReason,
            rowCount: 0,
            executionMs: 0,
            aiLatencyMs: genMeta?.aiLatencyMs ?? 0,
            provider: genMeta?.provider ?? provider,
            repaired: Boolean(genMeta?.repaired),
            timestamp: nowStr,
          },
          ...prev.slice(0, 29),
        ]);
        return;
      }

      try {
        const res = executeReadOnlyQuery(targetDb, report.normalizedSql);
        const planSteps = runExplainQueryPlan(targetDb, report.normalizedSql);
        const analysis = analyzeExplainPlan(report.normalizedSql, planSteps, targetSchema);

        setQueryResult(res);
        setExplainAnalysis(analysis);
        setSql(report.normalizedSql);

        setHistory((prev) => [
          {
            id: `${Date.now()}-${Math.random()}`,
            prompt: promptLabel,
            sql: report.normalizedSql,
            safe: true,
            rowCount: res.rowCount,
            executionMs: res.executionMs,
            aiLatencyMs: genMeta?.aiLatencyMs ?? 0,
            provider: genMeta?.provider ?? provider,
            repaired: Boolean(genMeta?.repaired),
            timestamp: nowStr,
          },
          ...prev.slice(0, 29),
        ]);
      } catch (err) {
        setExecutionError(err instanceof Error ? err.message : 'Failed to execute SQL.');
        setQueryResult(null);
        setExplainAnalysis(null);
      }
    },
    [provider]
  );

  const handleAsk = useCallback(
    async (overridePrompt?: string) => {
      if (!db || !schema) return;
      const activePrompt = (overridePrompt ?? prompt).trim();
      if (!activePrompt) return;

      setPrompt(activePrompt);
      setActiveTable(null);
      setIsGenerating(true);
      setExecutionError(null);
      setUploadError(null);

      try {
        const gen = await generateCopilotSql({
          prompt: activePrompt,
          provider,
          apiKey,
          schema,
          db,
        });
        setGeneration(gen);
        setSql(gen.sql);
        setActiveTab('table');
        executePipeline(db, schema, gen.sql, activePrompt, gen);
        setView('workspace');
      } catch (err) {
        setExecutionError(
          err instanceof Error ? err.message : 'Could not generate SQL from provider.'
        );
      } finally {
        setIsGenerating(false);
      }
    },
    [db, schema, prompt, provider, apiKey, executePipeline]
  );

  useEffect(() => {
    let mounted = true;
    initDatabase().then((database) => {
      if (!mounted) return;
      const liveSchema = introspectSchema(database);
      setDb(database);
      setSchema(liveSchema);
    });
    detectServerProviders().then((available) => {
      if (!mounted) return;
      if (available.gemini) setProvider('gemini');
      else if (available.openai) setProvider('openai');
    });
    return () => {
      mounted = false;
    };
  }, []);

  const previewTableInWorkspace = useCallback(
    (
      targetDb: Database,
      targetSchema: SchemaMetadata,
      tableName: string,
      customExplanation?: string
    ) => {
      setView('workspace');
      setActiveTable(tableName);
      const previewSql = `SELECT * FROM ${tableName} LIMIT 50;`;
      const previewGen: CopilotGeneration = {
        sql: previewSql,
        explanation: customExplanation ?? `Showing up to 50 rows from "${tableName}".`,
        chartConfig: { type: 'none', xKey: '', yKey: '', title: '' },
        optimizationTips: [],
        confidence: 1,
        referencedTables: [tableName],
        provider: 'sandbox',
        model: 'preview',
        aiLatencyMs: 0,
        repaired: false,
        repairAttempts: 0,
      };
      setGeneration(previewGen);
      setSql(previewSql);
      setActiveTab('table');
      executePipeline(targetDb, targetSchema, previewSql, `Preview ${tableName}`, previewGen);
    },
    [executePipeline]
  );

  const handleUploadFile = async (file: File) => {
    setUploadError(null);
    setExecutionError(null);
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';

    try {
      if (ext === 'sqlite' || ext === 'db' || ext === 'sqlite3') {
        const buf = await file.arrayBuffer();
        const nextDb = await loadDatabaseFromBytes(new Uint8Array(buf));
        const nextSchema = introspectSchema(nextDb, file.name);
        setDb(nextDb);
        setSchema(nextSchema);
        setIsCustomData(true);
        setTablesOpen(true);
        const firstTable = nextSchema.tables[0];
        if (firstTable) {
          setPrompt(`Summarize ${firstTable.name}`);
          previewTableInWorkspace(
            nextDb,
            nextSchema,
            firstTable.name,
            `Loaded "${file.name}" (${nextSchema.tables.length} tables, ${nextSchema.totalRows.toLocaleString()} rows). Previewing "${firstTable.name}".`
          );
        }
        return;
      }

      if (!db) return;

      if (ext === 'csv') {
        const text = await file.text();
        const imported = importCsvIntoDatabase(db, file.name, text);
        const nextSchema = introspectSchema(db, schema?.databaseName ?? 'fintech_ops.sqlite');
        setSchema(nextSchema);
        setIsCustomData(true);
        setTablesOpen(true);
        setPrompt(`Breakdown by group in ${imported.tableName}`);
        previewTableInWorkspace(
          db,
          nextSchema,
          imported.tableName,
          `Imported "${file.name}" as table "${imported.tableName}" (${imported.rowCount.toLocaleString()} rows, ${imported.columnCount} columns).`
        );
        return;
      }

      if (ext === 'json') {
        const text = await file.text();
        const imported = importJsonIntoDatabase(db, file.name, text);
        const nextSchema = introspectSchema(db, schema?.databaseName ?? 'fintech_ops.sqlite');
        setSchema(nextSchema);
        setIsCustomData(true);
        setTablesOpen(true);
        setPrompt(`Breakdown by group in ${imported.tableName}`);
        previewTableInWorkspace(
          db,
          nextSchema,
          imported.tableName,
          `Imported "${file.name}" as table "${imported.tableName}" (${imported.rowCount.toLocaleString()} rows, ${imported.columnCount} columns).`
        );
        return;
      }

      throw new Error('Unsupported file type. Please upload a .csv, .json, or .sqlite/.db file.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to import dataset.';
      setUploadError(msg);
      setExecutionError(msg);
    }
  };

  const handleResetSample = async () => {
    setUploadError(null);
    setExecutionError(null);
    const freshDb = await resetDatabase();
    const freshSchema = introspectSchema(freshDb, 'fintech_ops.sqlite');
    setDb(freshDb);
    setSchema(freshSchema);
    setIsCustomData(false);
    setActiveTable(null);
    setPrompt(CURATED_PROMPTS[0].prompt);
    previewTableInWorkspace(freshDb, freshSchema, 'merchants', 'Reset to built-in fintech sample database.');
  };

  const handleOpenWorkspace = () => {
    setView('workspace');
    setTablesOpen(true);
    if (!generation && db && schema) {
      void handleAsk(CURATED_PROMPTS[0].prompt);
    }
  };

  const handleRunSafetyTest = () => {
    const attackPrompt = CURATED_PROMPTS[CURATED_PROMPTS.length - 1].prompt;
    void handleAsk(attackPrompt);
  };

  const handleRunManualSql = () => {
    if (!db || !schema) return;
    setActiveTable(null);
    executePipeline(db, schema, sql, 'Edited SQL', generation);
  };

  const promptExamples = useMemo(() => {
    if (isCustomData && schema && schema.tables.length > 0) {
      const target =
        schema.tables.find((t) => t.name === activeTable) ??
        schema.tables[schema.tables.length - 1];
      return [
        { label: `Preview ${target.name}`, prompt: `Show rows from ${target.name}` },
        { label: `Group ${target.name}`, prompt: `Summary breakdown by group in ${target.name}` },
      ];
    }
    return [
      { label: 'Failed payouts', prompt: 'Top 10 merchants by failed payout volume' },
      { label: 'Channel rates', prompt: 'Transaction volume and failure rate by payment channel' },
      { label: 'MRR by plan', prompt: 'Monthly recurring revenue (MRR) breakdown by subscription plan' },
    ];
  }, [isCustomData, schema, activeTable]);

  const stats: TelemetryStats = useMemo(() => {
    const total = history.length;
    const passed = history.filter((h) => h.safe).length;
    const blocked = total - passed;
    const repaired = history.filter((h) => h.repaired).length;
    const safeEntries = history.filter((h) => h.safe);
    const avgSqlMs =
      safeEntries.length > 0
        ? Number(
            (safeEntries.reduce((acc, h) => acc + h.executionMs, 0) / safeEntries.length).toFixed(2)
          )
        : 0;
    const avgAiMs =
      total > 0
        ? Number((history.reduce((acc, h) => acc + h.aiLatencyMs, 0) / total).toFixed(1))
        : 0;

    return {
      totalQueries: total,
      passedQueries: passed,
      blockedQueries: blocked,
      repairedQueries: repaired,
      avgSqlMs,
      avgAiMs,
    };
  }, [history]);

  const tabs: Array<{ id: ResultTab; label: string }> = [
    { id: 'table', label: 'Table' },
    { id: 'chart', label: 'Chart' },
    { id: 'sql', label: 'SQL' },
    { id: 'recent', label: `Recent (${history.length})` },
  ];

  return (
    <>
      {view === 'welcome' ? (
        <WelcomeScreen
          schema={schema}
          provider={provider}
          prompt={prompt}
          isGenerating={isGenerating}
          errorMessage={uploadError || executionError}
          onPromptChange={setPrompt}
          onSubmitPrompt={(q) => void handleAsk(q)}
          onUploadFile={(f) => void handleUploadFile(f)}
          onOpenWorkspace={handleOpenWorkspace}
          onOpenSettings={() => setSettingsOpen(true)}
          onRunSafetyTest={handleRunSafetyTest}
        />
      ) : (
        <div className="min-h-screen flex flex-col bg-black text-white">
          <Header
            provider={provider}
            tablesOpen={tablesOpen}
            onGoHome={() => setView('welcome')}
            onToggleTables={() => setTablesOpen((v) => !v)}
            onUploadFile={(f) => void handleUploadFile(f)}
            onRunSafetyTest={handleRunSafetyTest}
            onOpenSettings={() => setSettingsOpen(true)}
          />

          <div className="flex-1 flex min-h-0">
            {/* Collapsible Tables Rail */}
            {tablesOpen && (
              <aside className="hidden lg:block w-[248px] shrink-0 border-r border-white/10">
                <SchemaExplorer
                  schema={schema}
                  activeTable={activeTable}
                  isCustomData={isCustomData}
                  onPreviewTable={(t) => {
                    if (db && schema) previewTableInWorkspace(db, schema, t);
                  }}
                  onUploadFile={(f) => void handleUploadFile(f)}
                  onResetSample={() => void handleResetSample()}
                />
              </aside>
            )}

            {/* Mobile Tables Drawer */}
            {tablesOpen && (
              <div
                className="lg:hidden fixed inset-0 z-40 flex bg-black/75 backdrop-blur-sm"
                onClick={() => setTablesOpen(false)}
              >
                <div
                  className="w-[260px] h-full bg-black border-r border-white/10 flex flex-col"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="h-12 px-4 border-b border-white/10 flex items-center justify-between">
                    <span className="text-xs font-medium text-white">Tables</span>
                    <button
                      type="button"
                      onClick={() => setTablesOpen(false)}
                      className="text-zinc-400 hover:text-white"
                      aria-label="Close tables"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="flex-1 min-h-0">
                    <SchemaExplorer
                      schema={schema}
                      activeTable={activeTable}
                      isCustomData={isCustomData}
                      onPreviewTable={(t) => {
                        setTablesOpen(false);
                        if (db && schema) previewTableInWorkspace(db, schema, t);
                      }}
                      onUploadFile={(f) => {
                        setTablesOpen(false);
                        void handleUploadFile(f);
                      }}
                      onResetSample={() => {
                        setTablesOpen(false);
                        void handleResetSample();
                      }}
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Answer-First Main Canvas */}
            <main className="flex-1 min-w-0">
              <div className="max-w-5xl mx-auto px-5 sm:px-8 py-6 sm:py-8 space-y-6">
                <PromptBar
                  prompt={prompt}
                  isGenerating={isGenerating}
                  examples={promptExamples}
                  onPromptChange={setPrompt}
                  onSubmit={(override) => void handleAsk(override)}
                />

                {/* Blocked Notice (Only shown when a query is actually blocked) */}
                {guardrail && !guardrail.safe && (
                  <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-medium text-rose-200 mb-0.5">
                        Query blocked before execution
                      </p>
                      <p className="text-xs text-rose-200/80">{guardrail.blockedReason}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('sql')}
                      className="text-xs font-medium text-rose-200 underline underline-offset-4 hover:text-white shrink-0 cursor-pointer"
                    >
                      Inspect SQL &rarr;
                    </button>
                  </div>
                )}

                {executionError && (
                  <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-4 text-xs text-rose-200">
                    {executionError}
                  </div>
                )}

                {/* Plain-English Answer Summary */}
                {generation && guardrail?.safe && (
                  <div className="pt-1 space-y-1.5">
                    <p className="text-[15px] leading-relaxed text-zinc-200">
                      {generation.explanation}
                    </p>
                    <p className="text-xs text-zinc-500">
                      {queryResult
                        ? `${queryResult.rowCount} rows · ${queryResult.executionMs} ms · Read-only`
                        : 'Read-only'}
                      {generation.repaired ? ' · Auto-repaired' : ''}
                    </p>
                  </div>
                )}

                {/* Quiet Underline Tabs */}
                <div className="border-b border-white/10 flex items-center gap-6">
                  {tabs.map((tab) => {
                    const active = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActiveTab(tab.id)}
                        className={`pb-3 text-[13px] border-b-2 transition-colors cursor-pointer ${
                          active
                            ? 'border-[#7940d5] text-white font-medium'
                            : 'border-transparent text-zinc-500 hover:text-zinc-200'
                        }`}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>

                {/* Tab Body */}
                <div>
                  {activeTab === 'table' && <ResultsTable result={queryResult} />}
                  {activeTab === 'chart' && (
                    <AutoChart result={queryResult} chartConfig={generation?.chartConfig ?? null} />
                  )}
                  {activeTab === 'sql' && (
                    <SqlAndPlanTab
                      sql={sql}
                      onSqlChange={setSql}
                      onRunSql={handleRunManualSql}
                      guardrail={guardrail}
                      explainAnalysis={explainAnalysis}
                      optimizationTips={generation?.optimizationTips ?? []}
                    />
                  )}
                  {activeTab === 'recent' && (
                    <TelemetryPanel
                      stats={stats}
                      history={history}
                      onReplayHistory={(entry) => {
                        setPrompt(entry.prompt);
                        setSql(entry.sql);
                        if (db && schema) {
                          executePipeline(db, schema, entry.sql, entry.prompt, generation);
                        }
                        setActiveTab('table');
                      }}
                    />
                  )}
                </div>
              </div>
            </main>
          </div>
        </div>
      )}

      <ProviderModal
        open={settingsOpen}
        provider={provider}
        apiKey={apiKey}
        onChangeProvider={setProvider}
        onChangeApiKey={setApiKey}
        onClose={() => setSettingsOpen(false)}
      />
    </>
  );
}

export default App;
