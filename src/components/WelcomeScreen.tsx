import { useRef, useState } from 'react';
import { ArrowRight, Loader2, Upload } from 'lucide-react';
import type { AiProvider, SchemaMetadata } from '../types/index.ts';

interface WelcomeScreenProps {
  schema: SchemaMetadata | null;
  provider: AiProvider;
  prompt: string;
  isGenerating: boolean;
  errorMessage: string | null;
  onPromptChange: (value: string) => void;
  onSubmitPrompt: (promptText: string) => void;
  onUploadFile: (file: File) => void;
  onOpenWorkspace: () => void;
  onOpenSettings: () => void;
  onRunSafetyTest: () => void;
}

const STARTER_QUESTIONS = [
  'Top 10 merchants by failed payout volume',
  'Transaction volume and failure rate by payment channel',
  'Monthly recurring revenue (MRR) breakdown by subscription plan',
];

const PROVIDER_NAME: Record<AiProvider, string> = {
  sandbox: 'Demo mode',
  openai: 'OpenAI',
  gemini: 'Gemini',
};

export function WelcomeScreen({
  schema,
  provider,
  prompt,
  isGenerating,
  errorMessage,
  onPromptChange,
  onSubmitPrompt,
  onUploadFile,
  onOpenWorkspace,
  onOpenSettings,
  onRunSafetyTest,
}: WelcomeScreenProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const handleFiles = (files: FileList | null) => {
    const file = files?.[0];
    if (file && !isGenerating) onUploadFile(file);
  };

  const disabled = !schema || isGenerating;

  return (
    <div
      className="min-h-screen flex flex-col bg-black text-white"
      onDragOver={(e) => {
        e.preventDefault();
        if (!isGenerating) setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        handleFiles(e.dataTransfer.files);
      }}
    >
      {/* Minimal Top Bar */}
      <header className="h-14 px-6 sm:px-10 border-b border-white/10 flex items-center justify-between">
        <span className="text-[15px] font-semibold tracking-tight text-white">QueryPilot</span>
        <button
          type="button"
          onClick={onOpenSettings}
          disabled={isGenerating}
          className="text-[13px] text-zinc-400 hover:text-white disabled:opacity-50 transition-colors cursor-pointer"
        >
          Model: <span className="text-white font-medium">{PROVIDER_NAME[provider]}</span>
        </button>
      </header>

      {/* Centered Editorial Hero */}
      <main className="flex-1 flex flex-col justify-center py-12 sm:py-16">
        <div className="w-full max-w-2xl mx-auto px-6">
          <p className="text-[13px] text-zinc-500 mb-3">
            {schema
              ? `${schema.databaseName} · ${schema.tables.length} tables · ${schema.totalRows.toLocaleString()} rows`
              : 'Loading sample database...'}
          </p>

          <h1 className="text-3xl sm:text-5xl font-semibold tracking-[-0.03em] leading-[1.12] text-white mb-4">
            Ask your database anything.
          </h1>

          <p className="text-[15px] sm:text-base text-zinc-400 leading-relaxed mb-8">
            Use the sample fintech database or drop in your own CSV, JSON, or SQLite file. Everything stays local in your browser.
          </p>

          {/* Clean Single Input Bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (prompt.trim() && !disabled) onSubmitPrompt(prompt.trim());
            }}
            className={`h-13 rounded-2xl bg-[#0a0a0a] border pl-4 pr-1.5 flex items-center gap-2 transition-colors mb-8 ${
              dragging ? 'border-[#c6ff34]' : 'border-white/15 focus-within:border-[#7940d5]'
            }`}
          >
            <input
              type="text"
              value={prompt}
              disabled={disabled}
              onChange={(e) => onPromptChange(e.target.value)}
              placeholder={
                dragging
                  ? 'Drop CSV, JSON, or SQLite file to load...'
                  : 'e.g. Top 10 merchants by failed payout volume'
              }
              className="flex-1 bg-transparent text-sm sm:text-[15px] text-white placeholder:text-zinc-500 focus:outline-none min-w-0 disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={!prompt.trim() || disabled}
              className="h-10 px-5 rounded-xl bg-[#7940d5] hover:bg-[#6428c3] disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-medium inline-flex items-center gap-2 transition-colors shrink-0 cursor-pointer"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Thinking...</span>
                </>
              ) : (
                <span>Ask</span>
              )}
            </button>
          </form>

          {errorMessage && (
            <div className="mb-6 rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
              {errorMessage}
            </div>
          )}

          {/* 3 Clean Hairline Starter Questions */}
          <div className="border-t border-b border-white/10 divide-y divide-white/10">
            {STARTER_QUESTIONS.map((q) => (
              <button
                key={q}
                type="button"
                disabled={disabled}
                onClick={() => onSubmitPrompt(q)}
                className="w-full py-3.5 flex items-center justify-between gap-4 text-left text-sm text-zinc-300 hover:text-white disabled:opacity-45 disabled:cursor-not-allowed transition-colors group cursor-pointer"
              >
                <span>{q}</span>
                <ArrowRight className="w-4 h-4 text-zinc-500 group-hover:text-white group-hover:translate-x-0.5 transition-all shrink-0" />
              </button>
            ))}
          </div>

          {/* Quiet Secondary Links */}
          <div className="mt-6 flex flex-wrap items-center gap-6 text-[13px] text-zinc-400">
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.json,.sqlite,.db,.sqlite3"
              onChange={(e) => {
                handleFiles(e.target.files);
                e.target.value = '';
              }}
              className="hidden"
            />
            <button
              type="button"
              disabled={disabled}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 text-white hover:text-[#c6ff34] disabled:opacity-45 transition-colors cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Upload CSV, JSON, or SQLite</span>
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={onOpenWorkspace}
              className="hover:text-white disabled:opacity-45 transition-colors cursor-pointer"
            >
              Browse tables &rarr;
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={onRunSafetyTest}
              className="hover:text-rose-300 disabled:opacity-45 transition-colors cursor-pointer"
            >
              Test safety block
            </button>
          </div>
        </div>

        {/* 3-Step "How It Works" Strip */}
        <div className="w-full max-w-4xl mx-auto px-6 mt-14 pt-8 border-t border-white/10 grid grid-cols-1 md:grid-cols-3 gap-8">
          <div>
            <p className="font-mono-code text-xs text-[#c6ff34] mb-2">01</p>
            <h2 className="text-sm font-semibold text-white mb-1">Bring any dataset</h2>
            <p className="text-[13px] text-zinc-400 leading-relaxed">
              Query the built-in fintech database or upload your own CSV, JSON, or SQLite file privately in-browser.
            </p>
          </div>
          <div>
            <p className="font-mono-code text-xs text-[#c6ff34] mb-2">02</p>
            <h2 className="text-sm font-semibold text-white mb-1">Checked before it runs</h2>
            <p className="text-[13px] text-zinc-400 leading-relaxed">
              Every query is verified as read-only and checked against real table and column names.
            </p>
          </div>
          <div>
            <p className="font-mono-code text-xs text-[#c6ff34] mb-2">03</p>
            <h2 className="text-sm font-semibold text-white mb-1">Explore and refine</h2>
            <p className="text-[13px] text-zinc-400 leading-relaxed">
              Inspect rows, switch to charts, or open the SQL tab to tweak and review query performance.
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
