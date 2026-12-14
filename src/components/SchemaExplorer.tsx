import { useRef, useState } from 'react';
import { ChevronDown, ChevronRight, RotateCcw, Upload } from 'lucide-react';
import type { SchemaMetadata } from '../types/index.ts';

interface SchemaExplorerProps {
  schema: SchemaMetadata | null;
  activeTable: string | null;
  isCustomData: boolean;
  onPreviewTable: (tableName: string) => void;
  onUploadFile: (file: File) => void;
  onResetSample: () => void;
}

export function SchemaExplorer({
  schema,
  activeTable,
  isCustomData,
  onPreviewTable,
  onUploadFile,
  onResetSample,
}: SchemaExplorerProps) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!schema) {
    return <div className="p-4 text-xs text-zinc-500">Loading tables...</div>;
  }

  const toggleExpand = (name: string) => {
    setExpanded((prev) => ({ ...prev, [name]: !prev[name] }));
  };

  return (
    <div className="h-full flex flex-col bg-black">
      <div className="px-4 py-3.5 border-b border-white/10 flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-zinc-300 truncate">{schema.databaseName}</span>
        <span className="text-[11px] text-zinc-600 shrink-0">{schema.totalRows.toLocaleString()} rows</span>
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
        {schema.tables.map((table) => {
          const isOpen = Boolean(expanded[table.name]);
          const isPreviewing = activeTable === table.name;

          return (
            <div key={table.name}>
              <button
                type="button"
                onClick={() => toggleExpand(table.name)}
                className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-left transition-colors cursor-pointer ${
                  isPreviewing
                    ? 'bg-white/[0.06] text-white'
                    : 'text-zinc-300 hover:bg-white/[0.04] hover:text-white'
                }`}
              >
                <span className="inline-flex items-center gap-2 min-w-0">
                  {isOpen ? (
                    <ChevronDown className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                  )}
                  <span className="font-mono-code text-xs truncate">{table.name}</span>
                </span>
                <span className="font-mono-code text-[11px] text-zinc-500 shrink-0">
                  {table.rowCount.toLocaleString()}
                </span>
              </button>

              {isOpen && (
                <div className="pl-7 pr-2.5 pb-2.5 pt-1 space-y-1">
                  <button
                    type="button"
                    onClick={() => onPreviewTable(table.name)}
                    className="text-[11px] font-medium text-[#ac85eb] hover:text-white transition-colors mb-1.5 block cursor-pointer"
                  >
                    Preview rows &rarr;
                  </button>
                  {table.columns.map((col) => (
                    <div
                      key={col.name}
                      className="flex items-center justify-between gap-2 text-[11px] py-0.5"
                    >
                      <span className="font-mono-code text-zinc-400 truncate">{col.name}</span>
                      <span className="font-mono-code text-[10px] text-zinc-600 shrink-0">
                        {col.type.toLowerCase()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="px-4 py-3 border-t border-white/10 space-y-2 text-xs">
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
          className="w-full flex items-center gap-2 text-zinc-300 hover:text-white transition-colors cursor-pointer"
        >
          <Upload className="w-3.5 h-3.5 text-zinc-500" />
          <span>Import CSV, JSON, or SQLite</span>
        </button>

        {isCustomData && (
          <button
            type="button"
            onClick={onResetSample}
            className="w-full flex items-center gap-2 text-zinc-500 hover:text-zinc-200 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset to sample data</span>
          </button>
        )}
      </div>
    </div>
  );
}
