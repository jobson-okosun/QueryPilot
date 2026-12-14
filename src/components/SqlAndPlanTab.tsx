import { useState } from 'react';
import { Check, Copy, Play } from 'lucide-react';
import type { ExplainAnalysis, GuardrailReport } from '../types/index.ts';

interface SqlAndPlanTabProps {
  sql: string;
  onSqlChange: (val: string) => void;
  onRunSql: () => void;
  guardrail: GuardrailReport | null;
  explainAnalysis: ExplainAnalysis | null;
  optimizationTips: string[];
}

export function SqlAndPlanTab({
  sql,
  onSqlChange,
  onRunSql,
  guardrail,
  explainAnalysis,
  optimizationTips,
}: SqlAndPlanTabProps) {
  const [copiedSql, setCopiedSql] = useState(false);
  const [copiedIndexIdx, setCopiedIndexIdx] = useState<number | null>(null);

  const copyText = async (text: string, onDone: () => void) => {
    try {
      await navigator.clipboard.writeText(text);
      onDone();
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div className="space-y-6">
      {/* Editable SQL Editor */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs text-zinc-400">
            {guardrail?.safe ? (
              <span>
                Read-only SQL{guardrail.limitApplied ? ' · Auto-limited to 250 rows' : ''}
              </span>
            ) : (
              <span className="text-rose-300">Blocked before execution</span>
            )}
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() =>
                void copyText(sql, () => {
                  setCopiedSql(true);
                  setTimeout(() => setCopiedSql(false), 1500);
                })
              }
              className="text-xs text-zinc-400 hover:text-white inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              {copiedSql ? <Check className="w-3.5 h-3.5 text-[#c6ff34]" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedSql ? 'Copied' : 'Copy'}</span>
            </button>
            <button
              type="button"
              onClick={onRunSql}
              className="h-8 px-3.5 rounded-lg bg-[#7940d5] hover:bg-[#6428c3] text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Play className="w-3 h-3 fill-current" />
              <span>Run SQL</span>
            </button>
          </div>
        </div>

        <textarea
          value={sql}
          onChange={(e) => onSqlChange(e.target.value)}
          spellCheck={false}
          rows={7}
          className="w-full rounded-xl bg-[#0a0a0a] border border-white/10 p-4 font-mono-code text-[13px] leading-[1.65] text-zinc-100 focus:outline-none focus:border-[#7940d5] resize-y"
        />
      </div>

      {/* Quiet Query Plan & Optimization Notes */}
      {(explainAnalysis || optimizationTips.length > 0) && (
        <div className="pt-6 border-t border-white/10 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-white">Query performance</h3>
            {explainAnalysis && (
              <span className="text-xs text-zinc-400">
                {explainAnalysis.hasTableScan
                  ? `Table scan on ${explainAnalysis.scannedTables.join(', ')}`
                  : 'Index-backed lookup'}
              </span>
            )}
          </div>

          {explainAnalysis && explainAnalysis.steps.length > 0 && (
            <div className="rounded-xl bg-[#0a0a0a] border border-white/10 divide-y divide-white/10">
              {explainAnalysis.steps.map((step, i) => (
                <div
                  key={`${step.id}-${i}`}
                  className="px-4 py-2.5 flex items-center justify-between gap-4 text-xs"
                >
                  <span className="font-mono-code text-zinc-300">{step.detail}</span>
                  <span
                    className={`font-mono-code text-[11px] shrink-0 ${
                      step.kind === 'index_search'
                        ? 'text-[#c6ff34]'
                        : step.kind === 'table_scan'
                          ? 'text-amber-300'
                          : 'text-zinc-500'
                    }`}
                  >
                    {step.kind === 'index_search'
                      ? 'Index'
                      : step.kind === 'table_scan'
                        ? 'Scan'
                        : 'Step'}
                  </span>
                </div>
              ))}
            </div>
          )}

          {(optimizationTips.length > 0 || (explainAnalysis?.recommendations.length ?? 0) > 0) && (
            <ul className="space-y-1.5 text-[13px] text-zinc-400 leading-relaxed list-disc pl-4">
              {explainAnalysis?.recommendations.map((rec, i) => (
                <li key={`rec-${i}`}>{rec}</li>
              ))}
              {optimizationTips.map((tip, i) => (
                <li key={`tip-${i}`}>{tip}</li>
              ))}
            </ul>
          )}

          {explainAnalysis && explainAnalysis.suggestedIndexSql.length > 0 && (
            <div className="space-y-2">
              {explainAnalysis.suggestedIndexSql.map((ddl, i) => (
                <div
                  key={i}
                  className="flex items-center justify-between gap-3 rounded-xl bg-[#0a0a0a] border border-white/10 px-4 py-2.5"
                >
                  <code className="font-mono-code text-xs text-zinc-200 truncate">{ddl}</code>
                  <button
                    type="button"
                    onClick={() =>
                      void copyText(ddl, () => {
                        setCopiedIndexIdx(i);
                        setTimeout(() => setCopiedIndexIdx(null), 1500);
                      })
                    }
                    className="text-xs text-zinc-400 hover:text-white inline-flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    {copiedIndexIdx === i ? (
                      <Check className="w-3.5 h-3.5 text-[#c6ff34]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedIndexIdx === i ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

