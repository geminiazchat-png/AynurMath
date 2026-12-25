import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  AppNotification,
  AppSettings,
  BootstrapPayload,
  ChatMessage,
  ExamRecord,
  GraceUnit,
  PaymentSubmission,
  PublicUser,
  ScheduleEntry,
  StudyGroup,
  TeacherContactInfo,
  UserRole,
} from '../src/shared/types.js';
import { DEFAULT_AVATAR_URL, gracePeriodToMs } from '../src/shared/types.js';

export interface StoredUser extends PublicUser {
  passwordSalt: string;
  passwordHash: string;
}

export interface StoredSession {
  tokenHash: string;
  userId: string;
  keepSignedIn: boolean;
  createdAt: string;
  expiresAt: string;
}

export interface StoredOtp {
  userId: string;
  email: string;
  codeHash: string;
  keepSignedIn: boolean;
  expiresAt: number;
  timeLabel: string;
  attempts: number;
}

export interface DatabaseSchema {
  users: StoredUser[];
  sessions: StoredSession[];
  settings: AppSettings;
  groups: StudyGroup[];
  schedules: ScheduleEntry[];
  exams: ExamRecord[];
  payments: PaymentSubmission[];
  notifications: AppNotification[];
  messages: ChatMessage[];
}

export const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const DB_PATH = path.join(DATA_DIR, 'db.json');

