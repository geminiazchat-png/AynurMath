import {
  computePaymentWindow,
  type BootstrapPayload,
  type DayLabelMode,
  type GroupMessageAudience,
  type LessonCompletionRecord,
  type LessonRating,
  type LoginPortal,
} from '../shared/types';
import { getSupabaseClient, supabase } from './supabase';
import {
  clearAllLessonCompletionsLocal,
  getStoredAutoReset,
  getStoredGroupParents,
  getStoredLessonCompletions,
  getStoredReferenceDay,
  getStoredStudentGrades,
  resolveDayLabelMode,
  setLessonStudentRatingLocal,
  setStoredAutoReset,
  setStoredDayLabelMode,
  setStoredGroupParents,
  setStoredReferenceDay,
  setStoredStudentGrade,
  toggleLessonCompletionLocal,
} from './teacherPrefs';

const SESSION_TOKEN_KEY = 'aynurmath_session_token';
const SYNC_CHANNEL_NAME = 'aynurmath_realtime_sync';

const EMAILJS_SERVICE_ID =
  (import.meta.env.VITE_EMAILJS_SERVICE_ID || '').trim() || 'service_znb210s';
const EMAILJS_TEMPLATE_ID =
  (import.meta.env.VITE_EMAILJS_TEMPLATE_ID || '').trim() || 'template_eq5cwcf';
const EMAILJS_PUBLIC_KEY = (import.meta.env.VITE_EMAILJS_PUBLIC_KEY || '').trim();

let memoryToken: string | null = readStoredToken();

function readStoredToken(): string | null {
  try {
    return window.localStorage.getItem(SESSION_TOKEN_KEY) || null;
  } catch {
    return null;
  }
}

export function getSessionToken(): string | null {
  if (!memoryToken) {
    memoryToken = readStoredToken();
  }
  return memoryToken;
}

