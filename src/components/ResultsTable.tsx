import { useMemo, useState } from 'react';
import { ArrowDownUp } from 'lucide-react';
import type { QueryResult } from '../types/index.ts';

interface ResultsTableProps {
  result: QueryResult | null;
}

function downloadBlob(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function formatCell(col: string, val: unknown): string {
  if (val === null || val === undefined) return '—';
  if (typeof val === 'number' && /(usd|mrr|volume|amount)/i.test(col)) {
    return `$${val.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  if (typeof val === 'number') {
    return val.toLocaleString();
  }
  return String(val);
}

export function ResultsTable({ result }: ResultsTableProps) {
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortAsc, setSortAsc] = useState(false);

  const sortedRows = useMemo(() => {
    if (!result) return [];
    if (!sortCol) return result.rows;
    return [...result.rows].sort((a, b) => {
      const av = a[sortCol];
      const bv = b[sortCol];
      if (typeof av === 'number' && typeof bv === 'number') {
        return sortAsc ? av - bv : bv - av;
      }
      return sortAsc
        ? String(av ?? '').localeCompare(String(bv ?? ''))
        : String(bv ?? '').localeCompare(String(av ?? ''));
    });
  }, [result, sortCol, sortAsc]);

  if (!result) {
    return (
      <div className="py-12 text-center text-sm text-zinc-500">
        No results to display. Ask a question or inspect the SQL tab.
      </div>
    );
  }

  const handleSort = (col: string) => {
    if (sortCol === col) setSortAsc(!sortAsc);
    else {
      setSortCol(col);
      setSortAsc(false);
    }
  };

  const exportCsv = () => {
    const header = result.columns.join(',');
    const body = result.rows
      .map((row) =>
        result.columns
          .map((c) => `"${String(row[c] ?? '').replace(/"/g, '""')}"`)
          .join(',')
      )
      .join('\n');
    downloadBlob(`${header}\n${body}`, 'querypilot-results.csv', 'text/csv;charset=utf-8;');
  };

  const exportJson = () => {
    downloadBlob(JSON.stringify(result.rows, null, 2), 'querypilot-results.json', 'application/json');
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between text-xs text-zinc-400">
        <span>
          Showing {result.rowCount} {result.rowCount === 1 ? 'row' : 'rows'}
        </span>
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={exportCsv}
            className="hover:text-white transition-colors cursor-pointer"
          >
            Export CSV
          </button>
          <button
            type="button"
            onClick={exportJson}
            className="hover:text-white transition-colors cursor-pointer"
          >
            Export JSON
          </button>
        </div>
      </div>

      <div className="rounded-xl border border-white/10 bg-[#0a0a0a] overflow-hidden">
        <div className="overflow-x-auto max-h-[420px]">
          <table className="w-full border-collapse text-left">
            <thead className="sticky top-0 bg-black z-10">
              <tr>
                {result.columns.map((col) => (
                  <th
                    key={col}
                    onClick={() => handleSort(col)}
                    className="py-3 px-4 border-b border-white/10 font-mono-code text-[11px] font-medium text-zinc-400 hover:text-white cursor-pointer whitespace-nowrap select-none"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <span>{col}</span>
                      <ArrowDownUp className="w-3 h-3 opacity-40" />
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {sortedRows.map((row, idx) => (
                <tr key={idx} className="hover:bg-white/[0.03] transition-colors">
                  {result.columns.map((col) => {
                    const raw = row[col];
                    const str = formatCell(col, raw);
                    const isStatus = col === 'status' || col === 'kyc_status';
                    const statusColor =
                      raw === 'failed' || raw === 'restricted' || raw === 'canceled'
                        ? 'text-rose-400'
                        : raw === 'settled' || raw === 'success' || raw === 'verified' || raw === 'active'
                          ? 'text-[#c6ff34]'
                          : 'text-amber-300';

                    return (
                      <td
                        key={col}
                        className={`py-3 px-4 text-[13px] whitespace-nowrap max-w-[300px] truncate ${
                          typeof raw === 'number'
                            ? 'font-mono-code text-zinc-100'
                            : isStatus
                              ? `font-medium ${statusColor}`
                              : raw === null
                                ? 'text-zinc-600'
                                : 'text-zinc-200'
                        }`}
                      >
                        {str}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
