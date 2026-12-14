import type { HistoryEntry, TelemetryStats } from '../types/index.ts';

interface TelemetryPanelProps {
  stats: TelemetryStats;
  history: HistoryEntry[];
  onReplayHistory: (entry: HistoryEntry) => void;
}

export function TelemetryPanel({ stats, history, onReplayHistory }: TelemetryPanelProps) {
  const passRate =
    stats.totalQueries > 0
      ? `${Math.round((stats.passedQueries / stats.totalQueries) * 100)}%`
      : '100%';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
        <span>Recent queries</span>
        <span>
          {stats.totalQueries} runs &middot; {passRate} safe &middot; avg {stats.avgSqlMs} ms
        </span>
      </div>

      {history.length === 0 ? (
        <p className="py-10 text-center text-sm text-zinc-500">No queries run yet in this session.</p>
      ) : (
        <div className="rounded-xl border border-white/10 bg-[#0a0a0a] divide-y divide-white/10">
          {history.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onReplayHistory(item)}
              className="w-full text-left px-4 py-3.5 hover:bg-white/[0.03] transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between gap-4 mb-1">
                <span className="text-[13px] font-medium text-white truncate">{item.prompt}</span>
                <span
                  className={`text-xs shrink-0 ${
                    item.safe ? 'text-zinc-500' : 'text-rose-400'
                  }`}
                >
                  {item.safe ? `${item.rowCount} rows · ${item.executionMs} ms` : 'Blocked'}
                </span>
              </div>
              <p className="font-mono-code text-xs text-zinc-500 truncate">{item.sql}</p>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
