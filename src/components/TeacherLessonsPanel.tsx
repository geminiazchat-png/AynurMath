import { useMemo, useState } from 'react';
import {
  BookOpen,
  Calendar,
  CheckCircle2,
  ChevronDown,
  Clock,
  RotateCcw,
  Send,
  X,
} from 'lucide-react';
import {
  DAYS_OF_WEEK,
  LESSON_RATING_LABELS,
  type BootstrapPayload,
  type DayLabelMode,
  type LessonCompletionRecord,
  type LessonRating,
  formatDayLabel,
  getEffectiveCurrentWeekday,
  normalizeDayKey,
} from '../shared/types';
import {
  teacherRateLessonStudent,
  teacherResetLessons,
  teacherSendWeeklyEvaluations,
  teacherToggleLessonDone,
  teacherUpdateSettings,
} from '../lib/supabaseService';

interface TeacherLessonsPanelProps {
  data: BootstrapPayload;
  onSync: (b: BootstrapPayload) => void;
  onOpenTodayPrompt: () => void;
}

const RATING_OPTIONS: LessonRating[] = ['pis', 'orta', 'yaxsi', 'ela'];

const RATING_STYLE: Record<LessonRating, { active: string; idle: string }> = {
  pis: {
    active: 'bg-[#DC2626] border-[#DC2626] text-white',
    idle: 'bg-white border-[#FECACA] text-[#B91C1C] hover:bg-[#FEF2F2]',
  },
  orta: {
    active: 'bg-[#D97706] border-[#D97706] text-white',
    idle: 'bg-white border-[#FDE68A] text-[#92400E] hover:bg-[#FFFBEB]',
  },
  yaxsi: {
    active: 'bg-[#0284C7] border-[#0284C7] text-white',
    idle: 'bg-white border-[#BAE6FD] text-[#0369A1] hover:bg-[#F0F9FF]',
  },
  ela: {
    active: 'bg-[#059669] border-[#059669] text-white',
    idle: 'bg-white border-[#A7F3D0] text-[#065F46] hover:bg-[#ECFDF5]',
  },
};

