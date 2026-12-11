import React, { createContext, useContext, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { DEFAULT_DIGEST_SETTINGS, lastScheduledAt } from "@/lib/digestSchedule";
import { DEFAULT_POINT_SETTINGS, cycleBounds, logCalendarDate, schoolCalendarDate } from "@/lib/pointCycle";
import { rollTrials } from "@/lib/trialDay";
import { buildDigestSnapshot } from "@/lib/digest";
import { buildOriginalDraft, mergeDraft, compileDigestHtml, isDraftEdited, digestFooter } from "@/lib/digestDraft";
import { FERPA_NOTICE } from "@/lib/ferpa";
import { INITIAL_STUDENTS, CLASS_SECTIONS, INITIAL_SKILLS } from "@/data/mockData";
import { computeMasteryStreak, DEFAULT_MASTERY } from "@/components/goals/mastery";
import { scoreTrials } from "@/lib/goalSummaries";
import { useAuth } from "@/context/AuthContext";
import { can as canDo, DEFAULT_PRIVACY_SETTINGS, isAssignedCaseload, isOwnStudent } from "@/lib/rbac";
import { isSupabaseConfigured } from "@/lib/supabase";
import {
  loadClassroom,
  upsertStudent,
  patchStudents,
  deleteStudentRow,
  setPulloutPlacement,
  deleteLogRow,
  insertLog,
  localCalendarDate,
  patchLog,
  upsertSkill,
  deleteSkillRow,
  deleteIepGoalRow,
  upsertIepGoal,
  upsertSettings,
  invokeSendDigest,
  mapSend,
} from "@/lib/db";

const LOGS_KEY = "cp_logs";
const POINT_SETTINGS_KEY = "cp_point_settings";
const DIGEST_SETTINGS_KEY = "cp_digest_settings";
const DIGEST_SENDS_KEY = "cp_digest_sends";
const DIGEST_DRAFTS_KEY = "cp_digest_drafts";
const PRIVACY_KEY = "cp_privacy_settings";
const VIEW_AS_KEY = "cp_view_as";

const readLS = (key, fallback) => {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
};

const EMPTY_CHECKLIST = { done: {}, dismissed: false, collapsed: false };
const checklistKeyFor = (user) => (user ? `cp_checklist_${user.email || user.id || "me"}` : null);

const ClassroomContext = createContext(null);

const deriveStatus = (sk) => {
  if (computeMasteryStreak(sk.history, sk.mastery || DEFAULT_MASTERY).met) return "Mastered";
  return "In Progress";
};

const DELTA = { independent: 5, prompted: 2, refused: 0 };
const LABEL = { independent: "Independent", prompted: "Prompted", refused: "N/A" };

const buildInitialSkillsByStudent = (students) => {
  const map = {};
  const today = new Date();
  const isoIn = (days) => {
    const d = new Date(today);
    d.setDate(d.getDate() + days);
    return d.toISOString().slice(0, 10);
  };
  const daysOut = [30, 45, 60];
  students.forEach((s, sIdx) => {
    const accuracy = INITIAL_SKILLS.map((sk, idx) => {
      const seeded = Math.min(100, Math.max(0, sk.progress + (idx * 3 - s.supportCount * 2)));
      const seedKey = (sIdx + 1) * 37 + (idx + 1) * 13;
      const seededAttempted = (sk.trials || []).filter((t) => t !== null);
      const seededToday = seededAttempted.length
        ? Math.round((seededAttempted.filter((t) => t === "independent").length / seededAttempted.length) * 100)
        : null;
      const history = upsertTodayHistory(build30DayHistory(sk.baseline ?? 0, seeded, seedKey), seededToday);
      const base = {
        ...sk,
        id: `${s.id}-${sk.slug}`,
        progress: seeded,
        trials: [...sk.trials],
        trend: [...sk.trend],
        history,
        targetDate: isoIn(daysOut[idx] ?? 45),
      };
      base.trend[base.trend.length - 1] = seeded;
      return { ...base, status: deriveStatus(base) };
    });
    const countSeed = (sIdx + 3) * 17;
    map[s.id] = [
      ...accuracy,
      {
        id: `${s.id}-hand-raise`,
        slug: "hand-raise",
        name: "Raises a hand to join the lesson at least 5 times a day across 4 out of 5 school days.",
        progress: 0,
        baseline: 2,
        targetPercent: 0,
        targetDate: isoIn(45),
        domain: "Academic",
        reviewDate: isoIn(30),
        accommodations: ["Preferential Seating"],
        status: "In Progress",
        lastPrompt: null,
        trials: [null, null, null, null, null],
        trend: [0, 0, 0, 0, 0, 0, 0],
        history: buildCountHistory(2, 4, countSeed),
        measure: "frequency",
        count: (sIdx % 4) + 1,
        trialsDate: schoolCalendarDate(today),
        targetCount: 5,
      },
    ];
  });
  return map;
};

const todayIso = () => schoolCalendarDate(new Date());

const rollSkillMap = (byStudent, today = todayIso()) => {
  let changed = false;
  const next = {};
  Object.entries(byStudent || {}).forEach(([studentId, list]) => {
    next[studentId] = (list || []).map((record) => {
      const rolled = rollTrials(record, today);
      if (rolled !== record) changed = true;
      return rolled;
    });
  });
  return changed ? next : byStudent;
};

const seededRand = (seed) => {
  const x = Math.sin(seed) * 10000;
  return x - Math.floor(x);
};

const buildCountHistory = (baseline, currentLevel, seedKey) => {
  const history = [];
  const today = new Date();
  let kept = 0;
  for (let i = 21; i >= 1 && kept < 10; i--) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    const weekday = d.getDay();
    if (weekday === 0 || weekday === 6) continue;
    const date = schoolCalendarDate(d);
    if (!date) continue;
    const t = kept / 9;
    const noise = Math.round((seededRand(seedKey + i) - 0.5) * 2);
    const count = Math.max(0, Math.round(baseline + (currentLevel - baseline) * t + noise));
    history.push({ date, count });
    kept += 1;
  }
  return history;
};

const build30DayHistory = (baseline, currentLevel, seedKey) => {
  const history = [];
  const today = new Date();
  const days = 30;
  for (let i = days - 1; i >= 1; i--) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    const t = (days - 1 - i) / (days - 1);
    const trend = baseline + (currentLevel - baseline) * t;
    const noise = (seededRand(seedKey + i) - 0.5) * 10;
    const pct = Math.max(0, Math.min(100, Math.round(trend + noise)));
    const date = schoolCalendarDate(d);
    if (date) history.push({ date, percent: pct });
  }
  return history;
};

const upsertTodayHistory = (history, todayScore) => {
  const today = todayIso();
  const base = (history || []).filter((h) => h.date !== today);
  if (todayScore == null) return base;
  return [...base, { date: today, percent: todayScore }].sort((a, b) => a.date.localeCompare(b.date));
};

