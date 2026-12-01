export const EMPTY_TRIALS = [null, null, null, null, null];

export const latestHistoryDay = (history) =>
  (history || []).reduce((latest, point) => {
    const day = String(point?.date || "").slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(day) && day > latest ? day : latest;
  }, "");

// The five slots are "today" only when the newest saved score is this school day.
// Older slots stay in history for the chart and are not shown as today's trials.
export const trialsForSchoolToday = (trials, history, today) => {
  const latest = latestHistoryDay(history);
  if (!today || latest !== today) return [...EMPTY_TRIALS];
  const slots = Array.isArray(trials) ? trials.slice(0, 5) : [];
  while (slots.length < 5) slots.push(null);
  return slots;
};

export const rollTrials = (record, today) => {
  const trials = trialsForSchoolToday(record?.trials, record?.history, today);
  const current = Array.isArray(record?.trials) ? record.trials : [];
  const unchanged = trials.length === current.length && trials.every((slot, index) => slot === current[index]);
  return unchanged ? record : { ...record, trials };
};
