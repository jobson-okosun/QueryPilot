import { useState } from 'react';
import type { ChartConfig, QueryResult } from '../types/index.ts';

interface AutoChartProps {
  result: QueryResult | null;
  chartConfig: ChartConfig | null;
}

export function AutoChart({ result, chartConfig }: AutoChartProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [modeOverride, setModeOverride] = useState<'bar' | 'line' | null>(null);

  if (!result || result.rows.length === 0) {
    return (
      <div className="py-12 text-center text-sm text-zinc-500">
        No data available to chart.
      </div>
    );
  }

  const firstRow = result.rows[0];
  const numericCols = result.columns.filter((c) => typeof firstRow[c] === 'number');
  const stringCols = result.columns.filter((c) => typeof firstRow[c] === 'string');

  const xKey =
    chartConfig?.xKey && result.columns.includes(chartConfig.xKey)
      ? chartConfig.xKey
      : stringCols[0] ?? result.columns[0];
  const yKey =
    chartConfig?.yKey && result.columns.includes(chartConfig.yKey)
      ? chartConfig.yKey
      : numericCols[0] ?? '';

  if (!yKey) {
    return (
      <div className="py-12 text-center text-sm text-zinc-500">
        This result set has no numeric metric column to plot.
      </div>
    );
  }

  const data = result.rows.slice(0, 14).map((r) => ({
    label: String(r[xKey] ?? ''),
    value: Number(r[yKey] ?? 0),
  }));

  const chartType = modeOverride ?? (chartConfig?.type === 'line' ? 'line' : 'bar');

  const maxVal = Math.max(...data.map((d) => d.value), 1);
  const width = 760;
  const height = 260;
  const padLeft = 64;
  const padRight = 24;
  const padTop = 24;
  const padBottom = 52;
  const innerW = width - padLeft - padRight;
  const innerH = height - padTop - padBottom;

  const formatY = (val: number) => {
    if (/(usd|mrr|volume|amount)/i.test(yKey)) {
      return val >= 1000 ? `$${(val / 1000).toFixed(1)}k` : `$${val.toFixed(0)}`;
    }
    return val >= 1000 ? `${(val / 1000).toFixed(1)}k` : `${val.toFixed(0)}`;
  };

  const stepX = innerW / Math.max(data.length, 1);

  const linePoints = data
    .map((d, i) => {
      const x = padLeft + i * stepX + stepX / 2;
      const y = padTop + innerH - (d.value / maxVal) * innerH;
      return `${x},${y}`;
    })
    .join(' ');

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium text-white">
          {chartConfig?.title || `${yKey} by ${xKey}`}
        </p>
        <div className="flex items-center gap-4 text-xs">
          <button
            type="button"
            onClick={() => setModeOverride('bar')}
            className={`transition-colors cursor-pointer ${
              chartType === 'bar' ? 'text-white font-semibold' : 'text-zinc-500 hover:text-zinc-300'
            }`}
          >
            Bar
          </button>
          <button
            type="button"
            onClick={() => setModeOverride('line')}
            className={`transition-colors cursor-pointer ${
              chartType === 'line' ? 'text-white font-semibold' : 'text-zinc-500 hover:text-zinc-300'
            }`}
          >
            Line
          </button>
        </div>
      </div>

      <div className="relative rounded-xl bg-[#0a0a0a] border border-white/10 p-4 overflow-x-auto">
        {hoveredIdx !== null && data[hoveredIdx] && (
          <div className="absolute top-3 right-4 text-xs font-mono-code text-white">
            <span className="text-zinc-400 mr-2">{data[hoveredIdx].label}:</span>
            <span className="text-[#c6ff34] font-semibold">
              {/(usd|mrr|volume|amount)/i.test(yKey)
                ? `$${data[hoveredIdx].value.toLocaleString(undefined, { maximumFractionDigits: 2 })}`
                : data[hoveredIdx].value.toLocaleString()}
            </span>
          </div>
        )}

        <svg viewBox={`0 0 ${width} ${height}`} className="w-full min-w-[540px] h-[260px]">
          {[0, 0.25, 0.5, 0.75, 1].map((t) => {
            const y = padTop + innerH - t * innerH;
            return (
              <g key={t}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  stroke="rgba(255,255,255,0.07)"
                />
                <text
                  x={padLeft - 10}
                  y={y + 4}
                  textAnchor="end"
                  fill="#71717a"
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {formatY(maxVal * t)}
                </text>
              </g>
            );
          })}

          {chartType === 'bar' ? (
            data.map((d, i) => {
              const barW = Math.min(36, stepX * 0.58);
              const x = padLeft + i * stepX + (stepX - barW) / 2;
              const barH = Math.max(2, (d.value / maxVal) * innerH);
              const y = padTop + innerH - barH;
              const isHovered = hoveredIdx === i;

              return (
                <g
                  key={d.label + i}
                  onMouseEnter={() => setHoveredIdx(i)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  className="cursor-pointer"
                >
                  <rect
                    x={x}
                    y={y}
                    width={barW}
                    height={barH}
                    rx={6}
                    fill={isHovered ? '#c6ff34' : '#7940d5'}
                    className="transition-colors duration-150"
                  />
                  <text
                    x={x + barW / 2}
                    y={height - padBottom + 18}
                    textAnchor="middle"
                    fill="#a1a1aa"
                    fontSize="10"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {d.label.length > 10 ? `${d.label.slice(0, 9)}…` : d.label}
                  </text>
                </g>
              );
            })
          ) : (
            <g>
              <polyline
                fill="none"
                stroke="#7940d5"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={linePoints}
              />
              {data.map((d, i) => {
                const cx = padLeft + i * stepX + stepX / 2;
                const cy = padTop + innerH - (d.value / maxVal) * innerH;
                const isHovered = hoveredIdx === i;
                return (
                  <g
                    key={d.label + i}
                    onMouseEnter={() => setHoveredIdx(i)}
                    onMouseLeave={() => setHoveredIdx(null)}
                    className="cursor-pointer"
                  >
                    <circle
                      cx={cx}
                      cy={cy}
                      r={isHovered ? 6 : 4}
                      fill={isHovered ? '#c6ff34' : '#ffffff'}
                      stroke="#7940d5"
                      strokeWidth="2"
                    />
                    <text
                      x={cx}
                      y={height - padBottom + 18}
                      textAnchor="middle"
                      fill="#a1a1aa"
                      fontSize="10"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {d.label.length > 8 ? d.label.slice(0, 7) : d.label}
                    </text>
                  </g>
                );
              })}
            </g>
          )}
        </svg>
      </div>
    </div>
  );
}
