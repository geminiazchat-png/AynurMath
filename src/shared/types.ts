export type UserRole = 'teacher' | 'parent' | 'student';
export type LoginPortal = 'parent' | 'student';

export type GraceUnit =
  | 'salise'
  | 'saniye'
  | 'deqiqe'
  | 'saat'
  | 'gun'
  | 'hefte'
  | 'ay'
  | 'il'
  | 'esr'
  | 'minillik';

export const GRACE_UNIT_LABELS: Record<GraceUnit, string> = {
  salise: 'Salisə (1/60 san)',
  saniye: 'Saniyə',
  deqiqe: 'Dəqiqə',
  saat: 'Saat',
  gun: 'Gün',
  hefte: 'Həftə',
  ay: 'Ay',
  il: 'İl',
  esr: 'Əsr (100 il)',
  minillik: 'Minillik (1000 il)',
};

export const GRACE_UNIT_MS: Record<GraceUnit, number> = {
  salise: 1000 / 60,
  saniye: 1000,
  deqiqe: 60 * 1000,
  saat: 60 * 60 * 1000,
  gun: 24 * 60 * 60 * 1000,
  hefte: 7 * 24 * 60 * 60 * 1000,
  ay: 30 * 24 * 60 * 60 * 1000,
  il: 365 * 24 * 60 * 60 * 1000,
  esr: 100 * 365 * 24 * 60 * 60 * 1000,
  minillik: 1000 * 365 * 24 * 60 * 60 * 1000,
};

export function gracePeriodToMs(amount: number, unit: GraceUnit): number {
  const safeAmount = Math.max(0, Number.isFinite(amount) ? amount : 0);
  const unitMs = GRACE_UNIT_MS[unit] ?? GRACE_UNIT_MS.gun;
  return safeAmount * unitMs;
}

export interface OnboardingState {
  completed: boolean;
  usernameChanged: boolean;
  emailAdded: boolean;
  phoneAdded: boolean;
  passwordChanged: boolean;
}

export const DEFAULT_AVATAR_URL = '/assets/aistudio/image_b5ffa73d_afc500d2.jpg';

