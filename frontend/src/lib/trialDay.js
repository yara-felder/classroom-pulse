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

const wholeCount = (value) => {
  const count = Math.round(Number(value));
  return Number.isFinite(count) ? Math.max(0, count) : 0;
};

const textList = (value) =>
  Array.isArray(value) ? value.map((item) => String(item || "").trim()).filter(Boolean) : [];

// trials jsonb is either the older 5-item array or { date, slots, measure, count }.
export const parseStoredTrials = (raw) => {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const measure = raw.measure === "frequency" ? "frequency" : "accuracy";
    return {
      date: schoolDayStamp(raw.date),
      slots: normalizeSlots(raw.slots),
      measure,
      count: measure === "frequency" ? wholeCount(raw.count) : 0,
      targetCount: raw.targetCount == null || raw.targetCount === "" ? null : wholeCount(raw.targetCount),
      archived: raw.archived === true,
      domain: typeof raw.domain === "string" ? raw.domain.trim() : "",
      reviewDate: schoolDayStamp(raw.reviewDate),
      accommodations: textList(raw.accommodations),
    };
  }
  return {
    date: "",
    slots: normalizeSlots(raw),
    measure: "accuracy",
    count: 0,
    targetCount: null,
    archived: false,
    domain: "",
    reviewDate: "",
    accommodations: [],
  };
};

export const storedTrials = (slots, date, extra = {}) => {
  const payload = {
    date: schoolDayStamp(date),
    slots: normalizeSlots(slots),
  };
  if (extra.measure === "frequency") {
    payload.measure = "frequency";
    payload.count = wholeCount(extra.count);
    if (extra.targetCount != null && extra.targetCount !== "") payload.targetCount = wholeCount(extra.targetCount);
  }
  if (extra.archived) payload.archived = true;
  if (extra.domain) payload.domain = String(extra.domain).trim();
  if (schoolDayStamp(extra.reviewDate)) payload.reviewDate = schoolDayStamp(extra.reviewDate);
  const accommodations = textList(extra.accommodations);
  if (accommodations.length) payload.accommodations = accommodations;
  return payload;
};

export const isFrequencyGoal = (goal) => goal?.measure === "frequency";

export const isArchivedGoal = (goal) => goal?.archived === true;

export const activeGoals = (goals) => (goals || []).filter((goal) => !isArchivedGoal(goal));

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

// Each school day starts with five empty slots, or a zero count. History points stay on the record.
export const rollTrials = (record, today) => {
  const day = schoolDayStamp(today);
  if (isFrequencyGoal(record)) {
    const stored = parseStoredTrials(record?.trials);
    const fresh = Boolean(day) && trialsBelongTo(record) === day;
    const previous = wholeCount(record?.count ?? stored.count);
    const count = fresh ? previous : 0;
    const nextDate = fresh
      ? schoolDayStamp(record?.trialsDate) || stored.date || day
      : previous > 0
        ? day
        : schoolDayStamp(record?.trialsDate);
    if (count === previous && schoolDayStamp(record?.trialsDate) === nextDate) return record;
    return { ...record, count, trialsDate: nextDate };
  }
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
