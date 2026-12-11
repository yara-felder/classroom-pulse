import { format } from "date-fns";
import { computeMasteryStreak, DEFAULT_MASTERY } from "@/components/goals/mastery";
import { isFrequencyGoal } from "@/lib/trialDay";

const TRIAL_LABEL = { independent: "Independent", prompted: "Prompted", refused: "N/A" };

const longDate = (iso) => (iso ? format(new Date(iso), "MMM d, yyyy") : "—");
const dayWord = (n) => `${n} ${Number(n) === 1 ? "day" : "days"}`;

// N/A means the student did not take the trial. It is not an incorrect response.
const trialSlots = (trials) => (Array.isArray(trials) ? trials : Array.isArray(trials?.slots) ? trials.slots : []);

export const scoreTrials = (trials) => {
  const attempted = trialSlots(trials).filter((t) => t === "independent" || t === "prompted");
  const ind = attempted.filter((t) => t === "independent").length;
  return {
    attempted: attempted.length,
    ind,
    score: attempted.length ? Math.round((ind / attempted.length) * 100) : null,
  };
};

export const todayStats = (trials) => scoreTrials(trials);

export const monthlyAverage = (history) => {
  const pts = (history || []).map((h) => h.percent).filter((v) => Number.isFinite(v));
  return pts.length ? Math.round(pts.reduce((a, b) => a + b, 0) / pts.length) : 0;
};

export const lastTrialLabel = (trials) => {
  const last = [...trialSlots(trials)].reverse().find(Boolean);
  return last ? TRIAL_LABEL[last] : null;
};

export const trialsLine = (trials) =>
  `Today's Trials: ${(trialSlots(trials).length ? trialSlots(trials) : [null, null, null, null, null])
    .map((t, i) => `T${i + 1} ${t ? TRIAL_LABEL[t] : "—"}`)
    .join(" · ")}`;

export const pdfFilename = (studentName, label) =>
  `${(studentName || "student").replace(/\s+/g, "_")}-${label.slice(0, 40).replace(/[^a-zA-Z0-9]+/g, "_")}.pdf`;

export const masteryProgress = (item) => {
  const m = item.mastery || DEFAULT_MASTERY;
  const { streak } = computeMasteryStreak(item.history, m);
  return { m, shown: Math.min(streak, m.days) };
};

const countPoints = (history) => (history || []).filter((point) => Number.isFinite(point?.count));

export const countAverage = (history) => {
  const points = countPoints(history);
  if (!points.length) return 0;
  return Math.round(points.reduce((sum, point) => sum + point.count, 0) / points.length);
};

export const deriveIepStatus = (goal) => {
  if (isFrequencyGoal(goal)) {
    const counted = Number(goal.count) > 0 || countPoints(goal.history).some((point) => point.count > 0);
    return counted ? "In Progress" : "Not Started";
  }
  const marked = (goal.trials || []).some(Boolean);
  if (computeMasteryStreak(goal.history, goal.mastery || DEFAULT_MASTERY).met) return "Mastered";
  if (!marked && (goal.history || []).length === 0) return "Not Started";
  return "In Progress";
};

const scoreLine = (trials) => {
  const t = todayStats(trials);
  return t.score == null
    ? "No trials logged today"
    : `Today: ${t.score}% independent (${t.ind} of ${t.attempted})`;
};

const masteryLine = (item) => {
  const { m, shown } = masteryProgress(item);
  return `Mastery: ${m.percent}% independent over ${dayWord(m.days)} (${shown} of ${m.days} met)`;
};

const markedToday = (trials) => lastTrialLabel(trials);

const skillContextLines = (skill) => [
  skill.domain ? `Domain: ${skill.domain}` : null,
  skill.reviewDate ? `Review: ${longDate(skill.reviewDate)}` : null,
  (skill.accommodations || []).length ? `Accommodations: ${skill.accommodations.join(", ")}` : null,
];

const statesCount = (text) => /\btimes?\b/i.test(text) || /\ba day\b/i.test(text) || /\bper day\b/i.test(text);

export const countAimLine = (item) => {
  const written = (item?.description || item?.name || "").trim();
  if (statesCount(written)) return "";
  const target = item?.targetCount == null || item?.targetCount === ""
    ? null
    : Math.max(0, Math.round(Number(item.targetCount) || 0));
  return target ? `At least ${target} times a day.` : "Count each time this happens today.";
};