export function setSessionToken(token: string | null): void {
  memoryToken = token;
  try {
    if (token) {
      window.localStorage.setItem(SESSION_TOKEN_KEY, token);
    } else {
      window.localStorage.removeItem(SESSION_TOKEN_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

function requireToken(): string {
  const token = getSessionToken();
  if (!token) {
    throw new Error('Giriş tələb olunur.');
  }
  return token;
}

function extractErrorMessage(err: unknown, fallback = 'Xəta baş verdi.'): string {
  if (!err) return fallback;
  if (typeof err === 'string') return err;
  if (typeof err === 'object' && 'message' in err && err.message) {
    const raw = String(err.message);
    if (raw.includes('Could not find the function')) {
      return 'Supabase SQL funksiyaları hələ yaradılmayıb. supabase/schema.sql faylını Supabase SQL Editor-da işə salın.';
    }
    return raw;
  }
  return fallback;
}

async function rpc<T>(fnName: string, params: Record<string, unknown> = {}): Promise<T> {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc(fnName, params);
  if (error) {
    const msg = extractErrorMessage(error);
    const wrapped = new Error(msg) as Error & { status?: number };
    wrapped.status = msg.includes('Sessiya') || msg.includes('Giriş tələb') ? 401 : 400;
    throw wrapped;
  }
  return data as T;
}

export function hydrateBootstrap(raw: BootstrapPayload): BootstrapPayload {
  const dayLabelMode = resolveDayLabelMode(raw.settings?.dayLabelMode);
  const localRef = getStoredReferenceDay();
  const localReset = getStoredAutoReset();
  const localGrades = getStoredStudentGrades();
  const localCompletionsMap = getStoredLessonCompletions();

  const serverCompletions = Array.isArray(raw.lessonCompletions) ? raw.lessonCompletions : [];
  const mergedCompletions: LessonCompletionRecord[] =
    serverCompletions.length > 0
      ? serverCompletions
      : Object.values(localCompletionsMap);

  const users = (raw.users || []).map((u) => ({
    ...u,
    classGrade: u.classGrade || localGrades[u.id] || '',
  }));

  const currentUser = raw.user
    ? { ...raw.user, classGrade: raw.user.classGrade || localGrades[raw.user.id] || '' }
    : raw.user;

  let paymentSummary = raw.paymentSummary;
  if (paymentSummary) {
    const win = computePaymentWindow(paymentSummary.dueDay, paymentSummary.status);
    paymentSummary = {
      ...paymentSummary,
      canPay: win.canPay,
      windowOpensAt: win.windowOpensDate,
      daysUntilDue: win.daysUntilDue,
    };
  }

  const localGroupParents = getStoredGroupParents();
  const groups = (raw.groups || []).map((g) => ({
    ...g,
    studentIds: Array.isArray(g.studentIds) ? g.studentIds : [],
    parentIds:
      Array.isArray(g.parentIds) && g.parentIds.length > 0
        ? g.parentIds
        : localGroupParents[g.id] || [],
  }));

  return {
    ...raw,
    user: currentUser,
    users,
    groups,
    settings: {
      ...raw.settings,
      dayLabelMode,
      referenceDayKey: raw.settings?.referenceDayKey || localRef?.dayKey || null,
      referenceDaySetAt: raw.settings?.referenceDaySetAt || localRef?.setAt || null,
      autoResetEnabled: raw.settings?.autoResetEnabled ?? localReset.enabled,
      autoResetDay: raw.settings?.autoResetDay || localReset.dayOfWeek,
      autoResetTime: raw.settings?.autoResetTime || localReset.timeHHMM,
    },
    lessonCompletions: mergedCompletions,
    paymentSummary,
  };
}

// --- Supabase Realtime broadcast helper (no private table leaks) ---
let syncChannel: ReturnType<NonNullable<typeof supabase>['channel']> | null = null;

export function notifyRealtimeSync(): void {
  try {
    if (!supabase) return;
    if (!syncChannel) {
      syncChannel = supabase.channel(SYNC_CHANNEL_NAME);
      syncChannel.subscribe();
    }
    void syncChannel.send({
      type: 'broadcast',
      event: 'state:changed',
      payload: { at: Date.now() },
    });
  } catch {
    // ignore transient realtime errors
  }
}

export function subscribeRealtimeSync(onChange: () => void): () => void {
  if (!supabase) return () => undefined;
  const ch = supabase
    .channel(`${SYNC_CHANNEL_NAME}_sub_${Math.random().toString(36).slice(2, 8)}`)
    .on('broadcast', { event: 'state:changed' }, () => {
      onChange();
    })
    .subscribe();
  return () => {
    void supabase?.removeChannel(ch);
  };
}

// --- Auth & Login state ---
export async function fetchLoginState(): Promise<{ firstLoginResetVersion: number }> {
  return rpc<{ firstLoginResetVersion: number }>('get_login_state');
}

export interface GmailCheckResponse {
  userId: string;
  username: string;
  fullName: string;
  avatarUrl: string;
  role: string;
  email: string;
}

export async function authGmailCheck(
  portal: LoginPortal,
  email: string,
  password: string
): Promise<GmailCheckResponse> {
  return rpc<GmailCheckResponse>('auth_gmail_check', {
    p_portal: portal,
    p_email: email,
    p_password: password,
  });
}

export interface SendOtpResult {
  userId: string;
  email: string;
  expiresAt: number;
  timeLabel: string;
  serviceId: string;
  templateId: string;
  emailSent: boolean;
  otpSendsUsed: number;
  otpSendsMax: number;
}

export async function authSendOtp(
  portal: LoginPortal,
  email: string,
  password: string,
  keepSignedIn = true
): Promise<SendOtpResult> {
  if (!EMAILJS_PUBLIC_KEY) {
    throw new Error(
      'OTP göndərmək üçün VITE_EMAILJS_PUBLIC_KEY dəyişəni əlavə edilməyib.'
    );
  }

  const created = await rpc<{
    userId: string;
    username: string;
    email: string;
    passcode: string;
    expiresAt: number;
    timeLabel: string;
    otpSendsUsed?: number;
    otpSendsMax?: number;
  }>('auth_create_otp', {
    p_portal: portal,
    p_email: email,
    p_password: password,
    p_keep_signed_in: keepSignedIn,
  });

  // Send OTP straight to user's Gmail via EmailJS REST API (never displayed on screen)
  const response = await fetch('https://api.emailjs.com/api/v1.0/email/send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(15000),
    body: JSON.stringify({
      service_id: EMAILJS_SERVICE_ID,
      template_id: EMAILJS_TEMPLATE_ID,
      user_id: EMAILJS_PUBLIC_KEY,
      template_params: {
        passcode: created.passcode,
        time: created.timeLabel,
        email: created.email,
        to_email: created.email,
        user_email: created.email,
        recipient_email: created.email,
        user_name: created.username,
        to_name: created.username,
      },
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(
      errText
        ? `OTP kodu Gmail ünvanına göndərilmədi: ${errText}`
        : `OTP kodu Gmail ünvanına göndərilmədi (${response.status}).`
    );
  }

  return {
    userId: created.userId,
    email: created.email,
    expiresAt: created.expiresAt,
    timeLabel: created.timeLabel,
    serviceId: EMAILJS_SERVICE_ID,
    templateId: EMAILJS_TEMPLATE_ID,
    emailSent: true,
    otpSendsUsed: created.otpSendsUsed ?? 1,
    otpSendsMax: created.otpSendsMax ?? 2,
  };
}

export interface AuthSessionResult {
  ok: boolean;
  token: string;
  keepSignedIn: boolean;
  bootstrap: BootstrapPayload;
}

export async function authVerifyOtp(
  portal: LoginPortal,
  userId: string,
  code: string,
  keepSignedIn = true
): Promise<AuthSessionResult> {
  const res = await rpc<AuthSessionResult>('auth_verify_otp', {
    p_portal: portal,
    p_user_id: userId,
    p_code: code,
    p_keep_signed_in: keepSignedIn,
  });
  setSessionToken(res.token);
  return res;
}

export async function authFirstLogin(
  portal: LoginPortal,
  username: string,
  password: string,
  keepSignedIn = true
): Promise<AuthSessionResult> {
  const res = await rpc<AuthSessionResult>('auth_first_login', {
    p_portal: portal,
    p_username: username,
    p_password: password,
    p_keep_signed_in: keepSignedIn,
  });
  setSessionToken(res.token);
  return { ...res, bootstrap: hydrateBootstrap(res.bootstrap) };
}

export async function authPhoneLogin(
  portal: LoginPortal,
  username: string,
  password: string,
  phone: string,
  keepSignedIn = true
): Promise<AuthSessionResult> {
  const res = await rpc<AuthSessionResult>('auth_phone_login', {
    p_portal: portal,
    p_username: username,
    p_password: password,
    p_phone: phone,
    p_keep_signed_in: keepSignedIn,
  });
  setSessionToken(res.token);
  return { ...res, bootstrap: hydrateBootstrap(res.bootstrap) };
}

export async function authLogout(): Promise<void> {
  const token = getSessionToken();
  if (token) {
    try {
      await rpc('auth_logout', { p_token: token });
    } catch {
      // ignore logout error
    }
  }
  setSessionToken(null);
}

// --- Core Bootstrap & Notifications ---
export async function fetchBootstrap(): Promise<BootstrapPayload> {
  const token = requireToken();
  const raw = await rpc<BootstrapPayload>('app_bootstrap', { p_token: token });
  return hydrateBootstrap(raw);
}

export async function markAllNotificationsRead(): Promise<{ ok: boolean; bootstrap: BootstrapPayload }> {
  const res = await rpc<{ ok: boolean; bootstrap: BootstrapPayload }>('app_mark_notifications_read', {
    p_token: requireToken(),
  });
  return { ...res, bootstrap: hydrateBootstrap(res.bootstrap) };
}

// --- Profile ---
export async function updateProfile(
  patch: Record<string, string>
): Promise<{ ok: boolean; bootstrap: BootstrapPayload }> {
  const res = await rpc<{ ok: boolean; bootstrap: BootstrapPayload }>('profile_update', {
    p_token: requireToken(),
    p_patch: patch,
  });
  notifyRealtimeSync();
  return res;
}

export async function uploadProfileAvatar(
  dataUrl: string
): Promise<{ ok: boolean; avatarUrl: string; bootstrap: BootstrapPayload }> {
  const res = await rpc<{ ok: boolean; avatarUrl: string; bootstrap: BootstrapPayload }>(
    'profile_set_avatar',
    {
      p_token: requireToken(),
      p_avatar_url: dataUrl,
    }
  );
  notifyRealtimeSync();
  return res;
}

// --- Parent <-> Student linking ---
export async function parentLinkStudent(
  username: string,
  password: string
): Promise<{ ok: boolean; bootstrap: BootstrapPayload }> {
  const res = await rpc<{ ok: boolean; bootstrap: BootstrapPayload }>('parent_link_student', {
    p_token: requireToken(),
    p_username: username,
    p_password: password,
  });
  notifyRealtimeSync();
  return res;
}

export async function parentUnlinkStudent(
  studentId: string
): Promise<{ ok: boolean; bootstrap: BootstrapPayload }> {
  const res = await rpc<{ ok: boolean; bootstrap: BootstrapPayload }>('parent_unlink_student', {
    p_token: requireToken(),
    p_student_id: studentId,
  });
  notifyRealtimeSync();
  return res;
}

// --- Payments (Parent) ---
export async function submitPayment(payload: {
  method: string;
  parentFullName: string;
  studentFullName: string;
  lastFourDigits: string;
  note: string;
}): Promise<{ ok: boolean; bootstrap: BootstrapPayload }> {
  const res = await rpc<{ ok: boolean; bootstrap: BootstrapPayload }>('payment_submit', {
    p_token: requireToken(),
    p_method: payload.method,
    p_parent_full_name: payload.parentFullName,
    p_student_full_name: payload.studentFullName,
    p_last_four: payload.lastFourDigits,
    p_note: payload.note,
  });
  notifyRealtimeSync();
  return res;
}

// --- Messages ---
export async function sendChatMessage(payload: {
  conversationUserId: string;
  kind: 'text' | 'sticker' | 'voice';
  text?: string;
  stickerId?: string;
  audioUrl?: string;
  audioDurationSec?: number;
}): Promise<{ ok: boolean; bootstrap: BootstrapPayload }> {
  const res = await rpc<{ ok: boolean; bootstrap: BootstrapPayload }>('message_send', {
    p_token: requireToken(),
    p_conversation_user_id: payload.conversationUserId,
    p_kind: payload.kind,
    p_text: payload.text || '',
    p_sticker_id: payload.stickerId || null,
    p_audio_url: payload.audioUrl || null,
    p_audio_duration_sec: payload.audioDurationSec ?? null,
  });
  notifyRealtimeSync();
  return res;
}

export async function markMessagesRead(conversationUserId: string): Promise<void> {
  await rpc('message_mark_read', {
    p_token: requireToken(),
    p_conversation_user_id: conversationUserId,
  });
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    if (blob.size > 2 * 1024 * 1024) {
      reject(new Error('Səsli mesaj çox böyükdür (maks. 2 MB).'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Səsli mesaj oxuna bilmədi.'));
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(blob);
  });
}

// --- Teacher (Admin) ---
export async function teacherCreateUser(
  payload: Record<string, unknown>
): Promise<{ ok: boolean; bootstrap: BootstrapPayload }> {
  const res = await rpc<{ ok: boolean; bootstrap: BootstrapPayload }>('teacher_create_user', {
    p_token: requireToken(),
    p_payload: payload,
  });
  if (typeof payload.classGrade === 'string' && payload.classGrade.trim()) {
    const match = res.bootstrap.users.find(
      (u) => u.username.toLowerCase() === String(payload.username || '').toLowerCase()
    );
    if (match) setStoredStudentGrade(match.id, payload.classGrade);
  }
  notifyRealtimeSync();
  return { ...res, bootstrap: hydrateBootstrap(res.bootstrap) };
}

export async function teacherUpdateUser(
  userId: string,
  payload: Record<string, unknown>
): Promise<{ ok: boolean; bootstrap: BootstrapPayload }> {
  if (typeof payload.classGrade === 'string') {
    setStoredStudentGrade(userId, payload.classGrade);
  }
  const res = await rpc<{ ok: boolean; bootstrap: BootstrapPayload }>('teacher_update_user', {
    p_token: requireToken(),
    p_user_id: userId,
    p_payload: payload,
  });
  notifyRealtimeSync();
  return { ...res, bootstrap: hydrateBootstrap(res.bootstrap) };
}

export async function teacherDeleteUser(
  userId: string
): Promise<{ ok: boolean; bootstrap: BootstrapPayload }> {
  const res = await rpc<{ ok: boolean; bootstrap: BootstrapPayload }>('teacher_delete_user', {
    p_token: requireToken(),
    p_user_id: userId,
  });
  notifyRealtimeSync();
  return res;
}

export async function teacherResetFirstLogin(
  userId: string
): Promise<{ ok: boolean; bootstrap: BootstrapPayload }> {
  const res = await rpc<{ ok: boolean; bootstrap: BootstrapPayload }>('teacher_reset_first_login', {
    p_token: requireToken(),
    p_user_id: userId,
  });
  notifyRealtimeSync();
  return res;
}

export async function teacherResetAllFirstLogin(): Promise<{ ok: boolean; bootstrap: BootstrapPayload }> {
  const res = await rpc<{ ok: boolean; bootstrap: BootstrapPayload }>('teacher_reset_all_first_login', {
    p_token: requireToken(),
  });
  notifyRealtimeSync();
  return res;
}

export async function teacherMarkPaid(
  userId: string
): Promise<{ ok: boolean; bootstrap: BootstrapPayload }> {
  const res = await rpc<{ ok: boolean; bootstrap: BootstrapPayload }>('teacher_mark_paid', {
    p_token: requireToken(),
    p_user_id: userId,
  });
  notifyRealtimeSync();
  return res;
}

export async function teacherCreateGroup(payload: {
  name: string;
  description: string;
  studentIds: string[];
  parentIds?: string[];
  durationMinutes?: number | null;
  initialLessons?: Array<{
    dayOfWeek: string;
    startTime: string;
    endTime: string;
    topic?: string;
    room?: string;
  }>;
}): Promise<{ ok: boolean; bootstrap: BootstrapPayload }> {
  const parentIds = payload.parentIds ?? [];
  let res: { ok: boolean; bootstrap: BootstrapPayload };
  try {
    res = await rpc<{ ok: boolean; bootstrap: BootstrapPayload }>('teacher_create_group', {
      p_token: requireToken(),
      p_name: payload.name,
      p_description: payload.description,
      p_student_ids: payload.studentIds,
      p_duration_minutes: payload.durationMinutes ?? null,
      p_initial_lessons: payload.initialLessons ?? [],
      p_parent_ids: parentIds,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('hələ yaradılmayıb') || msg.includes('schema.sql')) {
      res = await rpc<{ ok: boolean; bootstrap: BootstrapPayload }>('teacher_create_group', {
        p_token: requireToken(),
        p_name: payload.name,
        p_description: payload.description,
        p_student_ids: payload.studentIds,
        p_duration_minutes: payload.durationMinutes ?? null,
        p_initial_lessons: payload.initialLessons ?? [],
      });
    } else {
      throw err;
    }
  }
  if (parentIds.length > 0) {
    const created = [...(res.bootstrap.groups || [])]
      .reverse()
      .find((g) => g.name.trim().toLowerCase() === payload.name.trim().toLowerCase());
    if (created) {
      setStoredGroupParents(created.id, parentIds);
    }
  }
  notifyRealtimeSync();
  return { ...res, bootstrap: hydrateBootstrap(res.bootstrap) };
}

export async function teacherUpdateGroup(
  groupId: string,
  studentIds: string[] | null,
  opts?: {
    durationMinutes?: number | null;
    clearDuration?: boolean;
    name?: string;
    description?: string;
    parentIds?: string[] | null;
  }
): Promise<{ ok: boolean; bootstrap: BootstrapPayload }> {
  if (opts?.parentIds !== undefined && opts.parentIds !== null) {
    setStoredGroupParents(groupId, opts.parentIds);
  }
  let res: { ok: boolean; bootstrap: BootstrapPayload };
  try {
    res = await rpc<{ ok: boolean; bootstrap: BootstrapPayload }>('teacher_update_group', {
      p_token: requireToken(),
      p_group_id: groupId,
      p_student_ids: studentIds,
      p_duration_minutes: opts?.durationMinutes ?? null,
      p_clear_duration: Boolean(opts?.clearDuration),
      p_name: opts?.name ?? null,
      p_description: opts?.description ?? null,
      p_parent_ids: opts?.parentIds ?? null,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('hələ yaradılmayıb') || msg.includes('schema.sql')) {
      try {
        res = await rpc<{ ok: boolean; bootstrap: BootstrapPayload }>('teacher_update_group', {
          p_token: requireToken(),
          p_group_id: groupId,
          p_student_ids: studentIds,
          p_duration_minutes: opts?.durationMinutes ?? null,
          p_clear_duration: Boolean(opts?.clearDuration),
          p_name: opts?.name ?? null,
          p_description: opts?.description ?? null,
        });
      } catch {
        res = await rpc<{ ok: boolean; bootstrap: BootstrapPayload }>('teacher_update_group', {
          p_token: requireToken(),
          p_group_id: groupId,
          p_student_ids: studentIds,
          p_duration_minutes: opts?.durationMinutes ?? null,
          p_clear_duration: Boolean(opts?.clearDuration),
        });
      }
    } else {
      throw err;
    }
  }
  notifyRealtimeSync();
  return { ...res, bootstrap: hydrateBootstrap(res.bootstrap) };
}

export async function teacherSendGroupMessage(
  groupId: string,
  audience: GroupMessageAudience,
  text: string,
  currentBootstrap: BootstrapPayload
): Promise<{ ok: boolean; sentCount: number; bootstrap: BootstrapPayload }> {
  const cleaned = text.trim();
  if (!cleaned) {
    throw new Error('Mesaj mətni boş ola bilməz.');
  }
  try {
    const res = await rpc<{ ok: boolean; sentCount: number; bootstrap: BootstrapPayload }>(
      'teacher_send_group_message',
      {
        p_token: requireToken(),
        p_group_id: groupId,
        p_audience: audience,
        p_text: cleaned,
      }
    );
    notifyRealtimeSync();
    return { ...res, bootstrap: hydrateBootstrap(res.bootstrap) };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (!msg.includes('hələ yaradılmayıb') && !msg.includes('schema.sql')) {
      throw err;
    }
    // Fallback for older DB schema: send individual messages via message_send RPC
    const grp = currentBootstrap.groups.find((g) => g.id === groupId);
    if (!grp) throw new Error('Qrup tapılmadı.');
    const label =
      audience === 'students'
        ? 'Şagirdlər'
        : audience === 'parents'
        ? 'Valideynlər'
        : 'Şagirdlər və Valideynlər';
    const targetIds = Array.from(
      new Set([
        ...(audience === 'students' || audience === 'both' ? grp.studentIds : []),
        ...(audience === 'parents' || audience === 'both' ? grp.parentIds || [] : []),
      ])
    );
    if (targetIds.length === 0) {
      throw new Error('Seçilmiş bölmədə heç bir üzv yoxdur.');
    }
    let lastBootstrap = currentBootstrap;
    for (const uid of targetIds) {
      const sent = await sendChatMessage({
        conversationUserId: uid,
        kind: 'text',
        text: `[${grp.name} · ${label}] ${cleaned}`,
      });
      lastBootstrap = sent.bootstrap;
    }
    notifyRealtimeSync();
    return { ok: true, sentCount: targetIds.length, bootstrap: hydrateBootstrap(lastBootstrap) };
  }
}

export async function teacherDeleteGroup(
  groupId: string
): Promise<{ ok: boolean; bootstrap: BootstrapPayload }> {
  const res = await rpc<{ ok: boolean; bootstrap: BootstrapPayload }>('teacher_delete_group', {
    p_token: requireToken(),
    p_group_id: groupId,
  });
  notifyRealtimeSync();
  return { ...res, bootstrap: hydrateBootstrap(res.bootstrap) };
}

export async function teacherToggleLessonDone(
  scheduleId: string,
  completed: boolean,
  currentBootstrap: BootstrapPayload
): Promise<{ ok: boolean; bootstrap: BootstrapPayload }> {
  toggleLessonCompletionLocal(scheduleId, completed);
  try {
    const res = await rpc<{ ok: boolean; bootstrap: BootstrapPayload }>('teacher_toggle_lesson_done', {
      p_token: requireToken(),
      p_schedule_id: scheduleId,
      p_completed: completed,
    });
    notifyRealtimeSync();
    return { ...res, bootstrap: hydrateBootstrap(res.bootstrap) };
  } catch {
    return { ok: true, bootstrap: hydrateBootstrap(currentBootstrap) };
  }
}

export async function teacherRateLessonStudent(
  scheduleId: string,
  studentId: string,
  rating: LessonRating | null,
  currentBootstrap: BootstrapPayload
): Promise<{ ok: boolean; bootstrap: BootstrapPayload }> {
  setLessonStudentRatingLocal(scheduleId, studentId, rating);
  try {
    const res = await rpc<{ ok: boolean; bootstrap: BootstrapPayload }>('teacher_rate_lesson_student', {
      p_token: requireToken(),
      p_schedule_id: scheduleId,
      p_student_id: studentId,
      p_rating: rating || '',
    });
    notifyRealtimeSync();
    return { ...res, bootstrap: hydrateBootstrap(res.bootstrap) };
  } catch {
    return { ok: true, bootstrap: hydrateBootstrap(currentBootstrap) };
  }
}

export async function teacherResetLessons(
  clearRatings = true,
  currentBootstrap?: BootstrapPayload
): Promise<{ ok: boolean; bootstrap: BootstrapPayload }> {
  clearAllLessonCompletionsLocal();
  try {
    const res = await rpc<{ ok: boolean; bootstrap: BootstrapPayload }>('teacher_reset_lessons', {
      p_token: requireToken(),
      p_clear_ratings: clearRatings,
    });
    notifyRealtimeSync();
    return { ...res, bootstrap: hydrateBootstrap(res.bootstrap) };
  } catch (err) {
    if (currentBootstrap) {
      return { ok: true, bootstrap: hydrateBootstrap(currentBootstrap) };
    }
    throw err;
  }
}

export async function teacherSendWeeklyEvaluations(
  audience: 'parent_only' | 'parent_and_student'
): Promise<{ ok: boolean; sentCount: number; bootstrap: BootstrapPayload }> {
  const res = await rpc<{ ok: boolean; sentCount: number; bootstrap: BootstrapPayload }>(
    'teacher_send_weekly_evaluations',
    {
      p_token: requireToken(),
      p_audience: audience,
    }
  );
  notifyRealtimeSync();
  return { ...res, bootstrap: hydrateBootstrap(res.bootstrap) };
}

export async function teacherCreateSchedule(
  payload: Record<string, unknown>
): Promise<{ ok: boolean; bootstrap: BootstrapPayload }> {
  const res = await rpc<{ ok: boolean; bootstrap: BootstrapPayload }>('teacher_create_schedule', {
    p_token: requireToken(),
    p_payload: payload,
  });
  notifyRealtimeSync();
  return { ...res, bootstrap: hydrateBootstrap(res.bootstrap) };
}

export async function teacherDeleteSchedule(
  scheduleId: string
): Promise<{ ok: boolean; bootstrap: BootstrapPayload }> {
  const res = await rpc<{ ok: boolean; bootstrap: BootstrapPayload }>('teacher_delete_schedule', {
    p_token: requireToken(),
    p_schedule_id: scheduleId,
  });
  notifyRealtimeSync();
  return { ...res, bootstrap: hydrateBootstrap(res.bootstrap) };
}

export async function teacherCreateExam(
  payload: Record<string, unknown>
): Promise<{ ok: boolean; bootstrap: BootstrapPayload }> {
  const res = await rpc<{ ok: boolean; bootstrap: BootstrapPayload }>('teacher_create_exam', {
    p_token: requireToken(),
    p_payload: payload,
  });
  notifyRealtimeSync();
  return { ...res, bootstrap: hydrateBootstrap(res.bootstrap) };
}

export async function teacherDeleteExam(
  examId: string
): Promise<{ ok: boolean; bootstrap: BootstrapPayload }> {
  const res = await rpc<{ ok: boolean; bootstrap: BootstrapPayload }>('teacher_delete_exam', {
    p_token: requireToken(),
    p_exam_id: examId,
  });
  notifyRealtimeSync();
  return { ...res, bootstrap: hydrateBootstrap(res.bootstrap) };
}

export async function teacherUpdateSettings(
  payload: Record<string, unknown>,
  fallbackBootstrap?: BootstrapPayload
): Promise<{ ok: boolean; bootstrap: BootstrapPayload }> {
  // Immediately persist display/day/auto-reset preferences locally so UI updates instantaneously
  if (payload.dayLabelMode === 'names' || payload.dayLabelMode === 'numbers') {
    setStoredDayLabelMode(payload.dayLabelMode as DayLabelMode);
  }
  if (typeof payload.referenceDayKey === 'string' && payload.referenceDayKey) {
    setStoredReferenceDay(
      payload.referenceDayKey,
      typeof payload.referenceDaySetAt === 'string'
        ? payload.referenceDaySetAt
        : new Date().toISOString()
    );
  }
  if (
    'autoResetEnabled' in payload ||
    'autoResetDay' in payload ||
    'autoResetTime' in payload
  ) {
    const prev = getStoredAutoReset();
    setStoredAutoReset({
      enabled:
        typeof payload.autoResetEnabled === 'boolean' ? payload.autoResetEnabled : prev.enabled,
      dayOfWeek:
        typeof payload.autoResetDay === 'string' && payload.autoResetDay
          ? payload.autoResetDay
          : prev.dayOfWeek,
      timeHHMM:
        typeof payload.autoResetTime === 'string' && payload.autoResetTime
          ? payload.autoResetTime
          : prev.timeHHMM,
    });
  }

  try {
    const res = await rpc<{ ok: boolean; bootstrap: BootstrapPayload }>('teacher_update_settings', {
      p_token: requireToken(),
      p_payload: payload,
    });
    notifyRealtimeSync();
    return { ...res, bootstrap: hydrateBootstrap(res.bootstrap) };
  } catch (err) {
    if (fallbackBootstrap) {
      return { ok: true, bootstrap: hydrateBootstrap(fallbackBootstrap) };
    }
    throw err;
  }
}

export async function teacherReviewPayment(
  paymentId: string,
  decision: 'approve' | 'reject'
): Promise<{ ok: boolean; bootstrap: BootstrapPayload }> {
  const res = await rpc<{ ok: boolean; bootstrap: BootstrapPayload }>('teacher_review_payment', {
    p_token: requireToken(),
    p_payment_id: paymentId,
    p_decision: decision,
  });
  notifyRealtimeSync();
  return { ...res, bootstrap: hydrateBootstrap(res.bootstrap) };
}