export function hashPassword(password: string, existingSalt?: string): { salt: string; hash: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

export function verifyPassword(password: string, salt: string, storedHash: string): boolean {
  const computed = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(storedHash, 'hex');
  if (computed.length !== expected.length) return false;
  return crypto.timingSafeEqual(computed, expected);
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function toPublicUser(u: StoredUser): PublicUser {
  const { passwordSalt: _s, passwordHash: _h, ...pub } = u;
  return pub;
}

export function currentMonthDueDateString(dueDay: number): { effectiveDay: number; dateStr: string } {
  const now = new Date();
  const year = now.getFullYear();
  const monthIdx = now.getMonth();
  const maxDayInMonth = new Date(year, monthIdx + 1, 0).getDate();
  const clampedDay = Math.max(1, Math.min(maxDayInMonth, Math.round(dueDay || 1)));
  const mm = String(monthIdx + 1).padStart(2, '0');
  const dd = String(clampedDay).padStart(2, '0');
  return { effectiveDay: clampedDay, dateStr: `${year}-${mm}-${dd}` };
}

function defaultDueDateString(dueDay: number): string {
  return currentMonthDueDateString(dueDay).dateStr;
}

function buildSeedDatabase(): DatabaseSchema {
  const nowIso = new Date().toISOString();
  const adminEmail = (process.env.INITIAL_ADMIN_EMAIL || 'tofiqahmedov667@gmail.com').trim().toLowerCase();
  const adminPass = process.env.INITIAL_ADMIN_PASSWORD || 'tofiq1234';
  const adminCreds = hashPassword(adminPass);

  const teacher: StoredUser = {
    id: 'user_teacher_aynur',
    role: 'teacher',
    username: 'Aynur',
    fullName: 'Aynur Müəllimə',
    email: adminEmail,
    phone: '60-579-65-91',
    avatarUrl: '/src/assets/images/avatar_aynur_teacher_1798122272401.jpg',
    firstLoginAvailable: false,
    linkedStudentIds: [],
    linkedParentIds: [],
    groupIds: [],
    onboarding: {
      completed: true,
      usernameChanged: true,
      emailAdded: true,
      phoneAdded: true,
      passwordChanged: true,
    },
    isLocked: false,
    lockReason: '',
    lockedAt: null,
    customPrice: null,
    customDueDay: null,
    customDueDate: null,
    paymentStatus: 'none',
    lastPaidAt: null,
    createdAt: nowIso,
    updatedAt: nowIso,
    passwordSalt: adminCreds.salt,
    passwordHash: adminCreds.hash,
  };

  const settings: AppSettings = {
    m10Number: '60-579-65-91',
    cardNumber: '4169 7388 1234 5678',
    teacherPhone: '60-579-65-91',
    wchatHandle: 'MV_TOFİQ',
    standardPrice: 80,
    standardDueDay: 1,
    standardDueDate: defaultDueDateString(1),
    graceAmount: 3,
    graceUnit: 'gun',
    dayLabelMode: 'names',
    standardLessonDurationMin: null,
    firstLoginResetVersion: 1,
    updatedAt: nowIso,
  };

  const defaultGroupId = 'grp_9a';
  const groups: StudyGroup[] = [
    {
      id: defaultGroupId,
      name: '9-cu sinif Buraxılış',
      description: 'Həftədə 2 dəfə riyaziyyat hazırlığı və sınaqlar',
      studentIds: [],
      parentIds: [],
      durationMinutes: null,
      createdAt: nowIso,
    },
  ];

  const schedules: ScheduleEntry[] = [
    {
      id: 'sch_1',
      groupId: defaultGroupId,
      dayOfWeek: 'Bazar ertəsi',
      startTime: '15:00',
      endTime: '16:30',
      topic: 'Tənliklər və bərabərsizliklər',
      room: 'Əsas otaq',
      isExtra: false,
      studentIds: [],
      createdAt: nowIso,
    },
    {
      id: 'sch_2',
      groupId: defaultGroupId,
      dayOfWeek: 'Çərşənbə',
      startTime: '15:00',
      endTime: '16:30',
      topic: 'Funksiyalar və qrafiklər',
      room: 'Əsas otaq',
      isExtra: false,
      studentIds: [],
      createdAt: nowIso,
    },
    {
      id: 'sch_3',
      groupId: defaultGroupId,
      dayOfWeek: 'Cümə',
      startTime: '15:00',
      endTime: '16:30',
      topic: 'Həftəlik sınaq təhlili',
      room: 'Əsas otaq',
      isExtra: false,
      studentIds: [],
      createdAt: nowIso,
    },
  ];

  return {
    users: [teacher],
    sessions: [],
    settings,
    groups,
    schedules,
    exams: [],
    payments: [],
    notifications: [],
    messages: [],
  };
}

class DataStore {
  public db: DatabaseSchema;
  public otps: Map<string, StoredOtp> = new Map();

  constructor() {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
    if (fs.existsSync(DB_PATH)) {
      try {
        const raw = fs.readFileSync(DB_PATH, 'utf-8');
        const parsed = JSON.parse(raw) as DatabaseSchema;
        if (!Array.isArray(parsed.users) || parsed.users.length === 0) {
          this.db = buildSeedDatabase();
          this.save();
        } else {
          this.db = parsed;
          let migrated = false;
          for (const u of this.db.users) {
            if (typeof u.firstLoginAvailable !== 'boolean') {
              u.firstLoginAvailable = u.role !== 'teacher';
              migrated = true;
            }
            if (!u.avatarUrl) {
              u.avatarUrl = DEFAULT_AVATAR_URL;
              migrated = true;
            }
            if (u.customDueDay === undefined) {
              if (u.customDueDate && /^\d{4}-\d{2}-\d{2}$/.test(u.customDueDate)) {
                u.customDueDay = Number(u.customDueDate.slice(8, 10)) || null;
              } else {
                u.customDueDay = null;
              }
              migrated = true;
            }
          }
          if (typeof this.db.settings.firstLoginResetVersion !== 'number') {
            this.db.settings.firstLoginResetVersion = 1;
            migrated = true;
          }
          if (this.db.settings.dayLabelMode !== 'names' && this.db.settings.dayLabelMode !== 'numbers') {
            this.db.settings.dayLabelMode = 'names';
            migrated = true;
          }
          if (this.db.settings.standardLessonDurationMin === undefined) {
            this.db.settings.standardLessonDurationMin = null;
            migrated = true;
          }
          for (const g of this.db.groups) {
            if (g.durationMinutes === undefined) {
              g.durationMinutes = null;
              migrated = true;
            }
          }
          for (const s of this.db.schedules) {
            if (typeof s.isExtra !== 'boolean') {
              s.isExtra = false;
              migrated = true;
            }
          }
          if (migrated) this.save();
          this.cleanupExpiredSessions();
        }
      } catch {
        this.db = buildSeedDatabase();
        this.save();
      }
    } else {
      this.db = buildSeedDatabase();
      this.save();
    }
  }

  public save(): void {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmpPath = `${DB_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.db, null, 2), 'utf-8');
    fs.renameSync(tmpPath, DB_PATH);
  }

  public cleanupExpiredSessions(): void {
    const now = Date.now();
    const before = this.db.sessions.length;
    this.db.sessions = this.db.sessions.filter((s) => new Date(s.expiresAt).getTime() > now);
    if (this.db.sessions.length !== before) {
      this.save();
    }
  }

  public getTeacher(): StoredUser {
    const t = this.db.users.find((u) => u.role === 'teacher');
    if (!t) {
      throw new Error('Müəllimə hesabı tapılmadı');
    }
    return t;
  }

  public getTeacherContact(): TeacherContactInfo {
    const t = this.getTeacher();
    return {
      id: t.id,
      username: t.username,
      avatarUrl: t.avatarUrl,
      phone: this.db.settings.teacherPhone || t.phone,
      wchatHandle: this.db.settings.wchatHandle || 'MV_TOFİQ',
      m10Number: this.db.settings.m10Number || '60-579-65-91',
      cardNumber: this.db.settings.cardNumber || '',
    };
  }

  public createSession(userId: string, keepSignedIn: boolean): { token: string; expiresAt: string } {
    this.cleanupExpiredSessions();
    const token = crypto.randomBytes(32).toString('hex');
    const ttlMs = keepSignedIn ? 365 * 24 * 60 * 60 * 1000 : 12 * 60 * 60 * 1000;
    const expiresAt = new Date(Date.now() + ttlMs).toISOString();
    this.db.sessions.push({
      tokenHash: hashToken(token),
      userId,
      keepSignedIn,
      createdAt: new Date().toISOString(),
      expiresAt,
    });
    this.save();
    return { token, expiresAt };
  }

  public deleteSession(token: string): void {
    const tHash = hashToken(token);
    this.db.sessions = this.db.sessions.filter((s) => s.tokenHash !== tHash);
    this.save();
  }

  public findUserByToken(token: string | undefined | null): StoredUser | null {
    if (!token) return null;
    const tHash = hashToken(token);
    const session = this.db.sessions.find((s) => s.tokenHash === tHash);
    if (!session) return null;
    if (new Date(session.expiresAt).getTime() <= Date.now()) {
      this.db.sessions = this.db.sessions.filter((s) => s.tokenHash !== tHash);
      this.save();
      return null;
    }
    return this.db.users.find((u) => u.id === session.userId) || null;
  }

  public pushNotification(
    userId: string,
    title: string,
    body: string,
    type: AppNotification['type']
  ): AppNotification {
    const notif: AppNotification = {
      id: `ntf_${crypto.randomBytes(6).toString('hex')}`,
      userId,
      title,
      body,
      type,
      read: false,
      createdAt: new Date().toISOString(),
    };
    this.db.notifications.unshift(notif);
    if (this.db.notifications.length > 500) {
      this.db.notifications = this.db.notifications.slice(0, 500);
    }
    return notif;
  }

  public computeParentPaymentSummary(parent: StoredUser): BootstrapPayload['paymentSummary'] {
    if (parent.role !== 'parent') return null;
    const amount = parent.customPrice !== null && parent.customPrice !== undefined
      ? parent.customPrice
      : this.db.settings.standardPrice;

    const chosenDueDay =
      parent.customDueDay !== null && parent.customDueDay !== undefined
        ? parent.customDueDay
        : this.db.settings.standardDueDay || 1;
    const { effectiveDay, dateStr: dueDateStr } = currentMonthDueDateString(chosenDueDay);
    const dueStartMs = new Date(`${dueDateStr}T00:00:00`).getTime();
    const graceMs = gracePeriodToMs(this.db.settings.graceAmount, this.db.settings.graceUnit as GraceUnit);
    // Clamp safe JS Date range for extreme units like minillik/esr
    const maxSafeMs = 8.64e15 - 1000;
    const graceEndMs = Math.min(maxSafeMs, dueStartMs + graceMs);
    const nowMs = Date.now();

    const paidThisCycle = parent.lastPaidAt
      ? new Date(parent.lastPaidAt).getTime() >= dueStartMs
      : false;

    const hasPendingSubmission = this.db.payments.some(
      (p) => p.parentId === parent.id && p.status === 'pending'
    );

    const isDueNow = !paidThisCycle && nowMs >= dueStartMs;
    const isOverdue = !paidThisCycle && nowMs >= graceEndMs;
    const remainingMs = Math.max(0, graceEndMs - nowMs);

    return {
      amount,
      dueDay: chosenDueDay > 0 ? chosenDueDay : effectiveDay,
      dueDate: dueDateStr,
      graceEndsAt: new Date(graceEndMs).toISOString(),
      status: hasPendingSubmission && !paidThisCycle ? 'pending' : (paidThisCycle ? 'paid' : (isOverdue ? 'overdue' : (isDueNow ? 'due' : 'paid'))),
      isDueNow,
      isOverdue,
      remainingMs,
    };
  }

  /**
   * Automatically checks overdue parents and locks accounts once the grace period expires.
   * Returns newly locked parent user IDs and new due notifications created.
   */
  public evaluatePaymentLocks(): { lockedUserIds: string[]; newNotifications: AppNotification[] } {
    const lockedUserIds: string[] = [];
    const newNotifications: AppNotification[] = [];
    let dirty = false;

    for (const user of this.db.users) {
      if (user.role !== 'parent') continue;
      const summary = this.computeParentPaymentSummary(user);
      if (!summary) continue;

      const prevStatus = user.paymentStatus;
      if (summary.status !== prevStatus) {
        user.paymentStatus = summary.status;
        user.updatedAt = new Date().toISOString();
        dirty = true;
      }

      // Send payment due notification once per dueDate
      if (summary.isDueNow && summary.status === 'due') {
        const dueMarker = `${summary.dueDate}`;
        const alreadySent = this.db.notifications.some(
          (n) => n.userId === user.id && n.type === 'payment_due' && n.body.includes(dueMarker)
        );
        if (!alreadySent) {
          const ntf = this.pushNotification(
            user.id,
            'Ödəniş günü çatdı',
            `${dueMarker} tarixi üçün ${summary.amount} AZN ödəniş tələb olunur. Zəhmət olmasa vaxtında ödənişi tamamlayın.`,
            'payment_due'
          );
          newNotifications.push(ntf);
          dirty = true;
        }
      }

      // Auto-lock when overdue past grace period (unless manually paid or pending approval)
      if (summary.isOverdue && summary.status !== 'paid' && summary.status !== 'pending' && !user.isLocked) {
        user.isLocked = true;
        user.lockReason = `Ödəniş (${summary.amount} AZN) təyin edilən ${this.db.settings.graceAmount} ${this.db.settings.graceUnit} möhlət müddətində edilmədiyi üçün hesab müvəqqəti olaraq bağlandı.`;
        user.lockedAt = new Date().toISOString();
        user.updatedAt = user.lockedAt;
        lockedUserIds.push(user.id);
        const ntf = this.pushNotification(
          user.id,
          'Hesab müvəqqəti bağlandı',
          user.lockReason,
          'account_locked'
        );
        newNotifications.push(ntf);
        const teacher = this.getTeacher();
        const tNtf = this.pushNotification(
          teacher.id,
          'Avtomatik hesab kilidi',
          `${user.fullName || user.username} hesabı ödəniş gecikdiyinə görə avtomatik bağlandı.`,
          'account_locked'
        );
        newNotifications.push(tNtf);
        dirty = true;
      }
    }

    if (dirty) {
      this.save();
    }
    return { lockedUserIds, newNotifications };
  }

  public buildBootstrap(user: StoredUser): BootstrapPayload {
    const teacherContact = this.getTeacherContact();
    const pubUser = toPublicUser(user);

    let visibleUsers: PublicUser[] = [];
    let visibleGroups: StudyGroup[] = [];
    let visibleSchedules: ScheduleEntry[] = [];
    let visibleExams: ExamRecord[] = [];
    let visiblePayments: PaymentSubmission[] = [];
    let visibleMessages: ChatMessage[] = [];

    if (user.role === 'teacher') {
      visibleUsers = this.db.users.map(toPublicUser);
      visibleGroups = this.db.groups;
      visibleSchedules = this.db.schedules;
      visibleExams = this.db.exams;
      visiblePayments = this.db.payments;
      visibleMessages = this.db.messages;
    } else if (user.role === 'parent') {
      const childIds = new Set(user.linkedStudentIds);
      visibleUsers = this.db.users
        .filter((u) => u.id === user.id || childIds.has(u.id))
        .map(toPublicUser);
      visibleGroups = this.db.groups.filter((g) => g.studentIds.some((sid) => childIds.has(sid)));
      const gIds = new Set(visibleGroups.map((g) => g.id));
      visibleSchedules = this.db.schedules.filter(
        (s) => gIds.has(s.groupId) || s.studentIds.some((sid) => childIds.has(sid))
      );
      visibleExams = this.db.exams
        .filter((ex) => {
          if (ex.shareMode === 'all') return true;
          return ex.results.some((r) => childIds.has(r.studentId)) || gIds.has(ex.groupId);
        })
        .map((ex) => {
          if (ex.shareMode === 'all') return ex;
          return {
            ...ex,
            results: ex.results.filter((r) => childIds.has(r.studentId)),
          };
        });
      visiblePayments = this.db.payments.filter((p) => p.parentId === user.id);
      visibleMessages = this.db.messages.filter((m) => m.conversationUserId === user.id);
    } else {
      // Student role — NO payments visible!
      const parentIds = new Set(user.linkedParentIds);
      visibleUsers = this.db.users
        .filter((u) => u.id === user.id || parentIds.has(u.id))
        .map(toPublicUser);
      visibleGroups = this.db.groups.filter((g) => g.studentIds.includes(user.id));
      const gIds = new Set(visibleGroups.map((g) => g.id));
      visibleSchedules = this.db.schedules.filter(
        (s) => gIds.has(s.groupId) || s.studentIds.includes(user.id)
      );
      visibleExams = this.db.exams
        .filter((ex) => ex.audience === 'parent_and_student')
        .filter((ex) => {
          if (ex.shareMode === 'all') return true;
          return ex.results.some((r) => r.studentId === user.id);
        })
        .map((ex) => {
          if (ex.shareMode === 'all') return ex;
          return {
            ...ex,
            results: ex.results.filter((r) => r.studentId === user.id),
          };
        });
      visiblePayments = [];
      visibleMessages = this.db.messages.filter((m) => m.conversationUserId === user.id);
    }

    const visibleNotifications = this.db.notifications
      .filter((n) => n.userId === user.id)
      .slice(0, 80);

    return {
      user: pubUser,
      teacher: teacherContact,
      settings: this.db.settings,
      users: visibleUsers,
      groups: visibleGroups,
      schedules: visibleSchedules,
      exams: visibleExams,
      payments: visiblePayments,
      notifications: visibleNotifications,
      messages: visibleMessages,
      paymentSummary: this.computeParentPaymentSummary(user),
    };
  }
}

export const store = new DataStore();
export function generateId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}
export function isValidRole(role: string): role is UserRole {
  return role === 'teacher' || role === 'parent' || role === 'student';
}
