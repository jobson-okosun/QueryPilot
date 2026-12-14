import { X } from 'lucide-react';
import type { AiProvider } from '../types/index.ts';

interface ProviderModalProps {
  open: boolean;
  provider: AiProvider;
  apiKey: string;
  onChangeProvider: (provider: AiProvider) => void;
  onChangeApiKey: (key: string) => void;
  onClose: () => void;
}

export function ProviderModal({
  open,
  provider,
  apiKey,
  onChangeProvider,
  onChangeApiKey,
  onClose,
}: ProviderModalProps) {
  if (!open) return null;

  const options: Array<{ id: AiProvider; name: string; desc: string }> = [
    {
      id: 'sandbox',
      name: 'Demo mode (no key required)',
      desc: 'Runs locally with zero setup so you can explore the database immediately.',
    },
    {
      id: 'openai',
      name: 'OpenAI · gpt-4o-mini',
      desc: 'Live SQL generation with schema context and automatic syntax repair.',
    },
    {
      id: 'gemini',
      name: 'Google Gemini · 3.5 Flash Lite',
      desc: 'Fast live SQL generation with schema context and automatic syntax repair.',
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-[#0a0a0a] border border-white/15 p-6 shadow-2xl space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold text-white">Model settings</h3>
          <button
            type="button"
            onClick={onClose}
            className="text-zinc-400 hover:text-white transition-colors cursor-pointer"
            aria-label="Close settings"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-2">
          {options.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChangeProvider(opt.id)}
              className={`w-full text-left rounded-xl p-3.5 border transition-colors cursor-pointer ${
                provider === opt.id
                  ? 'bg-[#7940d5]/15 border-[#7940d5] text-white'
                  : 'bg-black border-white/10 text-zinc-300 hover:border-white/25'
              }`}
            >
              <p className="text-[13px] font-medium mb-0.5">{opt.name}</p>
              <p className="text-xs text-zinc-400 leading-relaxed">{opt.desc}</p>
            </button>
          ))}
        </div>

        {provider !== 'sandbox' && (
          <div className="space-y-2">
            <label className="block text-xs font-medium text-zinc-300">
              API key (kept in memory only)
            </label>
            <input
              type="password"
              value={apiKey}
              onChange={(e) => onChangeApiKey(e.target.value)}
              placeholder={
                provider === 'openai'
                  ? 'sk-... (optional if set on server)'
                  : 'AIza... or AQ... (optional if set on server)'
              }
              className="w-full rounded-xl bg-black border border-white/15 px-3.5 py-2.5 font-mono-code text-xs text-white placeholder:text-zinc-600 focus:outline-none focus:border-[#7940d5]"
            />
            <p className="text-[11px] text-zinc-500 leading-relaxed">
              Never stored in cookies or localStorage. Leave blank if your deployment provides server environment keys.
            </p>
          </div>
        )}

        <button
          type="button"
          onClick={onClose}
          className="w-full h-10 rounded-xl bg-[#7940d5] hover:bg-[#6428c3] text-white text-xs font-medium transition-colors cursor-pointer"
        >
          Done
        </button>
      </div>
    </div>
  );
}
