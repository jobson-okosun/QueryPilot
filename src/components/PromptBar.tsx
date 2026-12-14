import { Loader2 } from 'lucide-react';

interface PromptExample {
  label: string;
  prompt: string;
}

interface PromptBarProps {
  prompt: string;
  isGenerating: boolean;
  examples: PromptExample[];
  onPromptChange: (value: string) => void;
  onSubmit: (overridePrompt?: string) => void;
}

export function PromptBar({
  prompt,
  isGenerating,
  examples,
  onPromptChange,
  onSubmit,
}: PromptBarProps) {
  return (
    <div className="space-y-2.5">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
        className="h-12 rounded-xl bg-[#0a0a0a] border border-white/15 pl-4 pr-1.5 flex items-center gap-2 focus-within:border-[#7940d5] transition-colors"
      >
        <input
          type="text"
          value={prompt}
          onChange={(e) => onPromptChange(e.target.value)}
          placeholder="Ask a question about your data..."
          className="flex-1 bg-transparent text-sm text-white placeholder:text-zinc-500 focus:outline-none min-w-0"
        />
        <button
          type="submit"
          disabled={isGenerating || !prompt.trim()}
          className="h-9 px-4 rounded-lg bg-[#7940d5] hover:bg-[#6428c3] disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-medium inline-flex items-center gap-2 transition-colors shrink-0 cursor-pointer"
        >
          {isGenerating ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Running</span>
            </>
          ) : (
            <span>Ask</span>
          )}
        </button>
      </form>

      {examples.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-zinc-500">
          <span>Examples:</span>
          {examples.map((ex, i) => (
            <span key={ex.label} className="inline-flex items-center gap-2">
              {i > 0 && <span className="text-zinc-700">&middot;</span>}
              <button
                type="button"
                disabled={isGenerating}
                onClick={() => {
                  onPromptChange(ex.prompt);
                  onSubmit(ex.prompt);
                }}
                className="hover:text-zinc-200 transition-colors cursor-pointer"
              >
                {ex.label}
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
