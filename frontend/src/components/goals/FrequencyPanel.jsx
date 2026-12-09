import React from "react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  ResponsiveContainer,
  Tooltip,
  CartesianGrid,
  ReferenceLine,
} from "recharts";
import { LineChart as LineChartIcon, Minus, Plus } from "lucide-react";
import { toast } from "sonner";
import { useClassroom } from "@/context/ClassroomContext";

const monthDayLabel = (iso) => {
  if (!iso) return "";
  const parts = String(iso).split("-");
  return `${parseInt(parts[1], 10)}/${parseInt(parts[2], 10)}`;
};

const countPoints = (history) =>
  (history || [])
    .filter((point) => Number.isFinite(point?.count))
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((point) => ({ dateLabel: monthDayLabel(point.date), count: point.count, date: point.date }));

export const FrequencyPanel = ({ testidPrefix, count = 0, baseline = 0, targetCount = null, history, onChange, onEditTarget = null, color = "#4F46E5", extraHeader = null }) => {
  const { can } = useClassroom();
  const readOnly = !can("log_trials");
  const chartData = countPoints(history);
  const average = chartData.length
    ? Math.round(chartData.reduce((sum, point) => sum + point.count, 0) / chartData.length)
    : 0;
  const today = Math.max(0, Math.round(Number(count) || 0));
  const starting = Math.max(0, Math.round(Number(baseline) || 0));
  const change = (delta) => {
    if (readOnly) {
      toast.error("View-only access: your role can't log a count.");
      return;
    }
    if (delta < 0 && today === 0) return;
    onChange(delta);
  };

  return (
    <>
      <div className="mt-3 flex items-end justify-between gap-3" data-testid={`${testidPrefix}-today-count`}>
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Today</p>
          <p
            className="text-3xl font-extrabold text-slate-900 leading-none mt-1"
            style={{ fontFamily: "Fredoka" }}
            data-testid={`${testidPrefix}-today-count-value`}
          >
            {today}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">
            {today === 1 ? "time counted" : "times counted"}
            {targetCount ? ` · target ${targetCount} a day` : ""}
            <span data-testid={`${testidPrefix}-baseline-label`}>
              {" "}· baseline {starting}
            </span>
            {onEditTarget ? (
              <button
                type="button"
                onClick={onEditTarget}
                data-testid={`${testidPrefix}-edit-count-target`}
                className="ml-2 font-semibold text-teal-700"
              >
                Edit
              </button>
            ) : null}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            data-testid={`${testidPrefix}-count-minus`}
            onClick={() => change(-1)}
            disabled={readOnly || today === 0}
            className="w-10 h-10 rounded-xl border border-slate-200 bg-white text-slate-700 inline-flex items-center justify-center disabled:opacity-40 hover:bg-slate-50"
            aria-label="Subtract one"
          >
            <Minus className="w-4 h-4" />
          </button>
          <button
            type="button"
            data-testid={`${testidPrefix}-count-plus`}
            onClick={() => change(1)}
            disabled={readOnly}
            className="h-10 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold inline-flex items-center gap-1 disabled:opacity-40"
            aria-label="Add one"
          >
            <Plus className="w-4 h-4" />
            1
          </button>
        </div>
      </div>

      <div className="mt-4 pt-3 border-t border-slate-100">
        <div className="flex items-center justify-between mb-2 gap-2">
          <div className="flex flex-col leading-tight">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500" data-testid={`${testidPrefix}-trend-label`}>
              Trend · times counted
            </span>
            <span className="text-[13px] font-bold text-slate-800 mt-0.5" data-testid={`${testidPrefix}-count-average`}>
              Daily average:{" "}
              <span className="text-indigo-700" style={{ fontFamily: "Fredoka" }}>
                {average}
              </span>
            </span>
          </div>
          {extraHeader}
        </div>
        {chartData.length === 0 ? (
          <div
            data-testid={`${testidPrefix}-chart-empty`}
            className="flex flex-col items-center justify-center text-center py-6 px-4 rounded-xl border border-dashed border-slate-300 bg-slate-50"
          >
            <LineChartIcon className="w-5 h-5 text-slate-400 mb-1.5" />
            <p className="text-xs font-semibold text-slate-600">No counts yet.</p>
            <p className="text-[11px] text-slate-500 mt-0.5">Tap + 1 each time it happens today.</p>
          </div>
        ) : (
          <div className="h-32 w-full" data-testid={`${testidPrefix}-trend-chart`}>
            <ResponsiveContainer width="100%" height="100%" minHeight={100}>
              <LineChart data={chartData} margin={{ top: 8, right: 20, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="dateLabel" tick={{ fontSize: 10, fill: "#64748b" }} axisLine={false} tickLine={false} interval="preserveStartEnd" minTickGap={12} />
                <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: "#64748b" }} axisLine={false} tickLine={false} width={30} />
                <Tooltip
                  contentStyle={{ background: "white", border: "1px solid #E2E8F0", borderRadius: 8, fontSize: 11, padding: "4px 8px" }}
                  formatter={(value) => [value, "Count"]}
                />
                {starting > 0 && <ReferenceLine y={starting} stroke="#64748B" strokeDasharray="2 3" strokeWidth={1.5} />}
                {average > 0 && <ReferenceLine y={average} stroke="#94A3B8" strokeDasharray="4 4" strokeWidth={1.5} />}
                {targetCount ? <ReferenceLine y={targetCount} stroke="#4F46E5" strokeDasharray="6 3" strokeWidth={1.5} /> : null}
                <Line type="monotone" dataKey="count" stroke={color} strokeWidth={2.6} dot={{ r: 3, fill: color }} activeDot={{ r: 5 }} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </>
  );
};
