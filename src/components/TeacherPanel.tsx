import { useRef, useState } from 'react';
import {
  CalendarPlus,
  Camera,
  Check,
  CheckCircle2,
  ClipboardList,
  Copy,
  Lock,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  Unlock,
  UserPlus,
  X,
  XCircle,
} from 'lucide-react';
import {
  DAYS_OF_WEEK,
  DEFAULT_AVATAR_URL,
  GRACE_UNIT_LABELS,
  type BootstrapPayload,
  type DayLabelMode,
  type ExamAudience,
  type ExamShareMode,
  type GraceUnit,
  type PublicUser,
  computeEndTimeHHMM,
  formatDayLabel,
  formatPhoneAZ,
  stripSpaces,
} from '../shared/types';
import { blockSpaceKey, copyToClipboard, formatDateTimeAZ, resizeImageToDataUrl } from '../lib/api';
import {
  teacherCreateExam,
  teacherCreateGroup,
  teacherCreateSchedule,
  teacherCreateUser,
  teacherDeleteExam,
  teacherDeleteSchedule,
  teacherDeleteUser,
  teacherMarkPaid,
  teacherResetAllFirstLogin,
  teacherResetFirstLogin,
  teacherReviewPayment,
  teacherUpdateGroup,
  teacherUpdateSettings,
  teacherUpdateUser,
} from '../lib/supabaseService';
import { Avatar } from './Avatar';

interface TeacherPanelProps {
  section: 'users' | 'groups' | 'exams' | 'payments';
  data: BootstrapPayload;
  onSync: (b: BootstrapPayload) => void;
}