const upsertTodayCount = (history, count) => {
  const today = todayIso();
  const base = (history || []).filter((point) => point.date !== today);
  if (!count) return base;
  return [...base, { date: today, count }].sort((a, b) => a.date.localeCompare(b.date));
};

const withTodayCount = (record, delta) => {
  const today = todayIso();
  const current = rollTrials({ ...record, measure: "frequency" }, today);
  const count = Math.max(0, (Number(current.count) || 0) + delta);
  return {
    ...current,
    measure: "frequency",
    count,
    trialsDate: today,
    history: upsertTodayCount(current.history, count),
  };
};

const withTodayTrial = (record, trialIdx, level) => {
  const today = todayIso();
  const current = rollTrials(record, today);
  const trials = [...(current.trials || [null, null, null, null, null])];
  while (trials.length < 5) trials.push(null);
  trials[trialIdx] = level;
  const todayScore = scoreTrials(trials).score;
  const history = upsertTodayHistory(current.history, todayScore);
  return { record: { ...current, trials, trialsDate: today, history }, todayScore };
};

const buildInitialIepGoals = (students) => {
  const map = {};
  const today = new Date();
  const isoIn = (days) => {
    const d = new Date(today);
    d.setDate(d.getDate() + days);
    return d.toISOString().slice(0, 10);
  };
  const seeds = {
    "std-3": [
      {
        description:
          "Requests a break using a visual card in 4 out of 5 opportunities within a 30-minute activity.",
        domain: "Behavior / SEL",
        baseline: 30,
        targetPercent: 80,
        targetDate: isoIn(60),
        reviewDate: isoIn(30),
        accommodations: ["Visual Timer", "Movement Breaks", "Preferential Seating"],
        linkedSkillSlugs: ["request-a-break"],
        planType: "IEP",
      },
      {
        description: "Uses a break signal at least 3 times a day across 4 out of 5 school days.",
        domain: "Behavior / SEL",
        baseline: 1,
        targetDate: isoIn(60),
        reviewDate: isoIn(30),
        accommodations: ["Movement Breaks", "Visual Timer"],
        planType: "IEP",
        measure: "frequency",
        targetCount: 3,
        count: 1,
      },
    ],
    "std-6": [
      {
        description:
          "Initiates a task independently within 2 minutes in 4 out of 5 trials across academic periods.",
        domain: "Executive Functioning",
        baseline: 20,
        targetPercent: 80,
        targetDate: isoIn(75),
        reviewDate: isoIn(30),
        accommodations: ["Visual Schedule", "Chunked Directions", "Fidget Tool"],
        linkedSkillSlugs: ["task-initiation"],
        planType: "IEP",
      },
      {
        description: "Asks for help at least 4 times a day across 4 out of 5 school days.",
        domain: "Academic",
        baseline: 1,
        targetDate: isoIn(75),
        reviewDate: isoIn(30),
        accommodations: ["Chunked Directions"],
        planType: "IEP",
        measure: "frequency",
        targetCount: 4,
        count: 2,
      },
    ],
  };
  students.forEach((s, sIdx) => {
    if (!seeds[s.id]) return;
    map[s.id] = seeds[s.id].map((g, i) => {
      const seedKey = (sIdx + 7) * 41 + (i + 1) * 19;
      const frequency = g.measure === "frequency";
      if (frequency) {
        return {
          id: `iep-${s.id}-${i}`,
          ...g,
          trials: [null, null, null, null, null],
          trialsDate: schoolCalendarDate(today),
          history: buildCountHistory(g.baseline ?? 0, g.targetCount ?? 3, seedKey),
        };
      }
      const baseline = g.baseline ?? 20;
      const currentLevel = Math.round(baseline + ((g.targetPercent ?? 80) - baseline) * 0.6);
      const history = build30DayHistory(baseline, currentLevel, seedKey);
      return {
        id: `iep-${s.id}-${i}`,
        ...g,
        trials: [null, null, null, null, null],
        history,
      };
    });
  });
  return map;
};

const seedDemoStudents = () => {
  const ps = { ...DEFAULT_POINT_SETTINGS, ...readLS(POINT_SETTINGS_KEY, {}) };
  const logs = readLS(LOGS_KEY, []);
  const cycleStart = schoolCalendarDate(cycleBounds(ps).start);
  const resetStart = ps.lastResetAt ? schoolCalendarDate(ps.lastResetAt) : "";
  const balanceStart = resetStart && resetStart > cycleStart ? resetStart : cycleStart;
  return INITIAL_STUDENTS.map((s) => {
    const positiveLogs = logs.filter((log) => log.studentId === s.id && log.type === "positive");
    const active = positiveLogs.filter((log) => {
      const day = logCalendarDate(log);
      return day && day >= balanceStart;
    }).length;
    return {
      ...s,
      points: active,
      lifetimePoints: positiveLogs.length,
    };
  });
};

const localId = (prefix) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

