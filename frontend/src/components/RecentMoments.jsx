import React from "react";
import { Sparkles, AlertTriangle } from "lucide-react";
import { startOfWeek, addDays } from "date-fns";
import { useAuth } from "@/context/AuthContext";
import { useClassroom } from "@/context/ClassroomContext";
import { isPrivateFromOtherStaff } from "@/lib/rbac";
import { formatLogTime } from "@/data/supportContext";

const momentLabel = (type) => (type === "positive" ? "Positive" : "Support");

export const RecentMoments = ({ studentId, withinWeek = false, testid = "recent-moments" }) => {
  const { logs, role } = useClassroom();
  const { user } = useAuth();
  const weekStart = startOfWeek(new Date(), { weekStartsOn: 1 });
  const weekEnd = addDays(weekStart, 5);
  const moments = logs
    .filter((log) => log.studentId === studentId && (log.type === "positive" || log.type === "support"))
    .filter((log) => !isPrivateFromOtherStaff(log, user?.id, role))
    .filter((log) => {
      if (!withinWeek) return true;
      const when = new Date(log.timestamp);
      return when >= weekStart && when < weekEnd;
    })
    .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))
    .slice(0, 8);

  return (
    <section className="bg-white border border-slate-200 rounded-2xl p-4" data-testid={testid}>
      <h4 className="text-sm font-bold text-slate-900" style={{ fontFamily: "Outfit" }}>
        {withinWeek ? "Moments this week" : "Recent moments"}
      </h4>
      <p className="text-[11px] text-slate-500 mt-0.5">
        Positive moments and support notes from the classroom. Private reflections stay with the person who wrote them.
      </p>
      {moments.length === 0 ? (
        <p className="text-xs text-slate-400 mt-3">
          {withinWeek ? "No moments logged this week." : "No moments logged yet."}
        </p>
      ) : (
        <ul className="mt-3 space-y-2">
          {moments.map((log) => {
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
      )}
    </section>
  );
};
