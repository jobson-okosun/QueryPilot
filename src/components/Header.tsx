import { useRef } from 'react';
import { ArrowLeft, PanelLeft, Upload } from 'lucide-react';
import type { AiProvider } from '../types/index.ts';

interface HeaderProps {
  provider: AiProvider;
  tablesOpen: boolean;
  onGoHome: () => void;
  onToggleTables: () => void;
  onUploadFile: (file: File) => void;
  onRunSafetyTest: () => void;
  onOpenSettings: () => void;
}

const PROVIDER_LABELS: Record<AiProvider, string> = {
  sandbox: 'Demo mode',
  openai: 'OpenAI',
  gemini: 'Gemini',
};

export function Header({
  provider,
  tablesOpen,
  onGoHome,
  onToggleTables,
  onUploadFile,
  onRunSafetyTest,
  onOpenSettings,
}: HeaderProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  return (
    <header className="h-14 px-5 sm:px-8 border-b border-white/10 bg-black flex items-center justify-between gap-4 shrink-0">
      <button
        type="button"
        onClick={onGoHome}
        className="inline-flex items-center gap-2 text-[15px] font-semibold tracking-tight text-white hover:text-zinc-300 transition-colors cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4 text-zinc-500" />
        <span>QueryPilot</span>
      </button>

      <div className="flex items-center gap-4 sm:gap-5 text-[13px]">
        <button
          type="button"
          onClick={onToggleTables}
          className={`inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
            tablesOpen ? 'text-white font-medium' : 'text-zinc-400 hover:text-white'
          }`}
        >
          <PanelLeft className="w-3.5 h-3.5" />
          <span>Tables</span>
        </button>

        <input
          ref={fileInputRef}
          type="file"
          accept=".csv,.json,.sqlite,.db,.sqlite3"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onUploadFile(file);
            e.target.value = '';
          }}
          className="hidden"
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex items-center gap-1.5 text-zinc-400 hover:text-white transition-colors cursor-pointer"
        >
          <Upload className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Import data</span>
        </button>

        <button
          type="button"
          onClick={onRunSafetyTest}
          className="hidden md:inline text-zinc-400 hover:text-rose-300 transition-colors cursor-pointer"
          title="Try a destructive prompt to see read-only protection block it"
        >
          Test safety
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          className="text-zinc-400 hover:text-white transition-colors cursor-pointer"
        >
          Model: <span className="text-white font-medium">{PROVIDER_LABELS[provider]}</span>
        </button>
      </div>
    </header>
  );
}