export interface PublicUser {
  id: string;
  role: UserRole;
  username: string;
  fullName: string;
  email: string;
  phone: string;
  avatarUrl: string;
  firstLoginAvailable: boolean; // one-time username+password login right, permanently consumed after 1 use
  linkedStudentIds: string[]; // for parents (max 3)
  linkedParentIds: string[];  // for students
  groupIds: string[];
  onboarding: OnboardingState;
  isLocked: boolean;
  lockReason: string;
  lockedAt: string | null;
  // Payment settings per parent
  customPrice: number | null;
  customDueDay: number | null; // 1..31 (recurring every month)
  customDueDate: string | null; // YYYY-MM-DD (legacy fallback)
  paymentStatus: 'paid' | 'pending' | 'due' | 'overdue' | 'none';
  lastPaidAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type DayLabelMode = 'names' | 'numbers';

export interface AppSettings {
  m10Number: string;
  cardNumber: string;
  teacherPhone: string;
  wchatHandle: string;
  standardPrice: number; // AZN
  standardDueDay: number; // 1..31 (recurring every month)
  standardDueDate: string; // computed current-month YYYY-MM-DD
  graceAmount: number;
  graceUnit: GraceUnit;
  dayLabelMode: DayLabelMode;
  standardLessonDurationMin: number | null; // null = manual start/end per lesson
  firstLoginResetVersion: number;
  updatedAt: string;
}

export interface StudyGroup {
  id: string;
  name: string;
  description: string;
  studentIds: string[];
  durationMinutes: number | null; // optional override per group
  createdAt: string;
}

export interface ScheduleEntry {
  id: string;
  groupId: string;
  dayOfWeek: string; // canonical key e.g. 'Bazar ertəsi'
  startTime: string; // HH:MM
  endTime: string;   // HH:MM
  topic: string;
  room: string;
  isExtra: boolean;
  studentIds: string[];
  createdAt: string;
}

export type ExamShareMode = 'all' | 'individual';
export type ExamAudience = 'parent_only' | 'parent_and_student';

export interface ExamResultEntry {
  studentId: string;
  studentName: string;
  correctCount: number;
  scoreText: string;
  note: string;
}

export interface ExamRecord {
  id: string;
  title: string;
  groupId: string;
  totalQuestions: number;
  shareMode: ExamShareMode;
  audience: ExamAudience;
  results: ExamResultEntry[];
  createdAt: string;
  publishedAt: string | null;
}

export type PaymentMethod = 'm10' | 'card' | 'cash';
export type PaymentSubmissionStatus = 'pending' | 'approved' | 'rejected' | 'marked_paid';

export interface PaymentSubmission {
  id: string;
  parentId: string;
  parentUsername: string;
  parentFullName: string;
  studentFullName: string;
  method: PaymentMethod;
  amount: number;
  lastFourDigits: string; // required for m10 & card
  status: PaymentSubmissionStatus;
  note: string;
  createdAt: string;
  reviewedAt: string | null;
}

export interface AppNotification {
  id: string;
  userId: string;
  title: string;
  body: string;
  type: 'payment_due' | 'payment_approved' | 'payment_rejected' | 'account_locked' | 'exam' | 'schedule' | 'message' | 'system';
  read: boolean;
  createdAt: string;
}

export type MessageKind = 'text' | 'sticker' | 'voice';

export interface ChatMessage {
  id: string;
  conversationUserId: string; // always the parent or student userId chatting with teacher
  senderId: string;
  senderRole: UserRole;
  senderName: string;
  kind: MessageKind;
  text: string;
  stickerId: string | null;
  audioUrl: string | null;
  audioDurationSec: number | null;
  readByTeacher: boolean;
  readByUser: boolean;
  createdAt: string;
}

export interface TeacherContactInfo {
  id: string;
  username: string;
  avatarUrl: string;
  phone: string;
  wchatHandle: string;
  m10Number: string;
  cardNumber: string;
}

export interface BootstrapPayload {
  user: PublicUser;
  teacher: TeacherContactInfo;
  settings: AppSettings;
  users: PublicUser[]; // teacher: all users; parent: linked children + self; student: self + linked parents
  groups: StudyGroup[];
  schedules: ScheduleEntry[];
  exams: ExamRecord[];
  payments: PaymentSubmission[];
  notifications: AppNotification[];
  messages: ChatMessage[];
  paymentSummary: {
    amount: number;
    dueDay: number;
    dueDate: string;
    graceEndsAt: string;
    status: 'paid' | 'pending' | 'due' | 'overdue';
    isDueNow: boolean;
    isOverdue: boolean;
    remainingMs: number;
  } | null;
}

export interface StickerItem {
  id: string;
  label: string;
  accent: string;
  symbol: string;
}

export const STICKERS: StickerItem[] = [
  { id: 's_salam', label: 'Salam!', accent: '#1D63ED', symbol: 'π' },
  { id: 's_ela', label: 'Əla!', accent: '#059669', symbol: '100%' },
  { id: 's_aferin', label: 'Afərin!', accent: '#0284C7', symbol: 'A+' },
  { id: 's_tesekkur', label: 'Təşəkkür!', accent: '#2563EB', symbol: '∑' },
  { id: 's_sual', label: 'Sualım var', accent: '#D97706', symbol: '?' },
  { id: 's_hazir', label: 'Hazıram!', accent: '#0F4C81', symbol: '√' },
  { id: 's_ok', label: 'Anladım', accent: '#0B57D0', symbol: 'OK' },
  { id: 's_ugur', label: 'Uğurlar!', accent: '#1E40AF', symbol: '∞' },
];

export const DAYS_OF_WEEK = [
  'Bazar ertəsi',
  'Çərşənbə axşamı',
  'Çərşənbə',
  'Cümə axşamı',
  'Cümə',
  'Şənbə',
  'Bazar',
];

export const DAYS_OF_WEEK_NUMBERS: Record<string, string> = {
  'Bazar ertəsi': '1-ci gün',
  'Çərşənbə axşamı': '2-ci gün',
  'Çərşənbə': '3-cü gün',
  'Cümə axşamı': '4-cü gün',
  'Cümə': '5-ci gün',
  'Şənbə': '6-cı gün',
  'Bazar': '7-ci gün',
};

export function formatDayLabel(dayKey: string, mode: DayLabelMode = 'names'): string {
  if (mode === 'numbers') {
    if (DAYS_OF_WEEK_NUMBERS[dayKey]) return DAYS_OF_WEEK_NUMBERS[dayKey];
    return dayKey;
  }
  const reverse = Object.entries(DAYS_OF_WEEK_NUMBERS).find(([, num]) => num === dayKey);
  return reverse ? reverse[0] : dayKey;
}

export function computeEndTimeHHMM(startHHMM: string, durationMinutes: number): string {
  const m = startHHMM.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return startHHMM;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (!Number.isFinite(h) || !Number.isFinite(min) || !Number.isFinite(durationMinutes)) {
    return startHHMM;
  }
  const total = ((h * 60 + min + Math.round(durationMinutes)) % 1440 + 1440) % 1440;
  const outH = String(Math.floor(total / 60)).padStart(2, '0');
  const outM = String(total % 60).padStart(2, '0');
  return `${outH}:${outM}`;
}

/**
 * Formats phone digits strictly as xx-xxx-xx-xx (9 digits max, e.g. 60-579-65-91)
 */
export function formatPhoneAZ(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 9);
  const parts: string[] = [];
  if (digits.length > 0) parts.push(digits.slice(0, 2));
  if (digits.length > 2) parts.push(digits.slice(2, 5));
  if (digits.length > 5) parts.push(digits.slice(5, 7));
  if (digits.length > 7) parts.push(digits.slice(7, 9));
  return parts.join('-');
}

export function stripSpaces(value: string): string {
  return value.replace(/\s+/g, '');
}

export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export function isValidPhoneFormat(value: string): boolean {
  return /^\d{2}-\d{3}-\d{2}-\d{2}$/.test(value);
}
