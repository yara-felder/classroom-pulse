import React from "react";
import { Sparkles, AlertTriangle } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useClassroom } from "@/context/ClassroomContext";
import { isPrivateFromOtherStaff } from "@/lib/rbac";
import { formatLogTime } from "@/data/supportContext";
import { formatSchoolDay, logCalendarDate, schoolCalendarDate, shiftSchoolDay, weekdayBounds } from "@/lib/pointCycle";

const momentLabel = (type) => (type === "positive" ? "Positive" : "Support");

const dayHeading = (day, today) => {
  if (!day) return "Undated";
  if (day === today) return "Today";
  if (day === shiftSchoolDay(today, -1)) return "Yesterday";
  return formatSchoolDay(day);
};

export const RecentMoments = ({ studentId, withinWeek = false, todayOnly = false, compact = false, testid = "recent-moments" }) => {
  const { logs, role } = useClassroom();
  const { user } = useAuth();
  const week = weekdayBounds(0);
  const today = schoolCalendarDate(new Date());
  const earliest = shiftSchoolDay(today, -21);
  const moments = logs
    .filter((log) => log.studentId === studentId && (log.type === "positive" || log.type === "support"))
    .filter((log) => !isPrivateFromOtherStaff(log, user?.id, role))
    .filter((log) => {
      const day = logCalendarDate(log);
      if (todayOnly) return day === today;
      if (withinWeek) return day >= week.startIso && day <= week.endIso;
      if (!day) return true;
      return day >= earliest && day <= today;
    })
    .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
  const byDay = new Map();
  moments.forEach((log) => {
    const day = logCalendarDate(log) || "";
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push(log);
  });
  const groups = [...byDay.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([day, dayLogs]) => ({ day, label: dayHeading(day, today), logs: dayLogs }));

  return (
    <section className="bg-white border border-slate-200 rounded-2xl p-4" data-testid={testid}>
      <h4 className="text-sm font-bold text-slate-900" style={{ fontFamily: "Outfit" }}>
        {todayOnly ? "Today's Logs" : withinWeek ? "Moments this week" : "Positive and support logs"}
      </h4>
      <p className="text-[11px] text-slate-500 mt-0.5">
        {todayOnly
          ? "Positive and support logs from today. Private reflections stay with the person who wrote them."
          : "Each school day the classroom logged. Private reflections stay with the person who wrote them."}
      </p>
      {moments.length === 0 ? (
        <p className="text-xs text-slate-400 mt-3" data-testid={`${testid}-empty`}>
          {todayOnly ? "Nothing logged yet today." : withinWeek ? "No moments logged this week." : "No moments logged yet."}
        </p>
      ) : (
        <div className={compact ? "mt-2 max-h-36 overflow-y-auto pr-1" : "mt-3 space-y-3"} data-testid={`${testid}-scroll`}>
          {groups.map((group) => (
            <div key={group.day || "undated"}>
              {!todayOnly && (
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{group.label}</p>
              )}
              <ul className={todayOnly ? "space-y-2" : "mt-1.5 space-y-2"}>
                {group.logs.map((log) => {
                  const positive = log.type === "positive";
                  return (
                    <li key={log.id} className="rounded-xl border border-slate-100 px-3 py-2" data-testid={`${testid}-${log.id}`}>
                      <p className={`flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider ${positive ? "text-emerald-700" : "text-amber-700"}`}>
                        {positive ? <Sparkles className="w-3.5 h-3.5" /> : <AlertTriangle className="w-3.5 h-3.5" />}
                        {momentLabel(log.type)}
                      </p>
                      <p className="text-sm font-semibold text-slate-900">{log.tag || momentLabel(log.type)}</p>
                      <p className="text-xs text-slate-500">{formatLogTime(log.timestamp)}</p>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};