export function TeacherPanel({ section, data, onSync }: TeacherPanelProps) {
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // --- Users state ---
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newRole, setNewRole] = useState<'parent' | 'student' | ''>('');
  const [userSearch, setUserSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'parent' | 'student'>('all');
  const [editingPrice, setEditingPrice] = useState<Record<string, string>>({});
  const [editingDue, setEditingDue] = useState<Record<string, string>>({});

  // --- Edit User modal state ---
  const [editingUser, setEditingUser] = useState<PublicUser | null>(null);
  const [editUsername, setEditUsername] = useState('');
  const [editFullName, setEditFullName] = useState('');
  const [editRole, setEditRole] = useState<'parent' | 'student'>('parent');
  const [editEmail, setEditEmail] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [editFirstLogin, setEditFirstLogin] = useState(false);
  const [editCustomPrice, setEditCustomPrice] = useState('');
  const [editCustomDueDay, setEditCustomDueDay] = useState('');
  const [editLinkedStudentIds, setEditLinkedStudentIds] = useState<string[]>([]);
  const [editAvatarPreview, setEditAvatarPreview] = useState('');
  const [editAvatarDataUrl, setEditAvatarDataUrl] = useState<string | null>(null);
  const [editResetAvatar, setEditResetAvatar] = useState(false);
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const editAvatarRef = useRef<HTMLInputElement | null>(null);

  // --- Groups & Schedules state ---
  const [groupName, setGroupName] = useState('');
  const [groupDesc, setGroupDesc] = useState('');
  const [groupStudentIds, setGroupStudentIds] = useState<string[]>([]);
  const [groupDuration, setGroupDuration] = useState('');
  const [g1Day, setG1Day] = useState(DAYS_OF_WEEK[0]);
  const [g1Start, setG1Start] = useState('15:00');
  const [g1End, setG1End] = useState('16:30');
  const [g2Day, setG2Day] = useState(DAYS_OF_WEEK[2]);
  const [g2Start, setG2Start] = useState('15:00');
  const [g2End, setG2End] = useState('16:30');

  const [schGroupId, setSchGroupId] = useState(data.groups[0]?.id || '');
  const [schDay, setSchDay] = useState(DAYS_OF_WEEK[0]);
  const [schStart, setSchStart] = useState('15:00');
  const [schEnd, setSchEnd] = useState('16:30');
  const [schTopic, setSchTopic] = useState('');
  const [schRoom, setSchRoom] = useState('');

  // Extra preparation lesson state
  const [showExtraForm, setShowExtraForm] = useState(false);
  const [extraGroupId, setExtraGroupId] = useState(data.groups[0]?.id || '');
  const [extraDay, setExtraDay] = useState(DAYS_OF_WEEK[5]);
  const [extraStart, setExtraStart] = useState('12:00');
  const [extraEnd, setExtraEnd] = useState('13:30');
  const [extraTopic, setExtraTopic] = useState('');
  const [extraRoom, setExtraRoom] = useState('');

  // --- Exams state ---
  const [examTitle, setExamTitle] = useState('');
  const [examGroupId, setExamGroupId] = useState(data.groups[0]?.id || '');
  const [examTotal, setExamTotal] = useState('25');
  const [examShareMode, setExamShareMode] = useState<ExamShareMode>('individual');
  const [examAudience, setExamAudience] = useState<ExamAudience>('parent_and_student');
  const [examScores, setExamScores] = useState<Record<string, { correct: string; scoreText: string; note: string }>>({});

  // --- Settings state ---
  const [m10Number, setM10Number] = useState(data.settings.m10Number);
  const [cardNumber, setCardNumber] = useState(data.settings.cardNumber);
  const [teacherPhone, setTeacherPhone] = useState(data.settings.teacherPhone);
  const [wchatHandle, setWchatHandle] = useState(data.settings.wchatHandle);
  const [standardPrice, setStandardPrice] = useState(String(data.settings.standardPrice));
  const [standardDueDay, setStandardDueDay] = useState(String(data.settings.standardDueDay || 1));
  const [graceAmount, setGraceAmount] = useState(String(data.settings.graceAmount));
  const [graceUnit, setGraceUnit] = useState<GraceUnit>(data.settings.graceUnit);

  const students = data.users.filter((u) => u.role === 'student');
  const allNonTeacher = data.users.filter((u) => u.role !== 'teacher');

  async function copyField(key: string, text: string) {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedId(key);
      window.setTimeout(() => setCopiedId(null), 1600);
    }
  }

  function showOk(text: string) {
    setFeedback({ type: 'ok', text });
  }
  function showErr(err: unknown) {
    setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Xəta baş verdi.' });
  }

  // --- Handlers: Users ---
  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    if (!newRole) {
      setFeedback({ type: 'err', text: 'Hesab növünü (Valideyn və ya Şagird) seçin.' });
      return;
    }
    try {
      const res = await teacherCreateUser({
        username: newUsername,
        password: newPassword,
        fullName: newFullName || newUsername,
        email: stripSpaces(newEmail),
        phone: stripSpaces(newPhone),
        role: newRole,
      });
      onSync(res.bootstrap);
      setNewUsername('');
      setNewPassword('');
      setNewFullName('');
      setNewEmail('');
      setNewPhone('');
      setNewRole('');
      showOk('Yeni hesab uğurla yaradıldı.');
    } catch (err) {
      showErr(err);
    }
  }

  async function handleToggleLock(u: PublicUser) {
    setFeedback(null);
    try {
      const res = await teacherUpdateUser(u.id, { isLocked: !u.isLocked });
      onSync(res.bootstrap);
      showOk(u.isLocked ? `${u.username} hesabı açıldı.` : `${u.username} hesabı bağlandı.`);
    } catch (err) {
      showErr(err);
    }
  }

  async function handleMarkPaid(u: PublicUser) {
    setFeedback(null);
    try {
      const res = await teacherMarkPaid(u.id);
      onSync(res.bootstrap);
      showOk(`${u.fullName || u.username} üçün ödəniş "Ödənildi" kimi qeyd edildi.`);
    } catch (err) {
      showErr(err);
    }
  }

  async function handleResetFirstLogin(u: PublicUser) {
    setFeedback(null);
    try {
      const res = await teacherResetFirstLogin(u.id);
      onSync(res.bootstrap);
      showOk(`${u.username} üçün 1 dəfəlik ilk giriş haqqı sıfırlandı.`);
    } catch (err) {
      showErr(err);
    }
  }

  async function handleResetAllFirstLogin() {
    setFeedback(null);
    try {
      const res = await teacherResetAllFirstLogin();
      onSync(res.bootstrap);
      showOk('Bütün hesabların 1 dəfəlik ilk giriş haqqı sıfırlandı.');
    } catch (err) {
      showErr(err);
    }
  }

  async function handleSaveParentBilling(u: PublicUser) {
    setFeedback(null);
    const priceRaw = editingPrice[u.id];
    const dueRaw = editingDue[u.id];
    const payload: Record<string, unknown> = {};
    if (priceRaw !== undefined) payload.customPrice = priceRaw.trim() === '' ? null : Number(priceRaw);
    if (dueRaw !== undefined) payload.customDueDay = dueRaw.trim() === '' ? null : Number(dueRaw);
    try {
      const res = await teacherUpdateUser(u.id, payload);
      onSync(res.bootstrap);
      showOk(`${u.username} üçün ödəniş parametrləri yeniləndi.`);
    } catch (err) {
      showErr(err);
    }
  }

  async function handleDeleteUser(u: PublicUser) {
    setFeedback(null);
    try {
      const res = await teacherDeleteUser(u.id);
      onSync(res.bootstrap);
      showOk(`${u.username} hesabı silindi.`);
    } catch (err) {
      showErr(err);
    }
  }

  function openEditUser(u: PublicUser) {
    setEditingUser(u);
    setEditUsername(u.username);
    setEditFullName(u.fullName || '');
    setEditRole(u.role === 'student' ? 'student' : 'parent');
    setEditEmail(u.email || '');
    setEditPhone(u.phone || '');
    setEditPassword('');
    setEditFirstLogin(u.firstLoginAvailable);
    setEditCustomPrice(u.customPrice !== null ? String(u.customPrice) : '');
    setEditCustomDueDay(u.customDueDay ? String(u.customDueDay) : '');
    setEditLinkedStudentIds(u.linkedStudentIds || []);
    setEditAvatarPreview(u.avatarUrl || DEFAULT_AVATAR_URL);
    setEditAvatarDataUrl(null);
    setEditResetAvatar(false);
    setEditError(null);
  }

  function closeEditUser() {
    setEditingUser(null);
    setEditAvatarDataUrl(null);
    setEditResetAvatar(false);
    setEditError(null);
  }

  async function handleEditAvatarPick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setEditError(null);
    try {
      const dataUrl = await resizeImageToDataUrl(file, 256);
      setEditAvatarDataUrl(dataUrl);
      setEditAvatarPreview(dataUrl);
      setEditResetAvatar(false);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Şəkil oxunmadı.');
    } finally {
      if (editAvatarRef.current) editAvatarRef.current.value = '';
    }
  }

  async function handleSaveEditUser(e: React.FormEvent) {
    e.preventDefault();
    if (!editingUser) return;
    setEditError(null);
    setEditSaving(true);
    try {
      const payload: Record<string, unknown> = {
        username: stripSpaces(editUsername),
        fullName: editFullName,
        role: editRole,
        email: stripSpaces(editEmail),
        phone: stripSpaces(editPhone),
        firstLoginAvailable: editFirstLogin,
      };
      if (editPassword.length > 0) {
        payload.password = editPassword;
      }
      if (editRole === 'parent') {
        payload.customPrice = editCustomPrice.trim() === '' ? null : Number(editCustomPrice);
        payload.customDueDay = editCustomDueDay.trim() === '' ? null : Number(editCustomDueDay);
        payload.linkedStudentIds = editLinkedStudentIds;
      }
      if (editResetAvatar) {
        payload.resetAvatar = true;
      } else if (editAvatarDataUrl) {
        payload.avatarDataUrl = editAvatarDataUrl;
      }
      const res = await teacherUpdateUser(editingUser.id, payload);
      onSync(res.bootstrap);
      setEditingPrice((prev) => {
        const next = { ...prev };
        delete next[editingUser.id];
        return next;
      });
      setEditingDue((prev) => {
        const next = { ...prev };
        delete next[editingUser.id];
        return next;
      });
      const updatedName = stripSpaces(editUsername) || editingUser.username;
      closeEditUser();
      showOk(`${updatedName} hesabının məlumatları yeniləndi.`);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Xəta baş verdi.');
    } finally {
      setEditSaving(false);
    }
  }

  // --- Helpers: Day format & effective lesson duration ---
  const dayMode: DayLabelMode = data.settings.dayLabelMode || 'names';
  const standardDuration =
    data.settings.standardLessonDurationMin && data.settings.standardLessonDurationMin > 0
      ? data.settings.standardLessonDurationMin
      : null;

  function getEffectiveDuration(groupId: string): number | null {
    const g = data.groups.find((x) => x.id === groupId);
    if (g && g.durationMinutes && g.durationMinutes > 0) return g.durationMinutes;
    return standardDuration;
  }

  const parsedGroupDuration =
    groupDuration.trim() !== '' && Number.isFinite(Number(groupDuration)) && Number(groupDuration) >= 5
      ? Math.min(600, Math.round(Number(groupDuration)))
      : null;
  const effectiveNewGroupDuration = parsedGroupDuration ?? standardDuration;

  const g1EffectiveEnd = effectiveNewGroupDuration
    ? computeEndTimeHHMM(g1Start, effectiveNewGroupDuration)
    : g1End;
  const g2EffectiveEnd = effectiveNewGroupDuration
    ? computeEndTimeHHMM(g2Start, effectiveNewGroupDuration)
    : g2End;

  const activeSchGroupId = schGroupId || data.groups[0]?.id || '';
  const schDuration = getEffectiveDuration(activeSchGroupId);
  const schEffectiveEnd = schDuration ? computeEndTimeHHMM(schStart, schDuration) : schEnd;

  const activeExtraGroupId = extraGroupId || data.groups[0]?.id || '';
  const extraDuration = getEffectiveDuration(activeExtraGroupId);
  const extraEffectiveEnd = extraDuration ? computeEndTimeHHMM(extraStart, extraDuration) : extraEnd;

  async function handleChangeDayLabelMode(mode: DayLabelMode) {
    setFeedback(null);
    try {
      const res = await teacherUpdateSettings({ dayLabelMode: mode });
      onSync(res.bootstrap);
      showOk(
        mode === 'numbers'
          ? 'Gün görünüşü dəyişdirildi: 1-ci gün, 2-ci gün...'
          : 'Gün görünüşü dəyişdirildi: Həftə adları (Bazar ertəsi, Çərşənbə...).'
      );
    } catch (err) {
      showErr(err);
    }
  }

  // --- Handlers: Groups & Schedules ---
  async function handleCreateGroup(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    if (!g1Start || !g1EffectiveEnd || !g2Start || !g2EffectiveEnd) {
      setFeedback({ type: 'err', text: 'Hər iki hazırlığın başlanğıc və bitiş vaxtını qeyd edin.' });
      return;
    }
    try {
      const res = await teacherCreateGroup({
        name: groupName,
        description: groupDesc,
        studentIds: groupStudentIds,
        durationMinutes: parsedGroupDuration,
        initialLessons: [
          {
            dayOfWeek: g1Day,
            startTime: g1Start,
            endTime: g1EffectiveEnd,
            topic: '1-ci hazırlıq',
            room: '',
          },
          {
            dayOfWeek: g2Day,
            startTime: g2Start,
            endTime: g2EffectiveEnd,
            topic: '2-ci hazırlıq',
            room: '',
          },
        ],
      });
      onSync(res.bootstrap);
      setGroupName('');
      setGroupDesc('');
      setGroupStudentIds([]);
      setGroupDuration('');
      showOk('Qrup və həftədə 2 hazırlıq dərsi yaradıldı.');
    } catch (err) {
      showErr(err);
    }
  }

  async function handleToggleGroupStudent(groupId: string, studentId: string, currentIds: string[]) {
    const next = currentIds.includes(studentId)
      ? currentIds.filter((x) => x !== studentId)
      : [...currentIds, studentId];
    try {
      const res = await teacherUpdateGroup(groupId, next);
      onSync(res.bootstrap);
    } catch (err) {
      showErr(err);
    }
  }

  async function handleCreateSchedule(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    if (!activeSchGroupId) {
      setFeedback({ type: 'err', text: 'Əvvəl qrup yaradın.' });
      return;
    }
    if (!schStart || !schEffectiveEnd) {
      setFeedback({ type: 'err', text: 'Başlanğıc və bitiş vaxtını qeyd edin.' });
      return;
    }
    try {
      const res = await teacherCreateSchedule({
        groupId: activeSchGroupId,
        dayOfWeek: schDay,
        startTime: schStart,
        endTime: schEffectiveEnd,
        topic: schTopic,
        room: schRoom,
        isExtra: false,
        studentIds: [],
      });
      onSync(res.bootstrap);
      setSchTopic('');
      setSchRoom('');
      showOk('Dərs cədvəli əlavə edildi.');
    } catch (err) {
      showErr(err);
    }
  }

  async function handleCreateExtraSchedule(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    if (!activeExtraGroupId) {
      setFeedback({ type: 'err', text: 'Əvvəl qrup yaradın.' });
      return;
    }
    if (!extraStart || !extraEffectiveEnd) {
      setFeedback({ type: 'err', text: 'Başlanğıc və bitiş vaxtını qeyd edin.' });
      return;
    }
    try {
      const res = await teacherCreateSchedule({
        groupId: activeExtraGroupId,
        dayOfWeek: extraDay,
        startTime: extraStart,
        endTime: extraEffectiveEnd,
        topic: extraTopic.trim() || 'Əlavə hazırlıq',
        room: extraRoom,
        isExtra: true,
        studentIds: [],
      });
      onSync(res.bootstrap);
      setExtraTopic('');
      setExtraRoom('');
      setShowExtraForm(false);
      showOk('Əlavə hazırlıq cədvələ əlavə edildi.');
    } catch (err) {
      showErr(err);
    }
  }

  async function handleDeleteSchedule(id: string) {
    try {
      const res = await teacherDeleteSchedule(id);
      onSync(res.bootstrap);
    } catch (err) {
      showErr(err);
    }
  }

  // --- Handlers: Exams ---
  const selectedExamGroup = data.groups.find((g) => g.id === examGroupId) || data.groups[0];
  const examGroupStudents = selectedExamGroup
    ? students.filter((s) => selectedExamGroup.studentIds.includes(s.id))
    : students;
  const studentsForExam = examGroupStudents.length > 0 ? examGroupStudents : students;

  async function handleCreateExam(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    if (!examTitle.trim() || !examGroupId || Number(examTotal) <= 0) {
      setFeedback({ type: 'err', text: 'Sınaq adı, qrup və sual sayı mütləqdir.' });
      return;
    }
    const results = studentsForExam.map((st) => {
      const entry = examScores[st.id] || { correct: '', scoreText: '', note: '' };
      const correctCount = Math.max(0, Math.min(Number(examTotal), Number(entry.correct) || 0));
      return {
        studentId: st.id,
        studentName: st.fullName || st.username,
        correctCount,
        scoreText: entry.scoreText.trim() || `${correctCount}/${examTotal}`,
        note: entry.note.trim(),
      };
    });
    try {
      const res = await teacherCreateExam({
        title: examTitle.trim(),
        groupId: examGroupId,
        totalQuestions: Number(examTotal),
        shareMode: examShareMode,
        audience: examAudience,
        results,
      });
      onSync(res.bootstrap);
      setExamTitle('');
      setExamScores({});
      showOk('Sınaq yaradıldı və nəticələr göndərildi.');
    } catch (err) {
      showErr(err);
    }
  }

  async function handleDeleteExam(id: string) {
    try {
      const res = await teacherDeleteExam(id);
      onSync(res.bootstrap);
    } catch (err) {
      showErr(err);
    }
  }

  // --- Handlers: Payment Settings & Reviews ---
  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    try {
      const res = await teacherUpdateSettings({
        m10Number,
        cardNumber,
        teacherPhone,
        wchatHandle,
        standardPrice: Number(standardPrice),
        standardDueDay: Number(standardDueDay),
        graceAmount: Number(graceAmount),
        graceUnit,
      });
      onSync(res.bootstrap);
      showOk('Ödəniş və əlaqə parametrləri yadda saxlanıldı.');
    } catch (err) {
      showErr(err);
    }
  }

  async function handleReviewPayment(id: string, decision: 'approve' | 'reject') {
    setFeedback(null);
    try {
      const res = await teacherReviewPayment(id, decision);
      onSync(res.bootstrap);
      showOk(decision === 'approve' ? 'Ödəniş təsdiqləndi.' : 'Ödəniş rədd edildi.');
    } catch (err) {
      showErr(err);
    }
  }

  const filteredUsers = allNonTeacher.filter((u) => {
    if (roleFilter !== 'all' && u.role !== roleFilter) return false;
    if (!userSearch.trim()) return true;
    const q = userSearch.toLowerCase();
    return (
      u.username.toLowerCase().includes(q) ||
      u.fullName.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q) ||
      u.phone.includes(q)
    );
  });

  return (
    <div className="space-y-6 animate-fade-in-up">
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

      {/* ==================== USERS SECTION ==================== */}
      {section === 'users' && (
        <div className="space-y-6">
          {/* Create new account form */}
          <form
            onSubmit={handleCreateUser}
            className="bg-white border border-[#DCE7F5] rounded-2xl p-6 space-y-4"
          >
            <div>
              <h3 className="text-lg font-bold text-[#0F1F3D] flex items-center gap-2">
                <UserPlus className="w-5 h-5 text-[#1D63ED]" />
                Yeni hesab yarat
              </h3>
              <p className="text-xs text-[#647B9E] mt-0.5">
                Valideyn və ya şagird hesabı yaradın. İlk girişdə öyrədici mod işə düşəcək.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <input
                type="text"
                required
                value={newUsername}
                onKeyDown={blockSpaceKey}
                onChange={(e) => setNewUsername(e.target.value.replace(/\s+/g, ''))}
                placeholder="Hesaba ad qoy (boşluqsuz)"
                className="px-4 py-2.5 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] text-sm focus:outline-none focus:border-[#1D63ED]"
              />
              <input
                type="text"
                required
                value={newPassword}
                onKeyDown={blockSpaceKey}
                onChange={(e) => setNewPassword(e.target.value.replace(/\s+/g, ''))}
                placeholder="Hesaba şifrə qoy"
                className="px-4 py-2.5 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] text-sm focus:outline-none focus:border-[#1D63ED]"
              />
              <input
                type="text"
                value={newFullName}
                onChange={(e) => setNewFullName(e.target.value)}
                placeholder="Tam ad (istəyə bağlı)"
                className="px-4 py-2.5 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] text-sm focus:outline-none focus:border-[#1D63ED]"
              />
              <select
                required
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as 'parent' | 'student' | '')}
                className="px-4 py-2.5 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] text-sm focus:outline-none focus:border-[#1D63ED]"
              >
                <option value="">Hesab növünü seçin *</option>
                <option value="parent">Valideyn hesabı</option>
                <option value="student">Şagird hesabı</option>
              </select>
              <input
                type="email"
                value={newEmail}
                onKeyDown={blockSpaceKey}
                onChange={(e) => setNewEmail(stripSpaces(e.target.value))}
                placeholder="Gmail (istəyə bağlı)"
                className="px-4 py-2.5 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] text-sm focus:outline-none focus:border-[#1D63ED] sm:col-span-2"
              />
              <input
                type="tel"
                value={newPhone}
                onKeyDown={blockSpaceKey}
                onChange={(e) => setNewPhone(formatPhoneAZ(e.target.value))}
                placeholder="Telefon: xx-xxx-xx-xx (istəyə bağlı)"
                maxLength={12}
                className="px-4 py-2.5 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] font-mono tabular-nums text-sm focus:outline-none focus:border-[#1D63ED] sm:col-span-2"
              />
            </div>

            <button
              type="submit"
              className="px-5 py-2.5 rounded-xl bg-[#1D63ED] hover:bg-[#1650C4] text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Hesab yarat
            </button>
          </form>

          {/* Users directory table with Copy + Lock/Unlock + Mark Paid + Individual Price/DueDate */}
          <div className="bg-white border border-[#DCE7F5] rounded-2xl overflow-hidden">
            <div className="p-5 border-b border-[#E6EFFA] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                {(['all', 'parent', 'student'] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setRoleFilter(f)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      roleFilter === f
                        ? 'bg-[#1D63ED] text-white'
                        : 'bg-[#F0F5FC] text-[#4A6182] hover:text-[#0F1F3D]'
                    }`}
                  >
                    {f === 'all' ? `Hamısı (${allNonTeacher.length})` : f === 'parent' ? 'Valideynlər' : 'Şagirdlər'}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {allNonTeacher.length > 0 && (
                  <button
                    type="button"
                    onClick={handleResetAllFirstLogin}
                    className="px-3 py-2 rounded-xl border border-[#CBD9EE] hover:border-[#1D63ED] bg-[#F8FBFF] text-xs font-semibold text-[#1D63ED] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    İlk girişi sıfırla
                  </button>
                )}
                <input
                  type="search"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Ad, Gmail və ya nömrə axtar..."
                  className="px-3.5 py-2 rounded-xl border border-[#CEDCEE] bg-[#F8FBFF] text-sm sm:w-60 focus:outline-none focus:border-[#1D63ED]"
                />
              </div>
            </div>

            {filteredUsers.length === 0 ? (
              <div className="p-10 text-center text-sm text-[#647B9E]">
                Hələ heç bir hesab tapılmadı. Yuxarıdan yeni valideyn və ya şagird yaradın.
              </div>
            ) : (
              <div className="divide-y divide-[#EDF3FB]">
                {filteredUsers.map((u) => {
                  const summaryText = `İstifadəçi: ${u.username} | Ad: ${u.fullName} | Rol: ${
                    u.role === 'parent' ? 'Valideyn' : 'Şagird'
                  } | Gmail: ${u.email || '-'} | Telefon: ${u.phone || '-'}`;
                  return (
                    <div key={u.id} className="p-5 flex flex-col gap-4">
                      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                        <div className="flex items-start gap-3.5 min-w-0">
                          <Avatar src={u.avatarUrl} name={u.username} size="md" />
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-base font-bold text-[#0F1F3D]">
                                {u.fullName || u.username}
                              </span>
                              <span className="text-xs text-[#556C8F]">@{u.username}</span>
                              <span aria-hidden="true" className="text-[#CBD9EE]">·</span>
                              <span className="text-xs font-medium text-[#1D63ED]">
                                {u.role === 'parent' ? 'Valideyn' : 'Şagird'}
                              </span>
                              <span aria-hidden="true" className="text-[#CBD9EE]">·</span>
                              <span
                                className={`text-xs font-medium ${
                                  u.firstLoginAvailable ? 'text-[#059669]' : 'text-[#647B9E]'
                                }`}
                              >
                                {u.firstLoginAvailable ? 'İlk giriş haqqı: 1' : 'İlk giriş istifadə edilib'}
                              </span>
                              {u.isLocked && (
                                <>
                                  <span aria-hidden="true" className="text-[#CBD9EE]">·</span>
                                  <span className="text-xs font-semibold text-[#DC2626]">
                                    Bağlıdır
                                  </span>
                                </>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#556C8F]">
                              <span className="inline-flex items-center gap-1">
                                Gmail: <strong className="text-[#243B5E]">{u.email || 'Əlavə edilməyib'}</strong>
                                {u.email && (
                                  <button
                                    type="button"
                                    onClick={() => copyField(`em_${u.id}`, u.email)}
                                    className="text-[#1D63ED] hover:opacity-75 cursor-pointer"
                                    title="Kopyala"
                                  >
                                    {copiedId === `em_${u.id}` ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                                  </button>
                                )}
                              </span>
                              <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                                Tel: <strong className="text-[#243B5E]">{u.phone || 'Əlavə edilməyib'}</strong>
                                {u.phone && (
                                  <button
                                    type="button"
                                    onClick={() => copyField(`ph_${u.id}`, u.phone)}
                                    className="text-[#1D63ED] hover:opacity-75 cursor-pointer"
                                    title="Kopyala"
                                  >
                                    {copiedId === `ph_${u.id}` ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                                  </button>
                                )}
                              </span>
                              {u.role === 'parent' && (
                                <span>
                                  Ödəniş:{' '}
                                  <strong
                                    className={
                                      u.paymentStatus === 'paid'
                                        ? 'text-[#059669]'
                                        : u.paymentStatus === 'pending'
                                        ? 'text-[#1D63ED]'
                                        : 'text-[#D97706]'
                                    }
                                  >
                                    {u.paymentStatus === 'paid'
                                      ? 'Ödənilib'
                                      : u.paymentStatus === 'pending'
                                      ? 'Təsdiq gözləyir'
                                      : u.paymentStatus === 'overdue'
                                      ? 'Gecikib'
                                      : 'Gözlənilir'}
                                  </strong>
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => openEditUser(u)}
                            className="px-3 py-1.5 rounded-lg bg-[#1D63ED] hover:bg-[#1650C4] text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            Redaktə et
                          </button>
                          <button
                            type="button"
                            onClick={() => copyField(`all_${u.id}`, summaryText)}
                            className="px-3 py-1.5 rounded-lg border border-[#CBD9EE] hover:border-[#1D63ED] text-xs font-medium text-[#243B5E] inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            {copiedId === `all_${u.id}` ? <Check className="w-3.5 h-3.5 text-[#059669]" /> : <Copy className="w-3.5 h-3.5 text-[#1D63ED]" />}
                            Kopyala
                          </button>
                          {u.role === 'parent' && (
                            <button
                              type="button"
                              onClick={() => handleMarkPaid(u)}
                              className="px-3 py-1.5 rounded-lg bg-[#ECFDF5] hover:bg-[#D1FAE5] border border-[#A7F3D0] text-xs font-semibold text-[#065F46] inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Ödənildi
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleResetFirstLogin(u)}
                            className="px-3 py-1.5 rounded-lg bg-[#EFF5FF] hover:bg-[#DCE9FD] border border-[#BFDBFE] text-xs font-semibold text-[#1D63ED] inline-flex items-center gap-1.5 cursor-pointer"
                            title="1 dəfəlik ilk giriş haqqını yenidən aktiv et"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            İlk girişi sıfırla
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleLock(u)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                              u.isLocked
                                ? 'bg-[#1D63ED] text-white'
                                : 'bg-[#FFFBEB] border border-[#FDE68A] text-[#92400E]'
                            }`}
                          >
                            {u.isLocked ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                            {u.isLocked ? 'Hesabı aç' : 'Hesabı bağla'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteUser(u)}
                            className="p-1.5 rounded-lg text-[#B91C1C] hover:bg-[#FEF2F2] cursor-pointer"
                            title="Sil"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {/* Individual billing override for parents */}
                      {u.role === 'parent' && (
                        <div className="pt-3 border-t border-[#F1F5FB] flex flex-wrap items-end gap-3">
                          <div>
                            <label className="block text-[11px] font-medium text-[#647B9E] mb-1">
                              Fərdi qiymət (₼) — boş = standart ({data.settings.standardPrice} ₼)
                            </label>
                            <input
                              type="number"
                              min={0}
                              value={editingPrice[u.id] ?? (u.customPrice !== null ? String(u.customPrice) : '')}
                              onChange={(e) =>
                                setEditingPrice((prev) => ({ ...prev, [u.id]: e.target.value }))
                              }
                              placeholder={String(data.settings.standardPrice)}
                              className="w-40 px-3 py-1.5 rounded-lg border border-[#CEDCEE] bg-[#F8FBFF] text-xs font-mono tabular-nums"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-[#647B9E] mb-1">
                              Fərdi ödəniş günü (hər ay) — standart: {data.settings.standardDueDay}-i
                            </label>
                            <select
                              value={editingDue[u.id] ?? (u.customDueDay ? String(u.customDueDay) : '')}
                              onChange={(e) =>
                                setEditingDue((prev) => ({ ...prev, [u.id]: e.target.value }))
                              }
                              className="w-48 px-3 py-1.5 rounded-lg border border-[#CEDCEE] bg-[#F8FBFF] text-xs font-mono tabular-nums"
                            >
                              <option value="">Standart (hər ayın {data.settings.standardDueDay}-i)</option>
                              {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                                <option key={d} value={String(d)}>
                                  Hər ayın {d}-i
                                </option>
                              ))}
                            </select>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleSaveParentBilling(u)}
                            className="px-3.5 py-1.5 rounded-lg bg-[#EFF5FF] hover:bg-[#DCE9FD] text-[#1D63ED] text-xs font-semibold cursor-pointer"
                          >
                            Yenilə
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== GROUPS & SCHEDULES SECTION ==================== */}
      {section === 'groups' && (
        <div className="space-y-6">
          {/* Weekday display mode selector + Extra lesson trigger */}
          <div className="bg-white border border-[#DCE7F5] rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex flex-col sm:flex-row sm:items-center gap-3">
              <span className="text-xs font-semibold text-[#556C8F] whitespace-nowrap">
                Həftənin günlərinin görünüşü:
              </span>
              <div className="inline-flex p-1 rounded-xl bg-[#F1F6FD] border border-[#DCE7F5]">
                <button
                  type="button"
                  onClick={() => handleChangeDayLabelMode('names')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    dayMode === 'names'
                      ? 'bg-white text-[#1D63ED] border border-[#DCE7F5]'
                      : 'text-[#556C8F] hover:text-[#0F1F3D]'
                  }`}
                >
                  Həftə adları (Çərşənbə, Bazar)
                </button>
                <button
                  type="button"
                  onClick={() => handleChangeDayLabelMode('numbers')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    dayMode === 'numbers'
                      ? 'bg-white text-[#1D63ED] border border-[#DCE7F5]'
                      : 'text-[#556C8F] hover:text-[#0F1F3D]'
                  }`}
                >
                  1-ci gün, 2-ci gün...
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setExtraGroupId(data.groups[0]?.id || '');
                setShowExtraForm((prev) => !prev);
              }}
              className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer ${
                showExtraForm
                  ? 'bg-[#EFF5FF] text-[#1D63ED] border border-[#1D63ED]'
                  : 'bg-[#1D63ED] hover:bg-[#1650C4] text-white'
              }`}
            >
              <Plus className="w-4 h-4" />
              {showExtraForm ? 'Əlavə hazırlıq formasını bağla' : 'Əlavə hazırlıq əlavə et'}
            </button>
          </div>

          {/* Dedicated Extra Preparation Form */}
          {showExtraForm && (
            <form
              onSubmit={handleCreateExtraSchedule}
              className="bg-[#F8FBFF] border border-[#BFDBFE] rounded-2xl p-6 space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-[#0F1F3D] flex items-center gap-2">
                    <CalendarPlus className="w-5 h-5 text-[#1D63ED]" />
                    Əlavə hazırlıq əlavə et
                  </h3>
                  <p className="text-xs text-[#647B9E] mt-0.5">
                    Qrup, gün və saatı seçin. Qrupun müddəti təyin edilibsə bitiş vaxtı avtomatik hesablanır.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowExtraForm(false)}
                  className="p-1.5 rounded-lg text-[#556C8F] hover:bg-white cursor-pointer"
                  title="Bağla"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-[#556C8F] mb-1">Qrup</label>
                  <select
                    value={activeExtraGroupId}
                    onChange={(e) => setExtraGroupId(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#CEDCEE] bg-white text-sm"
                  >
                    {data.groups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#556C8F] mb-1">Gün</label>
                  <select
                    value={extraDay}
                    onChange={(e) => setExtraDay(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#CEDCEE] bg-white text-sm"
                  >
                    {DAYS_OF_WEEK.map((d) => (
                      <option key={d} value={d}>
                        {formatDayLabel(d, dayMode)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#556C8F] mb-1">Başlanğıc vaxtı</label>
                  <input
                    type="time"
                    required
                    value={extraStart}
                    onChange={(e) => setExtraStart(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#CEDCEE] bg-white text-sm font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#556C8F] mb-1">
                    Bitiş vaxtı {extraDuration ? `(${extraDuration} dəq · avtomatik)` : ''}
                  </label>
                  <input
                    type="time"
                    required
                    disabled={Boolean(extraDuration)}
                    value={extraEffectiveEnd}
                    onChange={(e) => setExtraEnd(e.target.value)}
                    className={`w-full px-3.5 py-2.5 rounded-xl border text-sm font-mono tabular-nums ${
                      extraDuration
                        ? 'bg-slate-100 border-slate-200 text-slate-500 cursor-not-allowed'
                        : 'bg-white border-[#CEDCEE]'
                    }`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={extraTopic}
                  onChange={(e) => setExtraTopic(e.target.value)}
                  placeholder="Mövzu / Qeyd (boş qalsa: Əlavə hazırlıq)"
                  className="px-3.5 py-2.5 rounded-xl border border-[#CEDCEE] bg-white text-sm"
                />
                <input
                  type="text"
                  value={extraRoom}
                  onChange={(e) => setExtraRoom(e.target.value)}
                  placeholder="Otaq / Link"
                  className="px-3.5 py-2.5 rounded-xl border border-[#CEDCEE] bg-white text-sm"
                />
              </div>

              <button
                type="submit"
                className="px-5 py-2.5 rounded-xl bg-[#1D63ED] hover:bg-[#1650C4] text-white text-sm font-semibold cursor-pointer"
              >
                Əlavə hazırlığı təsdiqlə
              </button>
            </form>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Create Group with 2 weekly lessons */}
            <div className="lg:col-span-5 space-y-6">
              <form
                onSubmit={handleCreateGroup}
                className="bg-white border border-[#DCE7F5] rounded-2xl p-6 space-y-4"
              >
                <div>
                  <h3 className="text-base font-bold text-[#0F1F3D]">Yeni qrup yarat</h3>
                  <p className="text-xs text-[#647B9E] mt-0.5">
                    Şagirdləri seçdikdən sonra həftədə 2 hazırlıq gününü və saatlarını qeyd edin.
                  </p>
                </div>

                <input
                  type="text"
                  required
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  placeholder="Məs: 11-ci sinif Buraxılış"
                  className="w-full px-4 py-2.5 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] text-sm"
                />
                <input
                  type="text"
                  value={groupDesc}
                  onChange={(e) => setGroupDesc(e.target.value)}
                  placeholder="Qısa qeyd"
                  className="w-full px-4 py-2.5 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] text-sm"
                />

                <div>
                  <label className="block text-xs font-medium text-[#556C8F] mb-1">
                    Hazırlıq müddəti (dəqiqə · istəyə bağlı)
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={600}
                    value={groupDuration}
                    onChange={(e) => setGroupDuration(e.target.value)}
                    placeholder={
                      standardDuration
                        ? `Standart: ${standardDuration} dəq (boş qalsa tətbiq olunur)`
                        : 'Boş qalsa bitiş vaxtı əl ilə yazılır'
                    }
                    className="w-full px-4 py-2.5 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] text-sm font-mono tabular-nums"
                  />
                </div>

                {students.length > 0 && (
                  <div>
                    <div className="text-xs font-medium text-[#556C8F] mb-2">Şagirdləri seçin</div>
                    <div className="flex flex-wrap gap-2">
                      {students.map((st) => {
                        const active = groupStudentIds.includes(st.id);
                        return (
                          <button
                            key={st.id}
                            type="button"
                            onClick={() =>
                              setGroupStudentIds((prev) =>
                                prev.includes(st.id)
                                  ? prev.filter((x) => x !== st.id)
                                  : [...prev, st.id]
                              )
                            }
                            className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                              active
                                ? 'bg-[#1D63ED] border-[#1D63ED] text-white'
                                : 'bg-[#F8FBFF] border-[#DCE7F5] text-[#385073]'
                            }`}
                          >
                            {st.fullName || st.username}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* 2 Weekly Preparation Lessons */}
                <div className="border-t border-[#EDF3FB] pt-4 space-y-3">
                  <div className="text-xs font-bold text-[#0F1F3D]">
                    Həftədə 2 hazırlıq (gün və saat)
                  </div>

                  {/* Lesson 1 */}
                  <div className="p-3.5 rounded-xl bg-[#F8FBFF] border border-[#E6EFFA] space-y-2.5">
                    <div className="text-xs font-semibold text-[#1D63ED]">1-ci hazırlıq</div>
                    <select
                      value={g1Day}
                      onChange={(e) => setG1Day(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-[#CEDCEE] bg-white text-xs"
                    >
                      {DAYS_OF_WEEK.map((d) => (
                        <option key={d} value={d}>
                          {formatDayLabel(d, dayMode)}
                        </option>
                      ))}
                    </select>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] font-medium text-[#647B9E] mb-1">
                          Başlanğıc
                        </label>
                        <input
                          type="time"
                          required
                          value={g1Start}
                          onChange={(e) => setG1Start(e.target.value)}
                          className="w-full px-2.5 py-2 rounded-lg border border-[#CEDCEE] bg-white text-xs font-mono tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-medium text-[#647B9E] mb-1">
                          Bitiş {effectiveNewGroupDuration ? '(avto)' : ''}
                        </label>
                        <input
                          type="time"
                          required
                          disabled={Boolean(effectiveNewGroupDuration)}
                          value={g1EffectiveEnd}
                          onChange={(e) => setG1End(e.target.value)}
                          className={`w-full px-2.5 py-2 rounded-lg border text-xs font-mono tabular-nums ${
                            effectiveNewGroupDuration
                              ? 'bg-slate-100 border-slate-200 text-slate-500 cursor-not-allowed'
                              : 'bg-white border-[#CEDCEE]'
                          }`}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Lesson 2 */}
                  <div className="p-3.5 rounded-xl bg-[#F8FBFF] border border-[#E6EFFA] space-y-2.5">
                    <div className="text-xs font-semibold text-[#1D63ED]">2-ci hazırlıq</div>
                    <select
                      value={g2Day}
                      onChange={(e) => setG2Day(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-[#CEDCEE] bg-white text-xs"
                    >
                      {DAYS_OF_WEEK.map((d) => (
                        <option key={d} value={d}>
                          {formatDayLabel(d, dayMode)}
                        </option>
                      ))}
                    </select>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] font-medium text-[#647B9E] mb-1">
                          Başlanğıc
                        </label>
                        <input
                          type="time"
                          required
                          value={g2Start}
                          onChange={(e) => setG2Start(e.target.value)}
                          className="w-full px-2.5 py-2 rounded-lg border border-[#CEDCEE] bg-white text-xs font-mono tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-medium text-[#647B9E] mb-1">
                          Bitiş {effectiveNewGroupDuration ? '(avto)' : ''}
                        </label>
                        <input
                          type="time"
                          required
                          disabled={Boolean(effectiveNewGroupDuration)}
                          value={g2EffectiveEnd}
                          onChange={(e) => setG2End(e.target.value)}
                          className={`w-full px-2.5 py-2 rounded-lg border text-xs font-mono tabular-nums ${
                            effectiveNewGroupDuration
                              ? 'bg-slate-100 border-slate-200 text-slate-500 cursor-not-allowed'
                              : 'bg-white border-[#CEDCEE]'
                          }`}
                        />
                      </div>
                    </div>
                  </div>
                </div>

                <button
                  type="submit"
                  className="w-full px-5 py-2.5 rounded-xl bg-[#1D63ED] hover:bg-[#1650C4] text-white text-sm font-semibold cursor-pointer"
                >
                  Qrup və 2 hazırlıq əlavə et
                </button>
              </form>

              {/* Groups List */}
              <div className="bg-white border border-[#DCE7F5] rounded-2xl p-6 space-y-4">
                <h3 className="text-base font-bold text-[#0F1F3D]">Mövcud qruplar</h3>
                {data.groups.map((grp) => {
                  const eff = grp.durationMinutes || standardDuration;
                  return (
                    <div
                      key={grp.id}
                      className="p-4 rounded-xl bg-[#F8FBFF] border border-[#E6EFFA] space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-bold text-sm text-[#0F1F3D]">{grp.name}</div>
                          {grp.description && (
                            <div className="text-xs text-[#647B9E]">{grp.description}</div>
                          )}
                        </div>
                        <span className="text-[11px] font-mono font-medium px-2 py-0.5 rounded-md bg-white border border-[#DCE7F5] text-[#556C8F] whitespace-nowrap tabular-nums">
                          {grp.durationMinutes
                            ? `Fərdi: ${grp.durationMinutes} dəq`
                            : eff
                            ? `Standart: ${eff} dəq`
                            : 'Əl ilə vaxt'}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {students.length === 0 ? (
                          <span className="text-xs text-[#647B9E]">Əvvəl şagird hesabı yaradın.</span>
                        ) : (
                          students.map((st) => {
                            const inGrp = grp.studentIds.includes(st.id);
                            return (
                              <button
                                key={st.id}
                                type="button"
                                onClick={() => handleToggleGroupStudent(grp.id, st.id, grp.studentIds)}
                                className={`px-2.5 py-1 rounded-lg text-xs font-medium border cursor-pointer ${
                                  inGrp
                                    ? 'bg-[#1D63ED] border-[#1D63ED] text-white'
                                    : 'bg-white border-[#DCE7F5] text-[#4A6182]'
                                }`}
                              >
                                {st.fullName || st.username}
                              </button>
                            );
                          })
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Preparation Schedule */}
            <div className="lg:col-span-7 space-y-6">
              <form
                onSubmit={handleCreateSchedule}
                className="bg-white border border-[#DCE7F5] rounded-2xl p-6 space-y-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-base font-bold text-[#0F1F3D] flex items-center gap-2">
                    <CalendarPlus className="w-5 h-5 text-[#1D63ED]" />
                    Hazırlıq cədvəli əlavə et
                  </h3>
                  {schDuration && (
                    <span className="text-xs font-mono text-[#1D63ED] tabular-nums">
                      Müddət: {schDuration} dəq (bitiş avtomatik)
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <select
                    value={activeSchGroupId}
                    onChange={(e) => setSchGroupId(e.target.value)}
                    className="px-3.5 py-2.5 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] text-sm"
                  >
                    {data.groups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={schDay}
                    onChange={(e) => setSchDay(e.target.value)}
                    className="px-3.5 py-2.5 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] text-sm"
                  >
                    {DAYS_OF_WEEK.map((d) => (
                      <option key={d} value={d}>
                        {formatDayLabel(d, dayMode)}
                      </option>
                    ))}
                  </select>
                  <div>
                    <label className="block text-[11px] font-medium text-[#647B9E] mb-1">
                      Başlanğıc vaxtı
                    </label>
                    <input
                      type="time"
                      required
                      value={schStart}
                      onChange={(e) => setSchStart(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] text-sm font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#647B9E] mb-1">
                      Bitiş vaxtı {schDuration ? '(avtomatik)' : ''}
                    </label>
                    <input
                      type="time"
                      required
                      disabled={Boolean(schDuration)}
                      value={schEffectiveEnd}
                      onChange={(e) => setSchEnd(e.target.value)}
                      className={`w-full px-3.5 py-2.5 rounded-xl border text-sm font-mono tabular-nums ${
                        schDuration
                          ? 'bg-slate-100 border-slate-200 text-slate-500 cursor-not-allowed'
                          : 'bg-[#FBFDFF] border-[#CEDCEE]'
                      }`}
                    />
                  </div>
                  <input
                    type="text"
                    value={schTopic}
                    onChange={(e) => setSchTopic(e.target.value)}
                    placeholder="Mövzu"
                    className="px-3.5 py-2.5 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] text-sm"
                  />
                  <input
                    type="text"
                    value={schRoom}
                    onChange={(e) => setSchRoom(e.target.value)}
                    placeholder="Otaq / Qeyd"
                    className="px-3.5 py-2.5 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] text-sm"
                  />
                </div>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl bg-[#1D63ED] hover:bg-[#1650C4] text-white text-sm font-semibold cursor-pointer"
                >
                  Cədvələ əlavə et
                </button>
              </form>

              <div className="bg-white border border-[#DCE7F5] rounded-2xl overflow-hidden">
                <div className="px-6 py-4 border-b border-[#E6EFFA] flex items-center justify-between gap-2">
                  <h3 className="text-base font-bold text-[#0F1F3D]">Hazırlıq cədvəli</h3>
                  <span className="text-xs text-[#647B9E]">
                    Format: {dayMode === 'numbers' ? '1-ci gün, 2-ci gün...' : 'Həftə adları'}
                  </span>
                </div>
                <div className="divide-y divide-[#EDF3FB]">
                  {data.schedules.map((s) => {
                    const grp = data.groups.find((g) => g.id === s.groupId);
                    return (
                      <div key={s.id} className="px-6 py-4 flex items-center justify-between gap-4">
                        <div>
                          <div className="text-sm font-bold text-[#0F1F3D] flex flex-wrap items-center gap-2">
                            <span>
                              {formatDayLabel(s.dayOfWeek, dayMode)} ·{' '}
                              <span className="font-mono text-[#1D63ED] tabular-nums">
                                {s.startTime}–{s.endTime}
                              </span>
                            </span>
                            {s.isExtra && (
                              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-[#FEF3C7] text-[#92400E] border border-[#FDE68A]">
                                Əlavə hazırlıq
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-[#556C8F] mt-0.5">
                            {grp?.name || 'Ümumi'}
                            {s.topic ? ` · ${s.topic}` : ''}
                            {s.room ? ` · ${s.room}` : ''}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteSchedule(s.id)}
                          className="p-2 text-[#B91C1C] hover:bg-[#FEF2F2] rounded-lg cursor-pointer"
                          title="Sil"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== EXAMS SECTION ==================== */}
      {section === 'exams' && (
        <div className="space-y-6">
          <form
            onSubmit={handleCreateExam}
            className="bg-white border border-[#DCE7F5] rounded-2xl p-6 space-y-5"
          >
            <div>
              <h3 className="text-lg font-bold text-[#0F1F3D] flex items-center gap-2">
                <ClipboardList className="w-5 h-5 text-[#1D63ED]" />
                Yeni sınaq yarat və nəticələri qeyd et
              </h3>
              <p className="text-xs text-[#647B9E] mt-0.5">
                Sınaq adı, qrup və sual sayı mütləqdir.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#556C8F] mb-1">Sınaq adı *</label>
                <input
                  type="text"
                  required
                  value={examTitle}
                  onChange={(e) => setExamTitle(e.target.value)}
                  placeholder="Məs: Sınaq 1 — Cəbr"
                  className="w-full px-4 py-2.5 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#556C8F] mb-1">Qrup *</label>
                <select
                  required
                  value={examGroupId}
                  onChange={(e) => setExamGroupId(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] text-sm"
                >
                  {data.groups.map((g) => (
                    <option key={g.id} value={g.id}>{g.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#556C8F] mb-1">Sual sayı *</label>
                <input
                  type="number"
                  required
                  min={1}
                  max={500}
                  value={examTotal}
                  onChange={(e) => setExamTotal(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] text-sm font-mono tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#556C8F] mb-1">Paylaşım növü</label>
                <select
                  value={examShareMode}
                  onChange={(e) => setExamShareMode(e.target.value as ExamShareMode)}
                  className="w-full px-4 py-2.5 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] text-sm"
                >
                  <option value="individual">Hər kəsin nəticəsini özünə göndər</option>
                  <option value="all">Hamının nəticəsini hamıya göndər</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#556C8F] mb-1">Kimlər görsün?</label>
                <select
                  value={examAudience}
                  onChange={(e) => setExamAudience(e.target.value as ExamAudience)}
                  className="w-full px-4 py-2.5 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] text-sm"
                >
                  <option value="parent_and_student">Valideyn və şagirdə göndər</option>
                  <option value="parent_only">Yalnız valideynə göndər</option>
                </select>
              </div>
            </div>

            {/* Per-student score inputs */}
            <div className="border-t border-[#E6EFFA] pt-4">
              <div className="text-sm font-semibold text-[#0F1F3D] mb-3">
                Şagirdlərin nəticələri ({studentsForExam.length} şagird)
              </div>
              {studentsForExam.length === 0 ? (
                <p className="text-xs text-[#647B9E]">
                  Nəticə yazmaq üçün əvvəl &ldquo;İstifadəçilər&rdquo; bölməsindən şagird hesabı yaradın.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {studentsForExam.map((st) => {
                    const row = examScores[st.id] || { correct: '', scoreText: '', note: '' };
                    return (
                      <div key={st.id} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center p-3 rounded-xl bg-[#F8FBFF] border border-[#E6EFFA]">
                        <div className="sm:col-span-4 text-sm font-semibold text-[#0F1F3D]">
                          {st.fullName || st.username}
                        </div>
                        <input
                          type="number"
                          min={0}
                          max={Number(examTotal) || 500}
                          value={row.correct}
                          onChange={(e) =>
                            setExamScores((prev) => ({
                              ...prev,
                              [st.id]: { ...row, correct: e.target.value },
                            }))
                          }
                          placeholder={`Düzgün (0-${examTotal})`}
                          className="sm:col-span-3 px-3 py-2 rounded-lg border border-[#CEDCEE] bg-white text-xs font-mono tabular-nums"
                        />
                        <input
                          type="text"
                          value={row.scoreText}
                          onChange={(e) =>
                            setExamScores((prev) => ({
                              ...prev,
                              [st.id]: { ...row, scoreText: e.target.value },
                            }))
                          }
                          placeholder="Bal/Nəticə mətni"
                          className="sm:col-span-2 px-3 py-2 rounded-lg border border-[#CEDCEE] bg-white text-xs"
                        />
                        <input
                          type="text"
                          value={row.note}
                          onChange={(e) =>
                            setExamScores((prev) => ({
                              ...prev,
                              [st.id]: { ...row, note: e.target.value },
                            }))
                          }
                          placeholder="Qeyd"
                          className="sm:col-span-3 px-3 py-2 rounded-lg border border-[#CEDCEE] bg-white text-xs"
                        />
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <button
              type="submit"
              className="px-6 py-3 rounded-xl bg-[#1D63ED] hover:bg-[#1650C4] text-white text-sm font-semibold cursor-pointer"
            >
              Sınağı yarat və nəticələri göndər
            </button>
          </form>

          {/* Published exams list */}
          <div className="space-y-4">
            {data.exams.map((ex) => {
              const grp = data.groups.find((g) => g.id === ex.groupId);
              return (
                <div key={ex.id} className="bg-white border border-[#DCE7F5] rounded-2xl overflow-hidden">
                  <div className="px-6 py-4 border-b border-[#E6EFFA] flex items-center justify-between gap-4">
                    <div>
                      <h4 className="font-bold text-[#0F1F3D]">{ex.title}</h4>
                      <p className="text-xs text-[#556C8F] mt-0.5">
                        {grp?.name || 'Qrup'} · {ex.totalQuestions} sual ·{' '}
                        {ex.shareMode === 'all' ? 'Hamıya göndərilib' : 'Fərdi göndərilib'} ·{' '}
                        {ex.audience === 'parent_only' ? 'Yalnız valideyn' : 'Valideyn və şagird'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteExam(ex.id)}
                      className="p-2 text-[#B91C1C] hover:bg-[#FEF2F2] rounded-lg cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  {ex.results.length > 0 && (
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead className="bg-[#F8FBFF] text-xs text-[#556C8F]">
                          <tr>
                            <th className="text-left px-6 py-2.5 font-medium">Şagird</th>
                            <th className="text-right px-6 py-2.5 font-medium">Düzgün</th>
                            <th className="text-left px-6 py-2.5 font-medium">Nəticə</th>
                            <th className="text-left px-6 py-2.5 font-medium">Qeyd</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#EDF3FB]">
                          {ex.results.map((r) => (
                            <tr key={r.studentId}>
                              <td className="px-6 py-2.5 font-medium text-[#0F1F3D]">{r.studentName}</td>
                              <td className="px-6 py-2.5 text-right font-mono tabular-nums text-[#1D63ED]">
                                {r.correctCount}/{ex.totalQuestions}
                              </td>
                              <td className="px-6 py-2.5 text-[#385073]">{r.scoreText}</td>
                              <td className="px-6 py-2.5 text-[#647B9E]">{r.note || '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ==================== PAYMENTS & SETTINGS SECTION ==================== */}
      {section === 'payments' && (
        <div className="space-y-6">
          <form
            onSubmit={handleSaveSettings}
            className="bg-white border border-[#DCE7F5] rounded-2xl p-6 space-y-5"
          >
            <div>
              <h3 className="text-lg font-bold text-[#0F1F3D]">
                Ödəniş və əlaqə parametrləri
              </h3>
              <p className="text-xs text-[#647B9E] mt-0.5">
                m10 və kart nömrəsində boşluq, rəqəm və simvollardan istifadə edə bilərsiniz.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#556C8F] mb-1">
                  m10 nömrəsi
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={m10Number}
                    onChange={(e) => setM10Number(e.target.value)}
                    placeholder="60-579-65-91"
                    className="flex-1 px-4 py-2.5 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] font-mono text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => copyField('set_m10', m10Number)}
                    className="px-3 rounded-xl border border-[#CEDCEE] text-[#1D63ED] cursor-pointer"
                  >
                    {copiedId === 'set_m10' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#556C8F] mb-1">
                  Kart nömrəsi
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={cardNumber}
                    onChange={(e) => setCardNumber(e.target.value)}
                    placeholder="4169 7388 1234 5678"
                    className="flex-1 px-4 py-2.5 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] font-mono text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => copyField('set_card', cardNumber)}
                    className="px-3 rounded-xl border border-[#CEDCEE] text-[#1D63ED] cursor-pointer"
                  >
                    {copiedId === 'set_card' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#556C8F] mb-1">
                  Standart qiymət (AZN / ₼)
                </label>
                <input
                  type="number"
                  min={0}
                  value={standardPrice}
                  onChange={(e) => setStandardPrice(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] font-mono text-sm tabular-nums"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#556C8F] mb-1">
                  Hamı üçün ödəniş günü (hər ay)
                </label>
                <select
                  value={standardDueDay}
                  onChange={(e) => setStandardDueDay(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] font-mono text-sm tabular-nums"
                >
                  {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                    <option key={d} value={String(d)}>
                      Hər ayın {d}-i
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#556C8F] mb-1">
                  Gecikmə möhlət müddəti (avtomatik bağlanma)
                </label>
                <div className="flex gap-2">
                  <input
                    type="number"
                    min={0}
                    value={graceAmount}
                    onChange={(e) => setGraceAmount(e.target.value)}
                    className="w-28 px-4 py-2.5 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] font-mono text-sm tabular-nums"
                  />
                  <select
                    value={graceUnit}
                    onChange={(e) => setGraceUnit(e.target.value as GraceUnit)}
                    className="flex-1 px-3 py-2.5 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] text-sm"
                  >
                    {(Object.keys(GRACE_UNIT_LABELS) as GraceUnit[]).map((u) => (
                      <option key={u} value={u}>
                        {GRACE_UNIT_LABELS[u]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#556C8F] mb-1">
                    Əlaqə nömrəniz
                  </label>
                  <input
                    type="text"
                    value={teacherPhone}
                    onChange={(e) => setTeacherPhone(e.target.value)}
                    placeholder="60-579-65-91"
                    className="w-full px-4 py-2.5 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] font-mono text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#556C8F] mb-1">
                    WChat hesab adı
                  </label>
                  <input
                    type="text"
                    value={wchatHandle}
                    onChange={(e) => setWchatHandle(e.target.value)}
                    placeholder="MV_TOFİQ"
                    className="w-full px-4 py-2.5 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] font-mono text-sm"
                  />
                </div>
              </div>
            </div>

            <button
              type="submit"
              className="px-6 py-2.5 rounded-xl bg-[#1D63ED] hover:bg-[#1650C4] text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              Parametrləri yadda saxla
            </button>
          </form>

          {/* Payment submissions review list */}
          <div className="bg-white border border-[#DCE7F5] rounded-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-[#E6EFFA]">
              <h3 className="text-base font-bold text-[#0F1F3D]">Gələn ödəniş sorğuları</h3>
            </div>
            {data.payments.length === 0 ? (
              <div className="p-8 text-center text-sm text-[#647B9E]">
                Hələ ödəniş sorğusu yoxdur.
              </div>
            ) : (
              <div className="divide-y divide-[#EDF3FB]">
                {data.payments.map((p) => (
                  <div
                    key={p.id}
                    className="px-6 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
                  >
                    <div>
                      <div className="text-sm font-bold text-[#0F1F3D]">
                        {p.parentFullName} · Şagird: {p.studentFullName}
                      </div>
                      <div className="text-xs text-[#556C8F] mt-0.5 font-mono tabular-nums">
                        {p.method === 'm10' ? 'm10' : p.method === 'card' ? 'Kart' : 'Nağd'}
                        {p.lastFourDigits ? ` · Son 4 rəqəm: ${p.lastFourDigits}` : ''} · {p.amount} ₼ ·{' '}
                        {formatDateTimeAZ(p.createdAt)}
                      </div>
                      {p.note && <div className="text-xs text-[#647B9E] mt-1">{p.note}</div>}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {p.status === 'pending' ? (
                        <>
                          <button
                            type="button"
                            onClick={() => handleReviewPayment(p.id, 'approve')}
                            className="px-3.5 py-2 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Təsdiqlə
                          </button>
                          <button
                            type="button"
                            onClick={() => handleReviewPayment(p.id, 'reject')}
                            className="px-3.5 py-2 rounded-xl bg-[#FEF2F2] hover:bg-[#FEE2E2] border border-[#FECACA] text-[#B91C1C] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            Rədd et
                          </button>
                        </>
                      ) : (
                        <span
                          className={`text-xs font-semibold ${
                            p.status === 'approved' || p.status === 'marked_paid'
                              ? 'text-[#059669]'
                              : 'text-[#DC2626]'
                          }`}
                        >
                          {p.status === 'approved'
                            ? 'Təsdiqlənib'
                            : p.status === 'marked_paid'
                            ? 'Müəllimə qeyd edib'
                            : 'Rədd edilib'}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== EDIT USER MODAL ==================== */}
      {editingUser && (
        <div
          className="fixed inset-0 z-50 bg-[#0F1F3D]/55 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={closeEditUser}
        >
          <div
            className="bg-white border border-[#DCE7F5] rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-[#E6EFFA] flex items-center justify-between sticky top-0 bg-white z-10">
              <div>
                <h3 className="text-base font-bold text-[#0F1F3D] flex items-center gap-2">
                  <Pencil className="w-4 h-4 text-[#1D63ED]" />
                  Hesab məlumatlarını redaktə et
                </h3>
                <p className="text-xs text-[#647B9E] mt-0.5">@{editingUser.username}</p>
              </div>
              <button
                type="button"
                onClick={closeEditUser}
                className="p-1.5 rounded-lg text-[#647B9E] hover:bg-[#F0F5FC] hover:text-[#0F1F3D] cursor-pointer"
                title="Bağla"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEditUser} className="p-6 space-y-5">
              {editError && (
                <div className="p-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] text-xs font-medium">
                  {editError}
                </div>
              )}

              {/* Avatar editor */}
              <div className="flex flex-wrap items-center gap-4 pb-4 border-b border-[#EDF3FB]">
                <Avatar src={editAvatarPreview} name={editUsername || editingUser.username} size="lg" />
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-[#243B5E]">Profil şəkli</div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => editAvatarRef.current?.click()}
                      className="px-3 py-1.5 rounded-lg bg-[#EFF5FF] hover:bg-[#DCE9FD] text-[#1D63ED] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      Şəkil seç
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditResetAvatar(true);
                        setEditAvatarDataUrl(null);
                        setEditAvatarPreview(DEFAULT_AVATAR_URL);
                      }}
                      className="px-3 py-1.5 rounded-lg border border-[#CBD9EE] hover:border-[#1D63ED] text-[#4A6182] text-xs font-medium cursor-pointer"
                    >
                      Standart şəklə qaytar
                    </button>
                    <input
                      ref={editAvatarRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleEditAvatarPick}
                      className="hidden"
                    />
                  </div>
                </div>
              </div>

              {/* Core account fields */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#556C8F] mb-1">
                    Hesab adı (istifadəçi adı) *
                  </label>
                  <input
                    type="text"
                    required
                    value={editUsername}
                    onKeyDown={blockSpaceKey}
                    onChange={(e) => setEditUsername(e.target.value.replace(/\s+/g, ''))}
                    placeholder="Boşluqsuz"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] text-sm focus:outline-none focus:border-[#1D63ED]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#556C8F] mb-1">
                    Tam ad
                  </label>
                  <input
                    type="text"
                    value={editFullName}
                    onChange={(e) => setEditFullName(e.target.value)}
                    placeholder="Ad və soyad"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] text-sm focus:outline-none focus:border-[#1D63ED]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#556C8F] mb-1">
                    Hesab növü *
                  </label>
                  <select
                    value={editRole}
                    onChange={(e) => setEditRole(e.target.value as 'parent' | 'student')}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] text-sm focus:outline-none focus:border-[#1D63ED]"
                  >
                    <option value="parent">Valideyn hesabı</option>
                    <option value="student">Şagird hesabı</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#556C8F] mb-1">
                    Yeni şifrə (boş qalarsa dəyişmir)
                  </label>
                  <input
                    type="text"
                    value={editPassword}
                    onKeyDown={blockSpaceKey}
                    onChange={(e) => setEditPassword(e.target.value.replace(/\s+/g, ''))}
                    placeholder="Dəyişmək üçün yazın"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] text-sm focus:outline-none focus:border-[#1D63ED]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#556C8F] mb-1">
                    Gmail ünvanı (istəyə bağlı)
                  </label>
                  <input
                    type="email"
                    value={editEmail}
                    onKeyDown={blockSpaceKey}
                    onChange={(e) => setEditEmail(stripSpaces(e.target.value))}
                    placeholder="Boş saxlanıla bilər"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] text-sm focus:outline-none focus:border-[#1D63ED]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#556C8F] mb-1">
                    Telefon nömrəsi (istəyə bağlı)
                  </label>
                  <input
                    type="tel"
                    value={editPhone}
                    onKeyDown={blockSpaceKey}
                    onChange={(e) => setEditPhone(formatPhoneAZ(e.target.value))}
                    placeholder="xx-xxx-xx-xx"
                    maxLength={12}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] font-mono tabular-nums text-sm focus:outline-none focus:border-[#1D63ED]"
                  />
                </div>
              </div>

              {/* First login toggle */}
              <label className="flex items-center gap-2.5 p-3 rounded-xl bg-[#F8FBFF] border border-[#E6EFFA] cursor-pointer">
                <input
                  type="checkbox"
                  checked={editFirstLogin}
                  onChange={(e) => setEditFirstLogin(e.target.checked)}
                  className="w-4 h-4 accent-[#1D63ED]"
                />
                <span className="text-xs font-medium text-[#243B5E]">
                  1 dəfəlik ilk giriş haqqı aktiv olsun (ad və şifrə ilə giriş)
                </span>
              </label>

              {/* Parent-specific settings */}
              {editRole === 'parent' && (
                <div className="space-y-4 pt-3 border-t border-[#EDF3FB]">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-[#556C8F] mb-1">
                        Fərdi qiymət (₼) — boş = standart ({data.settings.standardPrice} ₼)
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={editCustomPrice}
                        onChange={(e) => setEditCustomPrice(e.target.value)}
                        placeholder={String(data.settings.standardPrice)}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] font-mono tabular-nums text-sm focus:outline-none focus:border-[#1D63ED]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#556C8F] mb-1">
                        Fərdi ödəniş günü (hər ay)
                      </label>
                      <select
                        value={editCustomDueDay}
                        onChange={(e) => setEditCustomDueDay(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] font-mono tabular-nums text-sm focus:outline-none focus:border-[#1D63ED]"
                      >
                        <option value="">Standart (hər ayın {data.settings.standardDueDay}-i)</option>
                        {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                          <option key={d} value={String(d)}>
                            Hər ayın {d}-i
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {students.filter((s) => s.id !== editingUser.id).length > 0 && (
                    <div>
                      <div className="text-xs font-medium text-[#556C8F] mb-2">
                        Bağlı şagirdlər (maksimum 3)
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {students
                          .filter((s) => s.id !== editingUser.id)
                          .map((st) => {
                            const selected = editLinkedStudentIds.includes(st.id);
                            const disabled = !selected && editLinkedStudentIds.length >= 3;
                            return (
                              <button
                                key={st.id}
                                type="button"
                                disabled={disabled}
                                onClick={() =>
                                  setEditLinkedStudentIds((prev) =>
                                    prev.includes(st.id)
                                      ? prev.filter((id) => id !== st.id)
                                      : prev.length < 3
                                      ? [...prev, st.id]
                                      : prev
                                  )
                                }
                                className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                                  selected
                                    ? 'bg-[#1D63ED] border-[#1D63ED] text-white'
                                    : 'bg-[#F8FBFF] border-[#DCE7F5] text-[#385073]'
                                }`}
                              >
                                {st.fullName || st.username}
                              </button>
                            );
                          })}
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-[#EDF3FB]">
                <button
                  type="button"
                  onClick={closeEditUser}
                  className="px-4 py-2.5 rounded-xl border border-[#CBD9EE] hover:border-[#94A9C9] text-sm font-medium text-[#385073] cursor-pointer"
                >
                  Ləğv et
                </button>
                <button
                  type="submit"
                  disabled={editSaving}
                  className="px-5 py-2.5 rounded-xl bg-[#1D63ED] hover:bg-[#1650C4] disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  {editSaving ? 'Saxlanılır...' : 'Yadda saxla'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