export function TeacherLessonsPanel({
  data,
  onSync,
  onOpenTodayPrompt,
}: TeacherLessonsPanelProps) {
  const dayMode: DayLabelMode = data.settings.dayLabelMode || 'names';
  const effectiveToday = getEffectiveCurrentWeekday(
    data.settings.referenceDayKey,
    data.settings.referenceDaySetAt
  );

  const [selectedDay, setSelectedDay] = useState<string>(effectiveToday.dayKey);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Split reset menu + auto-reset settings modal
  const [resetMenuOpen, setResetMenuOpen] = useState(false);
  const [autoResetModalOpen, setAutoResetModalOpen] = useState(false);
  const [autoEnabled, setAutoEnabled] = useState<boolean>(Boolean(data.settings.autoResetEnabled));
  const [autoDay, setAutoDay] = useState<string>(
    normalizeDayKey(data.settings.autoResetDay || DAYS_OF_WEEK[6])
  );
  const [autoTime, setAutoTime] = useState<string>(data.settings.autoResetTime || '23:59');

  // Weekly evaluation send modal
  const [sendModalOpen, setSendModalOpen] = useState(false);
  const [sendAudience, setSendAudience] = useState<'parent_only' | 'parent_and_student'>(
    'parent_and_student'
  );
  const [sendingEval, setSendingEval] = useState(false);

  const students = data.users.filter((u) => u.role === 'student');

  const completionMap = useMemo(() => {
    const map: Record<string, LessonCompletionRecord> = {};
    for (const c of data.lessonCompletions || []) {
      map[c.scheduleId] = c;
    }
    return map;
  }, [data.lessonCompletions]);

  const schedulesByDay = useMemo(() => {
    const map: Record<string, typeof data.schedules> = {};
    for (const d of DAYS_OF_WEEK) map[d] = [];
    for (const s of data.schedules) {
      const key = normalizeDayKey(s.dayOfWeek);
      if (!map[key]) map[key] = [];
      map[key].push(s);
    }
    for (const d of Object.keys(map)) {
      map[d].sort((a, b) => a.startTime.localeCompare(b.startTime));
    }
    return map;
  }, [data.schedules]);

  const visibleSchedules = useMemo(() => {
    if (selectedDay === 'all') {
      return [...data.schedules].sort((a, b) => {
        const ai = DAYS_OF_WEEK.indexOf(normalizeDayKey(a.dayOfWeek));
        const bi = DAYS_OF_WEEK.indexOf(normalizeDayKey(b.dayOfWeek));
        if (ai !== bi) return ai - bi;
        return a.startTime.localeCompare(b.startTime);
      });
    }
    return schedulesByDay[selectedDay] || [];
  }, [selectedDay, data.schedules, schedulesByDay]);

  const completedCount = useMemo(() => {
    return Object.values(completionMap).filter((c) => Boolean(c.completedAt)).length;
  }, [completionMap]);

  const ratedStudentsCount = useMemo(() => {
    const set = new Set<string>();
    for (const c of Object.values(completionMap)) {
      for (const sid of Object.keys(c.studentRatings || {})) set.add(sid);
    }
    return set.size;
  }, [completionMap]);

  async function handleToggleDone(scheduleId: string, currentlyDone: boolean) {
    setFeedback(null);
    setBusyId(scheduleId);
    try {
      const res = await teacherToggleLessonDone(scheduleId, !currentlyDone, data);
      onSync(res.bootstrap);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Xəta baş verdi.' });
    } finally {
      setBusyId(null);
    }
  }

  async function handleRate(scheduleId: string, studentId: string, rating: LessonRating) {
    setFeedback(null);
    const current = completionMap[scheduleId]?.studentRatings?.[studentId];
    const nextRating: LessonRating | null = current === rating ? null : rating;
    try {
      const res = await teacherRateLessonStudent(scheduleId, studentId, nextRating, data);
      onSync(res.bootstrap);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Xəta baş verdi.' });
    }
  }

  async function handleResetAll() {
    setResetMenuOpen(false);
    setFeedback(null);
    try {
      const res = await teacherResetLessons(true, data);
      onSync(res.bootstrap);
      setFeedback({ type: 'ok', text: 'Bütün tamamlanmış dərslər və qiymətləndirmələr sıfırlandı.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Sıfırlama alınmadı.' });
    }
  }

  async function handleSaveAutoReset(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    try {
      const res = await teacherUpdateSettings(
        {
          autoResetEnabled: autoEnabled,
          autoResetDay: autoDay,
          autoResetTime: autoTime || '23:59',
        },
        data
      );
      onSync(res.bootstrap);
      setAutoResetModalOpen(false);
      setFeedback({
        type: 'ok',
        text: autoEnabled
          ? `Avtomatik sıfırlama ayarlandı: hər həftə ${formatDayLabel(autoDay, dayMode)}, saat ${autoTime}.`
          : 'Avtomatik həftəlik sıfırlama deaktiv edildi.',
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Xəta baş verdi.' });
    }
  }

  async function handleSendWeeklyEvaluations() {
    setFeedback(null);
    setSendingEval(true);
    try {
      const res = await teacherSendWeeklyEvaluations(sendAudience);
      onSync(res.bootstrap);
      setSendModalOpen(false);
      setFeedback({
        type: 'ok',
        text:
          res.sentCount > 0
            ? `Həftəsonu qiymətləri ${res.sentCount} hesaba bildiriş kimi göndərildi.`
            : 'Göndəriləcək qiymətləndirmə və ya bağlı valideyn tapılmadı.',
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Göndərilmədi.' });
    } finally {
      setSendingEval(false);
    }
  }

  return (
    <div className="space-y-6 animate-fade-in-up">
      {/* Header & Controls */}
      <div className="bg-white border border-[#DCE7F5] rounded-2xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-lg font-bold text-[#0F1F3D] flex items-center gap-2">
            <BookOpen className="w-5 h-5 text-[#1D63ED]" />
            Dərslərim və Həftəlik Qiymətləndirmə
          </h2>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#556C8F]">
            <span>
              Bu gün:{' '}
              <strong className="text-[#1D63ED]">
                {formatDayLabel(effectiveToday.dayKey, dayMode)}
              </strong>
            </span>
            <button
              type="button"
              onClick={onOpenTodayPrompt}
              className="text-[#1D63ED] hover:underline font-medium cursor-pointer"
            >
              Günü dəyiş
            </button>
            <span aria-hidden="true" className="text-[#CBD9EE]">·</span>
            <span className="font-mono tabular-nums">
              Tamamlanan: <strong>{completedCount}</strong>/{data.schedules.length}
            </span>
            {data.settings.autoResetEnabled && data.settings.autoResetDay && (
              <>
                <span aria-hidden="true" className="text-[#CBD9EE]">·</span>
                <span className="inline-flex items-center gap-1 text-[#065F46]">
                  <Clock className="w-3.5 h-3.5" />
                  Avto-sıfırlama: {formatDayLabel(data.settings.autoResetDay, dayMode)}{' '}
                  <span className="font-mono tabular-nums">{data.settings.autoResetTime || '23:59'}</span>
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setSendModalOpen(true)}
            className="px-4 py-2.5 rounded-xl bg-[#1D63ED] hover:bg-[#1650C4] text-white text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            Qiymətləri göndər ({ratedStudentsCount})
          </button>

          {/* Split Reset button with dropdown arrow for auto-reset day/time */}
          <div className="relative inline-flex rounded-xl border border-[#CBD9EE] bg-[#F8FBFF]">
            <button
              type="button"
              onClick={handleResetAll}
              className="px-4 py-2.5 rounded-l-xl hover:bg-[#EFF5FF] text-[#B91C1C] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              title="Bütün tamamlanmış dərsləri sıfırla"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Sıfırla
            </button>
            <button
              type="button"
              onClick={() => setResetMenuOpen((prev) => !prev)}
              className="px-2.5 py-2.5 rounded-r-xl border-l border-[#CBD9EE] hover:bg-[#EFF5FF] text-[#385073] cursor-pointer"
              aria-label="Avtomatik sıfırlama günü ayarla"
              title="Gün ayarla"
            >
              <ChevronDown className="w-4 h-4" />
            </button>

            {resetMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-20"
                  onClick={() => setResetMenuOpen(false)}
                />
                <div className="absolute right-0 top-full mt-1.5 w-48 bg-white border border-[#DCE7F5] rounded-xl shadow-lg z-30 py-1.5 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setResetMenuOpen(false);
                      setAutoEnabled(Boolean(data.settings.autoResetEnabled));
                      setAutoDay(normalizeDayKey(data.settings.autoResetDay || DAYS_OF_WEEK[6]));
                      setAutoTime(data.settings.autoResetTime || '23:59');
                      setAutoResetModalOpen(true);
                    }}
                    className="w-full px-3.5 py-2 text-left hover:bg-[#F4F8FD] text-[#0F1F3D] font-medium flex items-center gap-2 cursor-pointer"
                  >
                    <Calendar className="w-3.5 h-3.5 text-[#1D63ED]" />
                    Gün ayarla
                  </button>
                  <button
                    type="button"
                    onClick={handleResetAll}
                    className="w-full px-3.5 py-2 text-left hover:bg-[#FEF2F2] text-[#B91C1C] font-medium flex items-center gap-2 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    İndi hamısını sıfırla
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-xl text-sm font-medium border flex items-center gap-2 ${
            feedback.type === 'ok'
              ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]'
              : 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
          }`}
        >
          {feedback.type === 'ok' && <CheckCircle2 className="w-4 h-4 shrink-0" />}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* 7-day selector tabs */}
      <div className="bg-white border border-[#DCE7F5] rounded-2xl p-3 flex flex-wrap gap-2">
        {DAYS_OF_WEEK.map((d) => {
          const active = selectedDay === d;
          const isToday = effectiveToday.dayKey === d;
          const count = (schedulesByDay[d] || []).length;
          return (
            <button
              key={d}
              type="button"
              onClick={() => setSelectedDay(d)}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors border cursor-pointer ${
                active
                  ? 'bg-[#1D63ED] border-[#1D63ED] text-white'
                  : isToday
                  ? 'bg-[#EFF5FF] border-[#BFDBFE] text-[#1D63ED]'
                  : 'bg-[#F8FBFF] border-[#DCE7F5] text-[#4A6182] hover:border-[#93B8F8]'
              }`}
            >
              <span>{formatDayLabel(d, dayMode)}</span>
              <span
                className={`font-mono text-[11px] px-1.5 py-0.2 rounded-md tabular-nums ${
                  active ? 'bg-white/20 text-white' : 'bg-white text-[#556C8F] border border-[#DCE7F5]'
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setSelectedDay('all')}
          className={`px-3.5 py-2 rounded-xl text-xs font-semibold border cursor-pointer ${
            selectedDay === 'all'
              ? 'bg-[#1D63ED] border-[#1D63ED] text-white'
              : 'bg-[#F8FBFF] border-[#DCE7F5] text-[#4A6182] hover:border-[#93B8F8]'
          }`}
        >
          Hamısı ({data.schedules.length})
        </button>
      </div>

      {/* Lessons list for selected day */}
      {visibleSchedules.length === 0 ? (
        <div className="bg-white border border-[#DCE7F5] rounded-2xl p-10 text-center text-sm text-[#647B9E]">
          {selectedDay === 'all'
            ? 'Hələ heç bir hazırlıq cədvəli əlavə edilməyib.'
            : `${formatDayLabel(selectedDay, dayMode)} üçün hazırlıq planlaşdırılmayıb.`}
        </div>
      ) : (
        <div className="space-y-4">
          {visibleSchedules.map((sch) => {
            const grp = data.groups.find((g) => g.id === sch.groupId);
            const grpStudents = grp
              ? students.filter((st) => grp.studentIds.includes(st.id))
              : [];
            const completion = completionMap[sch.id];
            const isDone = Boolean(completion?.completedAt);

            return (
              <div
                key={sch.id}
                className={`bg-white border rounded-2xl overflow-hidden transition-colors ${
                  isDone ? 'border-[#A7F3D0]' : 'border-[#DCE7F5]'
                }`}
              >
                <div
                  className={`px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b ${
                    isDone ? 'bg-[#ECFDF5]/60 border-[#A7F3D0]' : 'bg-[#F8FBFF] border-[#E6EFFA]'
                  }`}
                >
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-[#0F1F3D]">
                      <span>{formatDayLabel(sch.dayOfWeek, dayMode)}</span>
                      <span aria-hidden="true" className="text-[#CBD9EE]">·</span>
                      <span className="font-mono text-[#1D63ED] tabular-nums">
                        {sch.startTime}–{sch.endTime}
                      </span>
                      {sch.isExtra && (
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-[#FEF3C7] text-[#92400E] border border-[#FDE68A]">
                          Əlavə hazırlıq
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-[#556C8F]">
                      <strong>{grp?.name || 'Ümumi qrup'}</strong>
                      {sch.topic ? ` · ${sch.topic}` : ''}
                      {sch.room ? ` · ${sch.room}` : ''}
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={busyId === sch.id}
                    onClick={() => void handleToggleDone(sch.id, isDone)}
                    className={`px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                      isDone
                        ? 'bg-[#059669] hover:bg-[#047857] text-white'
                        : 'bg-white border border-[#CBD9EE] hover:border-[#1D63ED] text-[#0F1F3D]'
                    }`}
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    {isDone ? 'Tamamlandı' : 'Tamamladım'}
                  </button>
                </div>

                {/* Per-student rating rows */}
                <div className="p-5">
                  {grpStudents.length === 0 ? (
                    <div className="text-xs text-[#647B9E]">
                      Bu qrupda şagird yoxdur. Qruplar bölməsindən şagird əlavə edin.
                    </div>
                  ) : (
                    <div className="divide-y divide-[#EDF3FB]">
                      {grpStudents.map((st) => {
                        const currentRating = completion?.studentRatings?.[st.id];
                        return (
                          <div
                            key={st.id}
                            className="py-2.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                          >
                            <div className="min-w-0">
                              <span className="text-sm font-semibold text-[#0F1F3D]">
                                {st.fullName || st.username}
                              </span>
                              {st.classGrade && (
                                <span className="ml-2 text-xs text-[#1D63ED] bg-[#EFF5FF] px-2 py-0.5 rounded-md font-medium">
                                  {st.classGrade}
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {RATING_OPTIONS.map((r) => {
                                const active = currentRating === r;
                                return (
                                  <button
                                    key={r}
                                    type="button"
                                    onClick={() => void handleRate(sch.id, st.id, r)}
                                    className={`px-3 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                                      active ? RATING_STYLE[r].active : RATING_STYLE[r].idle
                                    }`}
                                  >
                                    {LESSON_RATING_LABELS[r]}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Auto-reset day & time modal */}
      {autoResetModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#0F1F3D]/55 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setAutoResetModalOpen(false)}
        >
          <div
            className="bg-white border border-[#DCE7F5] rounded-2xl w-full max-w-md shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-[#E6EFFA] flex items-center justify-between">
              <h3 className="text-base font-bold text-[#0F1F3D] flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[#1D63ED]" />
                Avtomatik həftəlik sıfırlama
              </h3>
              <button
                type="button"
                onClick={() => setAutoResetModalOpen(false)}
                className="p-1.5 rounded-lg text-[#647B9E] hover:bg-[#F0F5FC] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveAutoReset} className="p-6 space-y-4">
              <label className="flex items-center gap-2.5 p-3 rounded-xl bg-[#F8FBFF] border border-[#E6EFFA] cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoEnabled}
                  onChange={(e) => setAutoEnabled(e.target.checked)}
                  className="w-4 h-4 accent-[#1D63ED]"
                />
                <span className="text-xs font-semibold text-[#0F1F3D]">
                  Hər həftə seçdiyim gün və saatda tamamlandıları sıfırla
                </span>
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#556C8F] mb-1">
                    Həftənin günü
                  </label>
                  <select
                    value={autoDay}
                    onChange={(e) => setAutoDay(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] text-sm"
                  >
                    {DAYS_OF_WEEK.map((d) => (
                      <option key={d} value={d}>
                        {formatDayLabel(d, dayMode)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#556C8F] mb-1">Saat</label>
                  <input
                    type="time"
                    value={autoTime}
                    onChange={(e) => setAutoTime(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] text-sm font-mono tabular-nums"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAutoResetModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-[#CBD9EE] text-xs font-medium text-[#385073] cursor-pointer"
                >
                  Ləğv et
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-[#1D63ED] hover:bg-[#1650C4] text-white text-xs font-semibold cursor-pointer"
                >
                  Yadda saxla
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Send weekly evaluations modal */}
      {sendModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#0F1F3D]/55 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setSendModalOpen(false)}
        >
          <div
            className="bg-white border border-[#DCE7F5] rounded-2xl w-full max-w-md shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-[#E6EFFA] flex items-center justify-between">
              <h3 className="text-base font-bold text-[#0F1F3D] flex items-center gap-2">
                <Send className="w-4 h-4 text-[#1D63ED]" />
                Həftəsonu qiymətləri göndər
              </h3>
              <button
                type="button"
                onClick={() => setSendModalOpen(false)}
                className="p-1.5 rounded-lg text-[#647B9E] hover:bg-[#F0F5FC] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <p className="text-xs text-[#556C8F] leading-relaxed">
                Qiymətləndirilmiş <strong>{ratedStudentsCount}</strong> şagirdin bu həftəki{' '}
                <strong>Pis / Orta / Yaxşı / Əla</strong> nəticələri bildiriş olaraq göndəriləcək.
              </p>

              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={() => setSendAudience('parent_and_student')}
                  className={`w-full p-3.5 rounded-xl border text-left cursor-pointer ${
                    sendAudience === 'parent_and_student'
                      ? 'bg-[#EFF5FF] border-[#1D63ED] text-[#0F1F3D]'
                      : 'bg-[#FBFDFF] border-[#DCE7F5] text-[#556C8F]'
                  }`}
                >
                  <div className="text-sm font-semibold">Şagirdlərə və valideynlərə göndər</div>
                  <div className="text-xs text-[#647B9E] mt-0.5">
                    Həm şagird, həm də bağlı valideyn hesabı bildiriş alacaq.
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setSendAudience('parent_only')}
                  className={`w-full p-3.5 rounded-xl border text-left cursor-pointer ${
                    sendAudience === 'parent_only'
                      ? 'bg-[#EFF5FF] border-[#1D63ED] text-[#0F1F3D]'
                      : 'bg-[#FBFDFF] border-[#DCE7F5] text-[#556C8F]'
                  }`}
                >
                  <div className="text-sm font-semibold">Yalnız valideynlərə göndər</div>
                  <div className="text-xs text-[#647B9E] mt-0.5">
                    Yalnız bağlı valideyn hesabı bildiriş alacaq.
                  </div>
                </button>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSendModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-[#CBD9EE] text-xs font-medium text-[#385073] cursor-pointer"
                >
                  Ləğv et
                </button>
                <button
                  type="button"
                  disabled={sendingEval || ratedStudentsCount === 0}
                  onClick={() => void handleSendWeeklyEvaluations()}
                  className="px-5 py-2 rounded-xl bg-[#1D63ED] hover:bg-[#1650C4] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                >
                  {sendingEval ? 'Göndərilir...' : 'Göndər'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
