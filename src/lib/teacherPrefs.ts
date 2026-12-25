import {
  DAYS_OF_WEEK,
  type DayLabelMode,
  type LessonCompletionRecord,
  type LessonRating,
  getEffectiveCurrentWeekday,
  normalizeDayKey,
} from '../shared/types';

const KEYS = {
  dayLabelMode: 'aynurmath_day_label_mode',
  refDay: 'aynurmath_ref_day_key',
  refDaySetAt: 'aynurmath_ref_day_set_at',
  autoResetEnabled: 'aynurmath_auto_reset_enabled',
  autoResetDay: 'aynurmath_auto_reset_day',
  autoResetTime: 'aynurmath_auto_reset_time',
  lastAutoResetKey: 'aynurmath_last_auto_reset_key',
  lessonCompletions: 'aynurmath_lesson_completions',
  studentGrades: 'aynurmath_student_grades',
};

function safeGet(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(key: string, val: string): void {
  try {
    window.localStorage.setItem(key, val);
  } catch {
    // ignore storage errors
  }
}

export function getStoredDayLabelMode(): DayLabelMode | null {
  const v = safeGet(KEYS.dayLabelMode);
  return v === 'numbers' || v === 'names' ? v : null;
}

export function setStoredDayLabelMode(mode: DayLabelMode): void {
  safeSet(KEYS.dayLabelMode, mode);
}

export function resolveDayLabelMode(serverMode?: DayLabelMode | null): DayLabelMode {
  const local = getStoredDayLabelMode();
  if (local) return local;
  return serverMode === 'numbers' ? 'numbers' : 'names';
}

export interface ReferenceDayState {
  dayKey: string;
  setAt: string;
}

export function getStoredReferenceDay(): ReferenceDayState | null {
  const dayKey = safeGet(KEYS.refDay);
  const setAt = safeGet(KEYS.refDaySetAt);
  if (!dayKey || !setAt) return null;
  return { dayKey: normalizeDayKey(dayKey), setAt };
}

export function setStoredReferenceDay(dayKey: string, setAt: string = new Date().toISOString()): void {
  safeSet(KEYS.refDay, normalizeDayKey(dayKey));
  safeSet(KEYS.refDaySetAt, setAt);
}

export interface AutoResetConfig {
  enabled: boolean;
  dayOfWeek: string;
  timeHHMM: string;
}

export function getStoredAutoReset(): AutoResetConfig {
  return {
    enabled: safeGet(KEYS.autoResetEnabled) === 'true',
    dayOfWeek: normalizeDayKey(safeGet(KEYS.autoResetDay) || DAYS_OF_WEEK[6]),
    timeHHMM: safeGet(KEYS.autoResetTime) || '23:59',
  };
}

export function setStoredAutoReset(cfg: AutoResetConfig): void {
  safeSet(KEYS.autoResetEnabled, cfg.enabled ? 'true' : 'false');
  safeSet(KEYS.autoResetDay, normalizeDayKey(cfg.dayOfWeek));
  safeSet(KEYS.autoResetTime, cfg.timeHHMM || '23:59');
}

export function getStoredLessonCompletions(): Record<string, LessonCompletionRecord> {
  const raw = safeGet(KEYS.lessonCompletions);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveStoredLessonCompletions(map: Record<string, LessonCompletionRecord>): void {
  safeSet(KEYS.lessonCompletions, JSON.stringify(map));
}

export function toggleLessonCompletionLocal(
  scheduleId: string,
  completed: boolean
): Record<string, LessonCompletionRecord> {
  const map = getStoredLessonCompletions();
  if (completed) {
    const prev = map[scheduleId];
    map[scheduleId] = {
      scheduleId,
      completedAt: new Date().toISOString(),
      studentRatings: prev?.studentRatings || {},
      notes: prev?.notes || {},
    };
  } else {
    delete map[scheduleId];
  }
  saveStoredLessonCompletions(map);
  return map;
}

export function setLessonStudentRatingLocal(
  scheduleId: string,
  studentId: string,
  rating: LessonRating | null
): Record<string, LessonCompletionRecord> {
  const map = getStoredLessonCompletions();
  const entry: LessonCompletionRecord = map[scheduleId] || {
    scheduleId,
    completedAt: new Date().toISOString(),
    studentRatings: {},
    notes: {},
  };
  const nextRatings = { ...entry.studentRatings };
  if (rating) {
    nextRatings[studentId] = rating;
  } else {
    delete nextRatings[studentId];
  }
  map[scheduleId] = {
    ...entry,
    studentRatings: nextRatings,
  };
  saveStoredLessonCompletions(map);
  return map;
}

export function clearAllLessonCompletionsLocal(): Record<string, LessonCompletionRecord> {
  const empty: Record<string, LessonCompletionRecord> = {};
  saveStoredLessonCompletions(empty);
  return empty;
}

export function getStoredStudentGrades(): Record<string, string> {
  const raw = safeGet(KEYS.studentGrades);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function setStoredStudentGrade(studentId: string, classGrade: string): void {
  const map = getStoredStudentGrades();
  if (classGrade.trim()) {
    map[studentId] = classGrade.trim();
  } else {
    delete map[studentId];
  }
  safeSet(KEYS.studentGrades, JSON.stringify(map));
}

/**
 * Checks if the scheduled weekly auto-reset should run right now,
 * based on the teacher's reference anchor weekday + time.
 */
export function shouldTriggerWeeklyAutoReset(
  cfg: AutoResetConfig,
  refDay: ReferenceDayState | null,
  now: Date = new Date()
): boolean {
  if (!cfg.enabled) return false;
  const eff = getEffectiveCurrentWeekday(refDay?.dayKey, refDay?.setAt, now);
  if (eff.dayKey !== normalizeDayKey(cfg.dayOfWeek)) return false;

  const target = (cfg.timeHHMM || '23:59').slice(0, 5);
  if (eff.timeHHMM < target) return false;

  const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}_${cfg.dayOfWeek}_${target}`;
  const lastKey = safeGet(KEYS.lastAutoResetKey);
  if (lastKey === todayKey) return false;

  safeSet(KEYS.lastAutoResetKey, todayKey);
  return true;
}

const GROUP_PARENTS_KEY = 'aynurmath_group_parents';

export function getStoredGroupParents(): Record<string, string[]> {
  const raw = safeGet(GROUP_PARENTS_KEY);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function setStoredGroupParents(groupId: string, parentIds: string[]): void {
  const map = getStoredGroupParents();
  map[groupId] = Array.from(new Set(parentIds));
  safeSet(GROUP_PARENTS_KEY, JSON.stringify(map));
}