const frequencySkillLines = (skill) => {
  const today = Math.max(0, Math.round(Number(skill.count) || 0));
  const aim = countAimLine(skill);
  return [
    skill.name ? `Objective: ${skill.name}` : null,
    aim || null,
    ...skillContextLines(skill),
    `Today: ${today} ${today === 1 ? "time" : "times"}`,
    `Baseline: ${Math.max(0, Math.round(Number(skill.baseline) || 0))} a day`,
    `Daily average: ${countAverage(skill.history)}`,
    skill.targetCount ? `Target: ${skill.targetCount} a day` : null,
    `Status: ${skill.status || "In Progress"}`,
  ].filter(Boolean);
};

export const skillSummaryLines = (skill) => {
  if (isFrequencyGoal(skill)) return frequencySkillLines(skill);
  return [
    ...skillContextLines(skill),
    scoreLine(skill.trials),
    `Recent average: ${monthlyAverage(skill.history)}%   ·   Baseline: ${skill.baseline ?? 0}%`,
    `Target: ${skill.targetPercent ?? 100}% by ${longDate(skill.targetDate)}`,
    masteryLine(skill),
    `Status: ${skill.status}`,
    markedToday(skill.trials) ? `Last mark today: ${markedToday(skill.trials)}` : null,
    (skill.trials || []).some(Boolean) ? trialsLine(skill.trials) : null,
  ].filter(Boolean);
};

const frequencySummaryLines = (goal) => {
  const today = Math.max(0, Math.round(Number(goal.count) || 0));
  const aim = countAimLine(goal);
  return [
    goal.description ? `Objective: ${goal.description}` : null,
    aim || null,
    `Plan: ${goal.planType || "IEP"}   ·   Domain: ${goal.domain || "—"}`,
    goal.reviewDate ? `Review: ${longDate(goal.reviewDate)}` : null,
    (goal.accommodations || []).length ? `Accommodations: ${goal.accommodations.join(", ")}` : null,
    `Today: ${today} ${today === 1 ? "time" : "times"}`,
    `Baseline: ${Math.max(0, Math.round(Number(goal.baseline) || 0))} a day`,
    `Daily average: ${countAverage(goal.history)}`,
    goal.targetCount
      ? `Target: ${goal.targetCount} a day${goal.targetDate ? ` by ${longDate(goal.targetDate)}` : ""}`
      : goal.targetDate
        ? `Target date: ${longDate(goal.targetDate)}`
        : null,
    `Status: ${deriveIepStatus(goal)}`,
  ].filter(Boolean);
};

export const iepSummaryLines = (goal) => {
  if (isFrequencyGoal(goal)) return frequencySummaryLines(goal);
  return [
    `Plan: ${goal.planType || "IEP"}   ·   Domain: ${goal.domain || "—"}`,
    goal.reviewDate ? `Review: ${longDate(goal.reviewDate)}` : null,
    (goal.accommodations || []).length ? `Accommodations: ${goal.accommodations.join(", ")}` : null,
    scoreLine(goal.trials),
    `Recent average: ${monthlyAverage(goal.history)}%   ·   Baseline: ${goal.baseline ?? 0}%`,
    `Target: ${goal.targetPercent ?? 100}% by ${longDate(goal.targetDate)}`,
    masteryLine(goal),
    `Status: ${deriveIepStatus(goal)}`,
    markedToday(goal.trials) ? `Last mark today: ${markedToday(goal.trials)}` : null,
    (goal.trials || []).some(Boolean) ? trialsLine(goal.trials) : null,
  ].filter(Boolean);
};

export const overviewRow = (item, type, status) => {
  if (isFrequencyGoal(item)) {
    const today = Math.max(0, Math.round(Number(item.count) || 0));
    return {
      goal: type === "skill" ? item.name : item.description,
      type: item.planType || "IEP",
      status,
      today: String(today),
      avg: String(countAverage(item.history)),
      mastery: item.targetCount ? `${item.targetCount} a day` : "—",
    };
  }
  const t = todayStats(item.trials);
  const { m, shown } = masteryProgress(item);
  return {
    goal: type === "skill" ? item.name : item.description,
    type: type === "skill" ? "Skill" : item.planType || "IEP",
    status,
    today: t.score == null ? "—" : `${t.score}%`,
    avg: `${monthlyAverage(item.history)}%`,
    mastery: `${shown} of ${m.days}`,
  };
};