export const ClassroomProvider = ({ children }) => {
  const { user: authUser, ready: authReady } = useAuth();
  const persistLive = Boolean(isSupabaseConfigured && authUser && !authUser.isDemo);
  const persistLiveRef = useRef(persistLive);
  persistLiveRef.current = persistLive;
  const ownerId = persistLive ? authUser.id : null;
  const [hydrated, setHydrated] = useState(false);
  const hydratedRef = useRef(false);
  const pendingStudentIds = useRef(new Set());
  const localSettingsStamp = useRef(0);

  const [pointSettings, setPointSettings] = useState(() => ({
    ...DEFAULT_POINT_SETTINGS,
    ...readLS(POINT_SETTINGS_KEY, {}),
  }));
  const [students, setStudents] = useState([]);
  const [logs, setLogs] = useState([]);
  const [detailedMode, setDetailedMode] = useState(false);
  const [classSection, setClassSection] = useState(CLASS_SECTIONS[0].id);
  const [skillsByStudent, setSkillsByStudent] = useState({});
  const studentsRef = useRef(students);
  const skillsRef = useRef(skillsByStudent);
  studentsRef.current = students;
  skillsRef.current = skillsByStudent;
  const [iepGoalsByStudent, setIepGoalsByStudent] = useState({});
  const iepGoalsRef = useRef(iepGoalsByStudent);
  iepGoalsRef.current = iepGoalsByStudent;
  const [customSkills, setCustomSkills] = useState([]);
  const [guide, setGuide] = useState(null);
  const [privacySettings, setPrivacySettings] = useState(() => ({
    ...DEFAULT_PRIVACY_SETTINGS,
    ...readLS(PRIVACY_KEY, {}),
  }));
  const [viewAsRole, setViewAsRoleState] = useState(() => readLS(VIEW_AS_KEY, null));
  const role = (authUser?.isDemo && viewAsRole) || authUser?.accessRole || "teacher";
  const can = (action) => canDo(role, action);
  const checklistKey = checklistKeyFor(authUser);
  const [checklist, setChecklist] = useState(EMPTY_CHECKLIST);
  const [digestSettings, setDigestSettings] = useState(() => ({
    ...DEFAULT_DIGEST_SETTINGS,
    ...readLS(DIGEST_SETTINGS_KEY, {}),
  }));
  const [digestSends, setDigestSends] = useState(() => readLS(DIGEST_SENDS_KEY, []));
  const [digestDrafts, setDigestDrafts] = useState(() => readLS(DIGEST_DRAFTS_KEY, {}));

  const catchPersist = (err) => {
    console.error(err);
    toast.error("Couldn't save", { description: err?.message || "Check your connection and try again." });
  };

  const saveRolled = (before, after, save) => {
    if (!persistLiveRef.current || !authUser?.id) return;
    Object.entries(after || {}).forEach(([studentId, list]) => {
      (list || []).forEach((record) => {
        const prev = (before?.[studentId] || []).find((item) => item.id === record.id);
        if (prev && prev !== record) save(record, studentId, record.ownerId || authUser.id).catch(catchPersist);
      });
    });
  };

  const nextId = (prefix) =>
    persistLiveRef.current && typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : localId(prefix);

  const applyLocalClassroom = () => {
    setPointSettings({ ...DEFAULT_POINT_SETTINGS, ...readLS(POINT_SETTINGS_KEY, {}) });
    setStudents(seedDemoStudents());
    setLogs(readLS(LOGS_KEY, []).map((l) => ({ ...l, includeInDigest: l.includeInDigest ?? !!l.notifyParent })));
    setClassSection(CLASS_SECTIONS[0].id);
    setSkillsByStudent(rollSkillMap(buildInitialSkillsByStudent(INITIAL_STUDENTS)));
    setIepGoalsByStudent(rollSkillMap(buildInitialIepGoals(INITIAL_STUDENTS)));
    setCustomSkills([]);
    setPrivacySettings({ ...DEFAULT_PRIVACY_SETTINGS, ...readLS(PRIVACY_KEY, {}) });
    setChecklist(checklistKey ? { ...EMPTY_CHECKLIST, ...readLS(checklistKey, EMPTY_CHECKLIST) } : EMPTY_CHECKLIST);
    setDigestSettings({ ...DEFAULT_DIGEST_SETTINGS, ...readLS(DIGEST_SETTINGS_KEY, {}) });
    setDigestSends(readLS(DIGEST_SENDS_KEY, []));
    setDigestDrafts(readLS(DIGEST_DRAFTS_KEY, {}));
    hydratedRef.current = true;
    setHydrated(true);
  };

  useEffect(() => {
    if (!authReady) return;
    if (!authUser || authUser.isDemo || !isSupabaseConfigured) {
      applyLocalClassroom();
      return;
    }
    let cancelled = false;
    hydratedRef.current = false;
    setHydrated(false);
    const stampAtStart = localSettingsStamp.current;
    (async () => {
      try {
        const data = await loadClassroom(authUser.id);
        if (cancelled) return;
        const serverIds = new Set(data.students.map((student) => student.id));
        pendingStudentIds.current.forEach((id) => {
          if (serverIds.has(id)) pendingStudentIds.current.delete(id);
        });
        const justAdded = studentsRef.current.filter(
          (student) => pendingStudentIds.current.has(student.id) && !serverIds.has(student.id)
        );
        const mergedStudents = [...justAdded, ...data.students];
        studentsRef.current = mergedStudents;
        setStudents(mergedStudents);
        setLogs(data.logs);
        const mergedSkills = { ...data.skillsByStudent };
        justAdded.forEach((student) => {
          if (skillsRef.current[student.id]) mergedSkills[student.id] = skillsRef.current[student.id];
        });
        const rolledSkills = rollSkillMap(mergedSkills);
        const rolledGoals = rollSkillMap(data.iepGoalsByStudent);
        saveRolled(mergedSkills, rolledSkills, upsertSkill);
        saveRolled(data.iepGoalsByStudent, rolledGoals, upsertIepGoal);
        skillsRef.current = rolledSkills;
        iepGoalsRef.current = rolledGoals;
        setSkillsByStudent(rolledSkills);
        setIepGoalsByStudent(rolledGoals);
        setDigestSends(data.digestSends);
        const s = data.settings;
        if (s) {
          if (localSettingsStamp.current === stampAtStart) {
            setDigestSettings({ ...DEFAULT_DIGEST_SETTINGS, ...(s.digest || {}) });
            setPointSettings({ ...DEFAULT_POINT_SETTINGS, ...(s.points || {}) });
          }
          setPrivacySettings({ ...DEFAULT_PRIVACY_SETTINGS, ...(s.privacy || {}) });
          setChecklist({ ...EMPTY_CHECKLIST, ...(s.checklist || {}) });
          setCustomSkills(s.custom_skills || []);
          setDigestDrafts(s.digest_drafts || {});
        }
        const studentPeriodIds = data.students.flatMap((student) =>
          Array.isArray(student.periodIds) && student.periodIds.length
            ? student.periodIds
            : student.periodId
              ? [student.periodId]
              : []
        );
        const pendingPeriods = justAdded.flatMap((student) =>
          Array.isArray(student.periodIds) ? student.periodIds : []
        );
        const preferred = s?.class_section || authUser.periods?.[0]?.id || null;
        const nextSection =
          pendingPeriods.length && !pendingPeriods.includes(preferred)
            ? pendingPeriods[0]
            : preferred && studentPeriodIds.includes(preferred)
              ? preferred
              : pendingPeriods[0] || studentPeriodIds[0] || preferred;
        if (nextSection) setClassSection(nextSection);
        hydratedRef.current = true;
        setHydrated(true);
      } catch (err) {
        catchPersist(err);
        hydratedRef.current = true;
        setHydrated(true);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, authUser?.id, authUser?.isDemo]);

  useEffect(() => {
    const rollNow = () => {
      const today = todayIso();
      const skills = rollSkillMap(skillsRef.current, today);
      if (skills !== skillsRef.current) {
        saveRolled(skillsRef.current, skills, upsertSkill);
        skillsRef.current = skills;
        setSkillsByStudent(skills);
      }
      const goals = rollSkillMap(iepGoalsRef.current, today);
      if (goals !== iepGoalsRef.current) {
        saveRolled(iepGoalsRef.current, goals, upsertIepGoal);
        iepGoalsRef.current = goals;
        setIepGoalsByStudent(goals);
      }
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") rollNow();
    };
    const id = setInterval(rollNow, 60000);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read the latest maps from refs; the school day is checked on a timer
  }, [authUser?.id]);

  useEffect(() => {
    if (persistLive || !hydrated) return;
    localStorage.setItem(LOGS_KEY, JSON.stringify(logs));
  }, [logs, persistLive, hydrated]);

  useEffect(() => {
    if (persistLive) return;
    localStorage.setItem(DIGEST_DRAFTS_KEY, JSON.stringify(digestDrafts));
  }, [digestDrafts, persistLive]);

  useEffect(() => {
    if (persistLive) return;
    localStorage.setItem(DIGEST_SETTINGS_KEY, JSON.stringify(digestSettings));
  }, [digestSettings, persistLive]);

  useEffect(() => {
    if (persistLive) return;
    localStorage.setItem(DIGEST_SENDS_KEY, JSON.stringify(digestSends));
  }, [digestSends, persistLive]);

  useEffect(() => {
    if (persistLive) return;
    localStorage.setItem(POINT_SETTINGS_KEY, JSON.stringify(pointSettings));
  }, [pointSettings, persistLive]);

  useEffect(() => {
    if (!persistLive || !hydrated || !ownerId) return;
    const t = setTimeout(() => {
      upsertSettings(ownerId, {
        digest: digestSettings,
        points: pointSettings,
        privacy: privacySettings,
        checklist,
        customSkills,
        digestDrafts,
        classSection,
      }).catch(catchPersist);
    }, 400);
    return () => clearTimeout(t);
  }, [
    persistLive,
    hydrated,
    ownerId,
    digestSettings,
    pointSettings,
    privacySettings,
    checklist,
    customSkills,
    digestDrafts,
    classSection,
  ]);

  const updatePrivacySettings = (u) =>
    setPrivacySettings((prev) => {
      const next = { ...prev, ...u };
      if (!persistLive) localStorage.setItem(PRIVACY_KEY, JSON.stringify(next));
      return next;
    });
  const setViewAsRole = (r) => {
    localStorage.setItem(VIEW_AS_KEY, JSON.stringify(r));
    setViewAsRoleState(r);
  };

  useEffect(() => {
    if (persistLive) return;
    setChecklist(checklistKey ? { ...EMPTY_CHECKLIST, ...readLS(checklistKey, EMPTY_CHECKLIST) } : EMPTY_CHECKLIST);
  }, [checklistKey, persistLive]);

  const updateChecklist = (updates) =>
    setChecklist((prev) => {
      const next = { ...prev, ...updates };
      if (!persistLive && checklistKey) localStorage.setItem(checklistKey, JSON.stringify(next));
      return next;
    });

  const markChecklist = (id) =>
    setChecklist((prev) => {
      if (prev.done[id]) return prev;
      const next = { ...prev, done: { ...prev.done, [id]: true } };
      if (!persistLive && checklistKey) localStorage.setItem(checklistKey, JSON.stringify(next));
      return next;
    });

  const saveDigestDraft = (studentId, overrides, weekStart) =>
    setDigestDrafts((prev) => ({ ...prev, [studentId]: { overrides, weekStart, savedAt: new Date().toISOString() } }));

  const clearDigestDraft = (studentId) =>
    setDigestDrafts((prev) => {
      const next = { ...prev };
      delete next[studentId];
      return next;
    });

  const updateDigestSettings = (updates) => {
    localSettingsStamp.current += 1;
    setDigestSettings((prev) => ({ ...prev, ...updates }));
  };
  const updatePointSettings = (updates) => {
    localSettingsStamp.current += 1;
    setPointSettings((prev) => ({ ...prev, ...updates }));
  };

  const resetPoints = (at = new Date()) => {
    setStudents((prev) => {
      if (persistLive && prev.length) {
        patchStudents(
          ownerId,
          prev.map((s) => s.id),
          { points: 0 }
        ).catch(catchPersist);
      }
      return prev.map((s) => ({ ...s, points: 0 }));
    });
    setPointSettings((prev) => ({ ...prev, lastResetAt: at.toISOString() }));
  };

  useEffect(() => {
    const check = () => {
      setPointSettings((prev) => {
        if (prev.cadence === "manual") return prev;
        const start = cycleBounds(prev).start.toISOString();
        if (!prev.cycleStartSeen) return { ...prev, cycleStartSeen: start };
        if (new Date(prev.cycleStartSeen) >= new Date(start)) return prev;
        setStudents((list) => {
          if (persistLiveRef.current && list.length && authUser?.id) {
            patchStudents(
              authUser.id,
              list.map((s) => s.id),
              { points: 0 }
            ).catch(catchPersist);
          }
          return list.map((s) => ({ ...s, points: 0 }));
        });
        return { ...prev, cycleStartSeen: start, lastResetAt: start };
      });
    };
    check();
    const id = setInterval(check, 60000);
    return () => clearInterval(id);
  }, [pointSettings.cadence, authUser?.id]);

  const sendDigest = async (studentId, entryIds, mode = "manual", content = {}) => {
    const personalNote = content.personalNote || "";
    const intro = content.intro || "";
    const homeConnection = content.homeConnection || "";
    const footer = content.footer || "";
    const edited = !!content.edited;
    const entry = {
      id: nextId("dg"),
      studentId,
      entryIds,
      mode,
      html: content.previewHtml || "",
      edited,
      sentAt: new Date().toISOString(),
    };
    if (persistLive) {
      const saved = await invokeSendDigest({
        studentId,
        entryIds,
        mode,
        edited,
        id: entry.id,
        personalNote,
        intro,
        homeConnection,
        footer,
      });
      const mapped = saved ? mapSend(saved) : entry;
      setDigestSends((prev) => [...prev, mapped]);
      clearDigestDraft(studentId);
      return mapped;
    }
    setDigestSends((prev) => [...prev, entry]);
    clearDigestDraft(studentId);
    return entry;
  };

  useEffect(() => {
    if (!hydrated) return;
    if (digestSettings.approvalMode !== "auto") return;
    const last = lastScheduledAt(digestSettings);
    if (digestSettings.lastAutoRunAt && new Date(digestSettings.lastAutoRunAt) >= last) return;
    const sentIds = new Set(digestSends.flatMap((s) => s.entryIds));
    const sentAt = last.toISOString();
    const auto = students
      .filter((s) => s.parentDigestEnabled !== false && s.guardianEmail)
      .filter((s) => role !== "case_manager" || isOwnStudent(s, authUser?.id))
      .map((s) => {
        const snap = buildDigestSnapshot({
          student: s,
          logs,
          skills: skillsByStudent[s.id],
          iepGoals: iepGoalsByStudent[s.id],
          sentIds,
          now: last,
        });
        if (!snap.queued.length) return null;
        const original = buildOriginalDraft(s, snap, digestSettings);
        const draft = mergeDraft(original, digestDrafts[s.id]);
        const html = compileDigestHtml({
          student: s,
          draft,
          footer: digestSettings.footer || digestFooter(authUser?.email),
          ferpa: FERPA_NOTICE,
        });
        return {
          id: persistLive ? crypto.randomUUID() : `dg-auto-${s.id}-${last.getTime()}`,
          studentId: s.id,
          entryIds: snap.queued.map((l) => l.id),
          mode: "auto",
          html,
          personalNote: draft.personalNote,
          intro: draft.intro,
          homeConnection: draft.homeConnection,
          footer: digestSettings.footer || digestFooter(authUser?.email),
          edited: isDraftEdited(draft, original),
          sentAt,
        };
      })
      .filter(Boolean);

    const run = async () => {
      if (persistLive && auto.length) {
        const saved = [];
        for (const a of auto) {
          try {
            const row = await invokeSendDigest({
              studentId: a.studentId,
              entryIds: a.entryIds,
              mode: "auto",
              edited: a.edited,
              id: a.id,
              personalNote: a.personalNote,
              intro: a.intro,
              homeConnection: a.homeConnection,
              footer: a.footer,
            });
            saved.push(row ? mapSend(row) : a);
            clearDigestDraft(a.studentId);
          } catch (err) {
            catchPersist(err);
          }
        }
        if (saved.length) {
          setDigestSends((prev) => {
            const seen = new Set(prev.map((p) => p.id));
            return [...prev, ...saved.filter((a) => !seen.has(a.id))];
          });
        }
      } else if (auto.length) {
        setDigestSends((prev) => {
          const seen = new Set(prev.map((p) => p.id));
          return [...prev, ...auto.filter((a) => !seen.has(a.id))];
        });
        auto.forEach((a) => clearDigestDraft(a.studentId));
      }
      setDigestSettings((prev) => ({ ...prev, lastAutoRunAt: new Date().toISOString() }));
    };
    run();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once per schedule change, not on every log/send update
  }, [hydrated, digestSettings.approvalMode, digestSettings.day, digestSettings.time, persistLive, authUser?.id]);

  const updateStudent = (id, updates) => {
    setStudents((prev) =>
      prev.map((s) => {
        if (s.id !== id) return s;
        const next = { ...s, ...updates };
        if (updates.periodId && !updates.periodIds) {
          next.periodIds = [updates.periodId];
          delete next.periodId;
        }
        if (Array.isArray(updates.periodIds)) {
          next.periodIds = [...new Set(updates.periodIds)];
        }
        if (updates.firstName != null || updates.lastName != null) {
          const parts = (next.name || "").split(" ");
          const fn = updates.firstName ?? parts[0] ?? "";
          const ln = updates.lastName ?? parts.slice(1).join(" ") ?? "";
          const fullName = `${fn} ${ln}`.trim();
          next.name = fullName;
        }
        if (persistLive) upsertStudent(next, ownerId).catch(catchPersist);
        return next;
      })
    );
  };

  const ownerFor = (studentId, record) =>
    record?.ownerId || studentsRef.current.find((item) => item.id === studentId)?.ownerId || ownerId;

  const addIepGoal = (studentId, goal) => {
    const id = nextId("iep");
    const row = { id, trials: [null, null, null, null, null], history: [], ownerId: ownerFor(studentId), ...goal };
    setIepGoalsByStudent((prev) => {
      const goals = { ...prev, [studentId]: [...(prev[studentId] || []), row] };
      iepGoalsRef.current = goals;
      return goals;
    });
    if (persistLive) upsertIepGoal(row, studentId, row.ownerId).catch(catchPersist);
  };

  const logIepTrial = (studentId, goalId, trialIdx, level) => {
    markChecklist("iep");
    setIepGoalsByStudent((prev) => {
      const list = prev[studentId] || [];
      const next = list.map((g) => {
        if (g.id !== goalId || g.archived) return g;
        const { record: updated } = withTodayTrial(g, trialIdx, level);
        if (persistLive) upsertIepGoal(updated, studentId, ownerFor(studentId, updated)).catch(catchPersist);
        return updated;
      });
      const goals = { ...prev, [studentId]: next };
      iepGoalsRef.current = goals;
      return goals;
    });
  };

  const logIepCount = (studentId, goalId, delta) => {
    markChecklist("iep");
    setIepGoalsByStudent((prev) => {
      const list = prev[studentId] || [];
      const next = list.map((goal) => {
        if (goal.id !== goalId || goal.archived) return goal;
        const updated = withTodayCount(goal, delta);
        if (persistLive) upsertIepGoal(updated, studentId, ownerFor(studentId, updated)).catch(catchPersist);
        return updated;
      });
      const goals = { ...prev, [studentId]: next };
      iepGoalsRef.current = goals;
      return goals;
    });
  };

  const setSkillMastery = (studentId, skillId, mastery) => {
    setSkillsByStudent((prev) => ({
      ...prev,
      [studentId]: (prev[studentId] || []).map((sk) => {
        if (sk.id !== skillId || sk.archived) return sk;
        const nextSk = { ...sk, mastery };
        const withStatus = { ...nextSk, status: deriveStatus(nextSk) };
        if (persistLive) upsertSkill(withStatus, studentId, ownerFor(studentId, withStatus)).catch(catchPersist);
        return withStatus;
      }),
    }));
  };

  const setIepCountPlan = (studentId, goalId, { baseline, targetCount }) => {
    setIepGoalsByStudent((prev) => {
      const next = {
        ...prev,
        [studentId]: (prev[studentId] || []).map((goal) => {
          if (goal.id !== goalId || goal.archived) return goal;
          const updated = {
            ...goal,
            baseline: baseline === undefined ? goal.baseline : Math.max(0, Math.round(Number(baseline) || 0)),
            targetCount:
              targetCount === undefined
                ? goal.targetCount
                : targetCount === "" || targetCount == null
                  ? null
                  : Math.max(0, Math.round(Number(targetCount) || 0)),
          };
          if (persistLive) upsertIepGoal(updated, studentId, ownerFor(studentId, updated)).catch(catchPersist);
          return updated;
        }),
      };
      iepGoalsRef.current = next;
      return next;
    });
  };

  const updateIepGoal = (studentId, goalId, patch) => {
    const student = studentsRef.current.find((item) => item.id === studentId);
    if (!canArchiveGoal(student)) return;
    setIepGoalsByStudent((prev) => {
      const next = {
        ...prev,
        [studentId]: (prev[studentId] || []).map((goal) => {
          if (goal.id !== goalId || goal.archived) return goal;
          const frequency = patch.measure === "frequency";
          const updated = {
            ...goal,
            description: String(patch.description ?? goal.description).trim(),
            domain: patch.domain ?? goal.domain,
            baseline: frequency
              ? Math.max(0, Math.round(Number(patch.baseline) || 0))
              : Math.max(0, Math.min(100, Math.round(Number(patch.baseline) || 0))),
            targetPercent: frequency
              ? goal.targetPercent
              : Math.max(0, Math.min(100, Math.round(Number(patch.targetPercent) || 0))),
            targetDate: patch.targetDate || null,
            reviewDate: patch.reviewDate || "",
            accommodations: Array.isArray(patch.accommodations) ? patch.accommodations : goal.accommodations,
            measure: frequency ? "frequency" : "accuracy",
            targetCount:
              frequency && patch.targetCount !== "" && patch.targetCount != null
                ? Math.max(0, Math.round(Number(patch.targetCount) || 0))
                : null,
          };
          if (persistLive) upsertIepGoal(updated, studentId, ownerFor(studentId, updated)).catch(catchPersist);
          return updated;
        }),
      };
      iepGoalsRef.current = next;
      return next;
    });
  };

  const setIepMastery = (studentId, goalId, mastery) => {
    setIepGoalsByStudent((prev) => ({
      ...prev,
      [studentId]: (prev[studentId] || []).map((g) => {
        if (g.id !== goalId || g.archived) return g;
        const updated = { ...g, mastery };
        if (persistLive) upsertIepGoal(updated, studentId, ownerFor(studentId, updated)).catch(catchPersist);
        return updated;
      }),
    }));
  };

  const addCustomSkill = (name, action = "") => {
    const skill = {
      id: nextId("custom"),
      title: name,
      action,
      label: action ? `${name} (${action})` : name,
      custom: true,
    };
    setCustomSkills((prev) => [...prev, skill]);
    return skill;
  };

  const addPositive = (studentId, skillLabel, { notifyParent = false, note = "", notePrivate = false, timestamp } = {}) => {
    markChecklist("positive");
    setStudents((prev) =>
      prev.map((s) => {
        if (s.id !== studentId) return s;
        const next = {
          ...s,
          points: s.points + 1,
          lifetimePoints: (s.lifetimePoints ?? 0) + 1,
          recentTag: skillLabel,
          status: "Connected",
        };
        if (persistLive) upsertStudent(next, ownerId).catch(catchPersist);
        return next;
      })
    );
    const when = timestamp ? new Date(timestamp) : new Date();
    const loggedAt = Number.isNaN(when.getTime()) ? new Date() : when;
    const log = {
      id: nextId("log"),
      studentId,
      type: "positive",
      tag: skillLabel,
      note,
      notePrivate: !!(note && notePrivate),
      notifyParent: !!notifyParent,
      includeInDigest: !!notifyParent,
      ownerId: authUser?.id || null,
      context: {},
      timestamp: loggedAt.toISOString(),
      logDate: localCalendarDate(loggedAt),
    };
    setLogs((prev) => [log, ...prev]);
    if (persistLive) insertLog(log, ownerId).catch(catchPersist);
  };

  const addSupport = (studentId, tagLabel, note = "", { notifyParent = false, notePrivate = false, timestamp, context } = {}) => {
    markChecklist("support");
    setStudents((prev) =>
      prev.map((s) => {
        if (s.id !== studentId) return s;
        const next = { ...s, supportCount: s.supportCount + 1, recentTag: tagLabel, status: "Needs Guidance" };
        if (persistLive) upsertStudent(next, ownerId).catch(catchPersist);
        return next;
      })
    );
    const when = timestamp ? new Date(timestamp) : new Date();
    const loggedAt = Number.isNaN(when.getTime()) ? new Date() : when;
    const log = {
      id: nextId("log"),
      studentId,
      type: "support",
      tag: tagLabel,
      note,
      notePrivate: !!(note && notePrivate),
      notifyParent: !!notifyParent,
      includeInDigest: !!notifyParent,
      ownerId: authUser?.id || null,
      context: context && typeof context === "object" ? context : {},
      timestamp: loggedAt.toISOString(),
      logDate: localCalendarDate(loggedAt),
    };
    setLogs((prev) => [log, ...prev]);
    if (persistLive) insertLog(log, ownerId).catch(catchPersist);
  };

  const addQuickLog = (studentId, note, tag, notifyParent, notePrivate = false) => {
    const log = {
      id: nextId("log"),
      studentId,
      type: "note",
      tag: tag || "Note",
      note,
      notePrivate: !!(note && notePrivate),
      notifyParent: !!notifyParent,
      includeInDigest: !!notifyParent,
      ownerId: authUser?.id || null,
      context: {},
      timestamp: new Date().toISOString(),
      logDate: localCalendarDate(),
    };
    setLogs((prev) => [log, ...prev]);
    if (persistLive) insertLog(log, ownerId).catch(catchPersist);
  };

  const canChangeLog = (log) => {
    if (!log) return false;
    if (log.ownerId && authUser?.id && log.ownerId !== authUser.id) return false;
    if (role === "case_manager") {
      const student = students.find((item) => item.id === log.studentId);
      if (student && isAssignedCaseload(student)) return false;
    }
    return true;
  };

  const updateLog = (logId, updates) => {
    const current = logs.find((item) => item.id === logId);
    if (!canChangeLog(current)) return;
    setLogs((prev) => prev.map((l) => (l.id === logId ? { ...l, ...updates } : l)));
    if (persistLive) patchLog(logId, updates).catch(catchPersist);
  };

  const deleteLog = (logId) => {
    const current = logs.find((item) => item.id === logId);
    if (!canChangeLog(current)) return;
    setLogs((prev) => prev.filter((item) => item.id !== logId));
    setStudents((prev) =>
      prev.map((student) => {
        if (student.id !== current.studentId) return student;
        if (current.type === "positive") {
          const next = {
            ...student,
            points: Math.max(0, (student.points || 0) - 1),
            lifetimePoints: Math.max(0, (student.lifetimePoints ?? student.points ?? 0) - 1),
          };
          if (persistLive) upsertStudent(next, ownerId).catch(catchPersist);
          return next;
        }
        if (current.type === "support") {
          const next = { ...student, supportCount: Math.max(0, (student.supportCount || 0) - 1) };
          if (persistLive) upsertStudent(next, ownerId).catch(catchPersist);
          return next;
        }
        return student;
      })
    );
    if (persistLive) deleteLogRow(logId).catch(catchPersist);
  };

  const toggleLogDigest = (logId) => {
    setLogs((prev) => {
      const next = prev.map((l) => {
        if (l.id !== logId) return l;
        const updated = { ...l, includeInDigest: !l.includeInDigest, notifyParent: !l.includeInDigest };
        if (persistLive) patchLog(logId, updated).catch(catchPersist);
        return updated;
      });
      return next;
    });
  };

  const applyPromptToSkill = (sk, level) => {
    const delta = DELTA[level] ?? 0;
    const progress = Math.min(100, Math.max(0, sk.progress + delta));
    const nextSk = { ...sk, progress, lastPrompt: LABEL[level] };
    nextSk.status = deriveStatus(nextSk);
    const trend = [...(sk.trend || [])];
    if (trend.length > 0) trend[trend.length - 1] = progress;
    nextSk.trend = trend;
    return nextSk;
  };

  const logPrompt = (studentId, skillId, level) => {
    setSkillsByStudent((prev) => {
      const next = { ...prev };
      next[studentId] = (prev[studentId] || []).map((sk) => {
        if (sk.id !== skillId || sk.archived) return sk;
        const updated = applyPromptToSkill(sk, level);
        if (persistLive) upsertSkill(updated, studentId, ownerFor(studentId, updated)).catch(catchPersist);
        return updated;
      });
      return next;
    });
  };

  const logTrial = (studentId, skillId, trialIdx, level) => {
    markChecklist("iep");
    setSkillsByStudent((prev) => {
      const next = { ...prev };
      next[studentId] = (prev[studentId] || []).map((sk) => {
        if (sk.id !== skillId || sk.archived) return sk;
        const { record: rolled, todayScore } = withTodayTrial(sk, trialIdx, level);
        let progress = sk.progress;
        const marked = [...rolled.trials].reverse().find(Boolean);
        const lastPrompt = marked ? LABEL[marked] : null;
        if (todayScore != null) progress = todayScore;
        const trend = [...(sk.trend || [])];
        if (trend.length > 0 && todayScore != null) trend[trend.length - 1] = progress;
        const nextSk = { ...rolled, progress, lastPrompt, trend };
        nextSk.status = deriveStatus(nextSk);
        if (persistLive) upsertSkill(nextSk, studentId, ownerFor(studentId, nextSk)).catch(catchPersist);
        return nextSk;
      });
      skillsRef.current = next;
      return next;
    });
  };

  const addStudent = ({
    firstName,
    lastName,
    grade,
    iep,
    plan504,
    initialSkills = [],
    periodIds,
    periodId,
    guardianName = "",
    guardianEmail = "",
    parentDigestEnabled = true,
  }) => {
    const fullName = `${firstName.trim()} ${lastName.trim()}`.trim();
    const id = nextId("std");
    pendingStudentIds.current.add(id);
    const resolvedPeriodIds =
      Array.isArray(periodIds) && periodIds.length > 0
        ? [...new Set(periodIds)]
        : periodId
          ? [periodId]
          : [classSection];
    const newStudent = {
      id,
      name: fullName,
      grade: (grade || "").trim(),
      periodIds: resolvedPeriodIds,
      points: 0,
      lifetimePoints: 0,
      supportCount: 0,
      recentTag: "Just joined",
      status: "Connected",
      iep: !!iep,
      plan504: !!plan504,
      ownerId: authUser?.id || null,
      assigned: false,
      guardianName: guardianName.trim(),
      guardianEmail: guardianEmail.trim(),
      parentDigestEnabled: !!parentDigestEnabled,
      createdAt: new Date().toISOString(),
    };
    const withStudent = [newStudent, ...studentsRef.current.filter((student) => student.id !== id)];
    studentsRef.current = withStudent;
    setStudents(withStudent);

    if (initialSkills.length > 0) {
      const today = new Date();
      const target = new Date(today);
      target.setDate(target.getDate() + 45);
      const skills = initialSkills.map((name) => {
        const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
        return {
          id: persistLive ? crypto.randomUUID() : `${id}-${slug}`,
          slug,
          name,
          progress: 0,
          baseline: 0,
          targetPercent: 100,
          targetDate: target.toISOString().slice(0, 10),
          status: "In Progress",
          lastPrompt: null,
          trials: [null, null, null, null, null],
          trend: [0, 0, 0, 0, 0, 0, 0],
        };
      });
      const withSkills = { ...skillsRef.current, [id]: skills };
      skillsRef.current = withSkills;
      setSkillsByStudent(withSkills);
      if (persistLive) {
        upsertStudent(newStudent, ownerId)
          .then(() => Promise.all(skills.map((sk) => upsertSkill(sk, id, ownerId))))
          .catch(catchPersist);
      }
    } else if (persistLive) {
      upsertStudent(newStudent, ownerId).catch(catchPersist);
    }

    return newStudent;
  };

  const deleteStudent = (id) => {
    setStudents((prev) => prev.filter((s) => s.id !== id));
    setSkillsByStudent((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setIepGoalsByStudent((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setLogs((prev) => prev.filter((l) => l.studentId !== id));
    if (persistLive) deleteStudentRow(id).catch(catchPersist);
  };

  const setSkillTarget = (studentId, skillId, { baseline, targetDate, targetPercent, targetCount }) => {
    setSkillsByStudent((prev) => {
      const next = { ...prev };
      next[studentId] = (prev[studentId] || []).map((sk) => {
        if (sk.id !== skillId || sk.archived) return sk;
        const updated = {
          ...sk,
          baseline: baseline != null && baseline !== "" ? Number(baseline) : sk.baseline,
          targetDate: targetDate || sk.targetDate,
          targetPercent:
            targetPercent != null && targetPercent !== "" ? Number(targetPercent) : sk.targetPercent,
          targetCount:
            targetCount === undefined
              ? sk.targetCount
              : targetCount === "" || targetCount == null
                ? null
                : Math.max(0, Math.round(Number(targetCount) || 0)),
        };
        if (persistLive) upsertSkill(updated, studentId, ownerFor(studentId, updated)).catch(catchPersist);
        return updated;
      });
      skillsRef.current = next;
      return next;
    });
  };

  const updateSkill = (studentId, skillId, patch) => {
    const student = studentsRef.current.find((item) => item.id === studentId);
    if (!canArchiveGoal(student)) return;
    setSkillsByStudent((prev) => {
      const next = {
        ...prev,
        [studentId]: (prev[studentId] || []).map((skill) => {
          if (skill.id !== skillId || skill.archived) return skill;
          const frequency = patch.measure === "frequency";
          const updated = {
            ...skill,
            name: String(patch.name ?? skill.name).trim(),
            measure: frequency ? "frequency" : "accuracy",
            baseline: frequency
              ? Math.max(0, Math.round(Number(patch.baseline) || 0))
              : Math.max(0, Math.min(100, Math.round(Number(patch.baseline) || 0))),
            targetPercent: frequency
              ? 0
              : Math.max(0, Math.min(100, Math.round(Number(patch.targetPercent) || 0))),
            targetCount:
              frequency && patch.targetCount !== "" && patch.targetCount != null
                ? Math.max(0, Math.round(Number(patch.targetCount) || 0))
                : null,
            targetDate: patch.targetDate || null,
            domain: patch.domain || "",
            reviewDate: patch.reviewDate || "",
            accommodations: Array.isArray(patch.accommodations) ? patch.accommodations : skill.accommodations,
          };
          if (persistLive) upsertSkill(updated, studentId, ownerFor(studentId, updated)).catch(catchPersist);
          return updated;
        }),
      };
      skillsRef.current = next;
      return next;
    });
  };

  const addSkill = (studentId, name, options = {}) => {
    setSkillsByStudent((prev) => {
      const next = { ...prev };
      const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      const today = new Date();
      const target = new Date(today);
      target.setDate(target.getDate() + 45);
      const frequency = options.measure === "frequency";
      const targetCount = frequency && options.targetCount !== "" && options.targetCount != null
        ? Math.max(0, Math.round(Number(options.targetCount) || 0))
        : null;
      const skill = {
        id: nextId("skill"),
        slug,
        name,
        progress: 0,
        baseline: frequency
          ? Math.max(0, Math.round(Number(options.baseline) || 0))
          : options.baseline == null || options.baseline === ""
            ? 0
            : Math.max(0, Math.min(100, Math.round(Number(options.baseline) || 0))),
        targetPercent: frequency
          ? 0
          : options.targetPercent == null || options.targetPercent === ""
            ? 100
            : Math.max(0, Math.min(100, Math.round(Number(options.targetPercent) || 0))),
        targetDate: options.targetDate || target.toISOString().slice(0, 10),
        domain: options.domain || "",
        reviewDate: options.reviewDate || "",
        accommodations: Array.isArray(options.accommodations) ? options.accommodations : [],
        status: "In Progress",
        lastPrompt: null,
        trials: [null, null, null, null, null],
        trend: [0, 0, 0, 0, 0, 0, 0],
        measure: frequency ? "frequency" : "accuracy",
        count: 0,
        targetCount: frequency ? targetCount : null,
        ownerId: ownerFor(studentId),
      };
      next[studentId] = [...(prev[studentId] || []), skill];
      skillsRef.current = next;
      if (persistLive) upsertSkill(skill, studentId, skill.ownerId).catch(catchPersist);
      return next;
    });
  };

  const canArchiveGoal = (student) => can("edit_goals") && !!student;

  const canDeleteGoal = (student) => {
    if (!canArchiveGoal(student)) return false;
    if (role === "case_manager" && isAssignedCaseload(student)) return false;
    return true;
  };

  const setSkillArchived = (studentId, skillId, archived) => {
    const student = studentsRef.current.find((item) => item.id === studentId);
    if (!canArchiveGoal(student)) return;
    setSkillsByStudent((prev) => {
      const next = {
        ...prev,
        [studentId]: (prev[studentId] || []).map((skill) => {
          if (skill.id !== skillId) return skill;
          const updated = { ...skill, archived: !!archived };
          if (persistLive) upsertSkill(updated, studentId, ownerFor(studentId, updated)).catch(catchPersist);
          return updated;
        }),
      };
      skillsRef.current = next;
      return next;
    });
  };

  const setIepArchived = (studentId, goalId, archived) => {
    const student = studentsRef.current.find((item) => item.id === studentId);
    if (!canArchiveGoal(student)) return;
    setIepGoalsByStudent((prev) => {
      const next = {
        ...prev,
        [studentId]: (prev[studentId] || []).map((goal) => {
          if (goal.id !== goalId) return goal;
          const updated = { ...goal, archived: !!archived };
          if (persistLive) upsertIepGoal(updated, studentId, ownerFor(studentId, updated)).catch(catchPersist);
          return updated;
        }),
      };
      iepGoalsRef.current = next;
      return next;
    });
  };

  const deleteSkill = (studentId, skillId) => {
    const student = studentsRef.current.find((item) => item.id === studentId);
    if (!canDeleteGoal(student)) return;
    const current = (skillsRef.current[studentId] || []).find((skill) => skill.id === skillId);
    setSkillsByStudent((prev) => {
      const next = {
        ...prev,
        [studentId]: (prev[studentId] || []).filter((skill) => skill.id !== skillId),
      };
      skillsRef.current = next;
      return next;
    });
    if (persistLive) deleteSkillRow(skillId, current?.ownerId || ownerId).catch(catchPersist);
  };

  const deleteIepGoal = (studentId, goalId) => {
    const student = studentsRef.current.find((item) => item.id === studentId);
    if (!canDeleteGoal(student)) return;
    const current = (iepGoalsRef.current[studentId] || []).find((goal) => goal.id === goalId);
    setIepGoalsByStudent((prev) => {
      const next = {
        ...prev,
        [studentId]: (prev[studentId] || []).filter((goal) => goal.id !== goalId),
      };
      iepGoalsRef.current = next;
      return next;
    });
    if (persistLive) deleteIepGoalRow(goalId, current?.ownerId || ownerId).catch(catchPersist);
  };

  const logSkillCount = (studentId, skillId, delta) => {
    markChecklist("iep");
    setSkillsByStudent((prev) => {
      const next = { ...prev };
      next[studentId] = (prev[studentId] || []).map((skill) => {
        if (skill.id !== skillId || skill.archived) return skill;
        const updated = { ...withTodayCount(skill, delta), status: "In Progress" };
        if (persistLive) upsertSkill(updated, studentId, ownerFor(studentId, updated)).catch(catchPersist);
        return updated;
      });
      skillsRef.current = next;
      return next;
    });
  };

  const setPullout = (studentId, periodId, include) => {
    setStudents((prev) => {
      const next = prev.map((student) => {
        if (student.id !== studentId) return student;
        const current = student.pulloutPeriodIds || [];
        const pulloutPeriodIds = include
          ? [...new Set([...current, periodId])]
          : current.filter((id) => id !== periodId);
        return { ...student, pulloutPeriodIds };
      });
      studentsRef.current = next;
      return next;
    });
    if (persistLive && authUser?.id) {
      setPulloutPlacement({ caseManagerId: authUser.id, studentId, periodId, include }).catch(catchPersist);
    }
  };

  const value = {
    students,
    logs,
    detailedMode,
    setDetailedMode,
    classSection,
    setClassSection,
    addPositive,
    addSupport,
    addQuickLog,
    updateLog,
    deleteLog,
    toggleLogDigest,
    skillsByStudent,
    logPrompt,
    logTrial,
    logSkillCount,
    setSkillTarget,
    updateSkill,
    setSkillMastery,
    setIepMastery,
    setIepCountPlan,
    updateIepGoal,
    addSkill,
    deleteSkill,
    deleteIepGoal,
    setSkillArchived,
    setIepArchived,
    canArchiveGoal,
    canDeleteGoal,
    addStudent,
    updateStudent,
    deleteStudent,
    setPullout,
    customSkills,
    addCustomSkill,
    iepGoalsByStudent,
    addIepGoal,
    logIepTrial,
    logIepCount,
    digestSettings,
    updateDigestSettings,
    digestSends,
    sendDigest,
    digestDrafts,
    saveDigestDraft,
    clearDigestDraft,
    pointSettings,
    updatePointSettings,
    resetPoints,
    checklist,
    markChecklist,
    updateChecklist,
    guide,
    setGuide,
    role,
    can,
    viewAsRole,
    setViewAsRole,
    privacySettings,
    updatePrivacySettings,
    persistLive,
  };

  if (authReady && persistLive && !hydrated) {
    return (
      <ClassroomContext.Provider value={value}>
        <div className="min-h-screen grain-bg flex items-center justify-center text-sm text-slate-500">
          Loading your classroom…
        </div>
      </ClassroomContext.Provider>
    );
  }

  return <ClassroomContext.Provider value={value}>{children}</ClassroomContext.Provider>;
};

export const useClassroom = () => {
  const ctx = useContext(ClassroomContext);
  if (!ctx) throw new Error("useClassroom must be used within ClassroomProvider");
  return ctx;
};
