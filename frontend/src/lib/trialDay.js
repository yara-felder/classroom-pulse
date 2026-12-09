export const EMPTY_TRIALS = [null, null, null, null, null];

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export const schoolDayStamp = (value) => {
  const day = String(value || "").slice(0, 10);
  return DAY.test(day) ? day : "";
};

const normalizeSlots = (raw) => {
  const slots = Array.isArray(raw) ? raw.slice(0, 5) : [];
  while (slots.length < 5) slots.push(null);
  return slots.map((slot) => (slot == null || slot === "" ? null : slot));
};

// trials jsonb is either the older 5-item array or { date, slots }.
export const parseStoredTrials = (raw) => {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    return { date: schoolDayStamp(raw.date), slots: normalizeSlots(raw.slots) };
  }
  return { date: "", slots: normalizeSlots(raw) };
};

export const storedTrials = (slots, date) => ({
  date: schoolDayStamp(date),
  slots: normalizeSlots(slots),
});

export const latestHistoryDay = (history) =>
  (history || []).reduce((latest, point) => {
    const day = schoolDayStamp(point?.date);
    return day && day > latest ? day : latest;
  }, "");

// A saved school day wins. Older rows belong to the newest scored day.
export const trialsBelongTo = (record) => {
  const stamped = schoolDayStamp(record?.trialsDate);
  if (stamped) return stamped;
  const stored = parseStoredTrials(record?.trials);
  if (stored.date) return stored.date;
  return latestHistoryDay(record?.history);
};

export const trialsForSchoolToday = (record, today) => {
  const day = schoolDayStamp(today);
  if (!day || trialsBelongTo(record) !== day) return [...EMPTY_TRIALS];
  return parseStoredTrials(record?.trials).slots;
};

// Each school day starts with five empty slots. History points stay on the record.
export const rollTrials = (record, today) => {
  const day = schoolDayStamp(today);
  const stored = parseStoredTrials(record?.trials);
  const fresh = Boolean(day) && trialsBelongTo(record) === day;
  const slots = fresh ? stored.slots : [...EMPTY_TRIALS];
  const hadMarks = stored.slots.some(Boolean);
  const nextDate = fresh
    ? schoolDayStamp(record?.trialsDate) || stored.date || (hadMarks ? day : "")
    : hadMarks
      ? day
      : schoolDayStamp(record?.trialsDate);
  const sameSlots = slots.every((slot, index) => slot === stored.slots[index]);
  const sameDate = schoolDayStamp(record?.trialsDate) === nextDate;
  if (sameSlots && sameDate) return record;
  return { ...record, trials: slots, trialsDate: nextDate };
};
