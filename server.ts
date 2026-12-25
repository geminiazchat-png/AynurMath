import 'dotenv/config';
import crypto from 'crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { WebSocket, WebSocketServer } from 'ws';
import {
  DEFAULT_AVATAR_URL,
  formatPhoneAZ,
  isValidEmail,
  isValidPhoneFormat,
  stripSpaces,
  type ExamAudience,
  type ExamResultEntry,
  type ExamShareMode,
  type GraceUnit,
  type LoginPortal,
  type MessageKind,
  type PaymentMethod,
  type UserRole,
} from './src/shared/types.js';
import {
  currentMonthDueDateString,
  generateId,
  hashPassword,
  hashToken,
  store,
  toPublicUser,
  UPLOADS_DIR,
  verifyPassword,
  type StoredUser,
} from './server/store.js';

const PORT = Number(process.env.PORT || 3000);
const COOKIE_NAME = 'aynurmath_session';

const EMAILJS_SERVICE_ID = process.env.EMAILJS_SERVICE_ID || 'service_znb210s';
const EMAILJS_TEMPLATE_ID = process.env.EMAILJS_TEMPLATE_ID || 'template_eq5cwcf';
const EMAILJS_PUBLIC_KEY = process.env.EMAILJS_PUBLIC_KEY || '';
const EMAILJS_PRIVATE_KEY = process.env.EMAILJS_PRIVATE_KEY || '';

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '6mb' }));

// Attach raw parser specifically for audio/image binary uploads
const rawAudioParser = express.raw({
  type: ['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav', 'application/octet-stream'],
  limit: '6mb',
});

// Simple cookie parser
function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    result[k] = decodeURIComponent(v);
  }
  return result;
}

function extractToken(req: Request | http.IncomingMessage): string | null {
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
    const t = auth.slice(7).trim();
    if (t) return t;
  }
  const cookies = parseCookies(req.headers.cookie);
  if (cookies[COOKIE_NAME]) return cookies[COOKIE_NAME];
  return null;
}

function setSessionCookie(res: Response, token: string, keepSignedIn: boolean): void {
  const maxAge = keepSignedIn ? 365 * 24 * 60 * 60 : undefined;
  const parts = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=None',
    'Secure',
    'Partitioned',
  ];
  if (maxAge !== undefined) {
    parts.push(`Max-Age=${maxAge}`);
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(res: Response): void {
  res.setHeader(
    'Set-Cookie',
    `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=None; Secure; Partitioned; Max-Age=0`
  );
}

// Express Request typing helper
interface AuthedRequest extends Request {
  user?: StoredUser;
  sessionToken?: string;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  store.evaluatePaymentLocks();
  const token = extractToken(req);
  const user = store.findUserByToken(token);
  if (!user || !token) {
    res.status(401).json({ error: 'Sessiya bitib və ya daxil olmamısınız.' });
    return;
  }
  req.user = user;
  req.sessionToken = token;
  next();
}

function requireTeacher(req: AuthedRequest, res: Response, next: NextFunction): void {
  requireAuth(req, res, () => {
    if (req.user?.role !== 'teacher') {
      res.status(403).json({ error: 'Bu əməliyyat yalnız müəllimə hesabı üçündür.' });
      return;
    }
    next();
  });
}

function requireUnlocked(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (req.user?.isLocked && req.user.role !== 'teacher') {
    res.status(423).json({ error: req.user.lockReason || 'Hesabınız müvəqqəti olaraq bağlanıb.' });
    return;
  }
  next();
}

// --- WebSocket Real-Time Hub ---
const httpServer = http.createServer(app);
const wss = new WebSocketServer({ server: httpServer, path: '/ws' });

interface WsClientMeta {
  ws: WebSocket;
  userId: string;
  role: UserRole;
}

const clients = new Set<WsClientMeta>();

function broadcastSync(targetUserIds?: string[]): void {
  for (const client of clients) {
    if (client.ws.readyState !== WebSocket.OPEN) continue;
    if (targetUserIds && !targetUserIds.includes(client.userId)) continue;
    const u = store.db.users.find((x) => x.id === client.userId);
    if (!u) continue;
    client.ws.send(
      JSON.stringify({
        event: 'state:sync',
        payload: store.buildBootstrap(u),
      })
    );
  }
}

function broadcastEvent(event: string, data: unknown, targetUserIds?: string[]): void {
  for (const client of clients) {
    if (client.ws.readyState !== WebSocket.OPEN) continue;
    if (targetUserIds && !targetUserIds.includes(client.userId)) continue;
    client.ws.send(JSON.stringify({ event, data }));
  }
}

function broadcastToTeacherAndUsers(userIds: string[]): void {
  const teacherId = store.getTeacher().id;
  const targets = Array.from(new Set([teacherId, ...userIds]));
  broadcastSync(targets);
}

wss.on('connection', (ws, req) => {
  const url = new URL(req.url || '/ws', `http://${req.headers.host || 'localhost'}`);
  const queryToken = url.searchParams.get('token');
  const token = queryToken || extractToken(req);
  const user = store.findUserByToken(token);
  if (!user) {
    ws.close(1008, 'Unauthorized');
    return;
  }
  const meta: WsClientMeta = { ws, userId: user.id, role: user.role };
  clients.add(meta);

  // Send immediate fresh snapshot
  store.evaluatePaymentLocks();
  ws.send(
    JSON.stringify({
      event: 'state:sync',
      payload: store.buildBootstrap(user),
    })
  );

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw.toString()) as { type?: string };
      if (msg.type === 'ping') {
        ws.send(JSON.stringify({ event: 'pong' }));
      }
    } catch {
      // ignore malformed messages
    }
  });

  ws.on('close', () => {
    clients.delete(meta);
  });
});

// Check automatic overdue payment locks every 1 second so sub-minute / second / salise timers fire live!
setInterval(() => {
  const res = store.evaluatePaymentLocks();
  if (res.lockedUserIds.length > 0 || res.newNotifications.length > 0) {
    const affected = new Set<string>([store.getTeacher().id, ...res.lockedUserIds]);
    for (const n of res.newNotifications) affected.add(n.userId);
    broadcastSync(Array.from(affected));
  }
}, 1000);

// --- Helper: Role check against LoginPortal ---
function validatePortalRole(user: StoredUser, portal: LoginPortal): string | null {
  if (portal === 'parent' && user.role === 'student') {
    return 'Bu hesab şagird hesabıdır! Zəhmət olmasa Şagird Girişindən daxil olun.';
  }
  if (portal === 'student' && (user.role === 'parent' || user.role === 'teacher')) {
    return 'Bu hesab valideyn hesabıdır! Zəhmət olmasa Valideyn Girişindən daxil olun.';
  }
  return null;
}

// --- Static Uploads Route (with strict path confinement) ---
app.get('/api/uploads/:filename', (req, res) => {
  const safeName = path.basename(req.params.filename);
  if (!/^[a-zA-Z0-9._-]+$/.test(safeName)) {
    res.status(400).json({ error: 'Yanlış fayl adı.' });
    return;
  }
  const resolved = path.resolve(UPLOADS_DIR, safeName);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'Fayl tapılmadı.' });
    return;
  }
  res.sendFile(resolved);
});

// --- Health & Auth Routes ---
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, emailjsConfigured: Boolean(EMAILJS_PUBLIC_KEY) });
});

app.get('/api/auth/login-state', (_req, res) => {
  res.json({
    firstLoginResetVersion: store.db.settings.firstLoginResetVersion || 1,
  });
});

app.get('/api/bootstrap', requireAuth, (req: AuthedRequest, res) => {
  res.json(store.buildBootstrap(req.user!));
});

// Step 1 of Gmail login: check email + password + portal role, return profile preview
app.post('/api/auth/gmail-check', (req, res) => {
  const portal: LoginPortal = req.body?.portal === 'student' ? 'student' : 'parent';
  const email = stripSpaces(String(req.body?.email || '')).toLowerCase();
  const password = String(req.body?.password || '');

  if (!email || !password) {
    res.status(400).json({ error: 'Gmail və şifrəni daxil edin.' });
    return;
  }

  const user = store.db.users.find((u) => u.email.toLowerCase() === email);
  if (!user) {
    res.status(401).json({ error: 'Bu Gmail ünvanı ilə hesab tapılmadı.' });
    return;
  }

  const roleError = validatePortalRole(user, portal);
  if (roleError) {
    res.status(403).json({ error: roleError });
    return;
  }

  if (!verifyPassword(password, user.passwordSalt, user.passwordHash)) {
    res.status(401).json({ error: 'Şifrə yanlışdır.' });
    return;
  }

  res.json({
    ok: true,
    userId: user.id,
    username: user.username,
    fullName: user.fullName,
    avatarUrl: user.avatarUrl,
    role: user.role,
    email: user.email,
  });
});

// Step 2 of Gmail login: generate 6-digit OTP and send via EmailJS (service_znb210s / template_eq5cwcf)
app.post('/api/auth/send-otp', async (req, res) => {
  const portal: LoginPortal = req.body?.portal === 'student' ? 'student' : 'parent';
  const email = stripSpaces(String(req.body?.email || '')).toLowerCase();
  const password = String(req.body?.password || '');
  const keepSignedIn = true;

  if (!email || !password) {
    res.status(400).json({ error: 'Gmail və şifrə mütləqdir.' });
    return;
  }

  const user = store.db.users.find((u) => u.email.toLowerCase() === email);
  if (!user) {
    res.status(401).json({ error: 'Bu Gmail ünvanı ilə hesab tapılmadı.' });
    return;
  }

  const roleError = validatePortalRole(user, portal);
  if (roleError) {
    res.status(403).json({ error: roleError });
    return;
  }

  if (!verifyPassword(password, user.passwordSalt, user.passwordHash)) {
    res.status(401).json({ error: 'Şifrə yanlışdır.' });
    return;
  }

  const serviceId = process.env.EMAILJS_SERVICE_ID || EMAILJS_SERVICE_ID;
  const templateId = process.env.EMAILJS_TEMPLATE_ID || EMAILJS_TEMPLATE_ID;
  const publicKey = (process.env.EMAILJS_PUBLIC_KEY || EMAILJS_PUBLIC_KEY).trim();
  const privateKey = (process.env.EMAILJS_PRIVATE_KEY || EMAILJS_PRIVATE_KEY).trim();

  if (!publicKey) {
    res.status(503).json({
      error:
        'Kodun birbaşa Gmail-ə göndərilməsi üçün Settings → Secrets bölməsinə EMAILJS_PUBLIC_KEY əlavə edilməlidir (service_znb210s / template_eq5cwcf).',
    });
    return;
  }

  const passcode = crypto.randomInt(100000, 1000000).toString();
  const expiresAt = Date.now() + 5 * 60 * 1000;
  const expiryDate = new Date(expiresAt);
  const bakuTimeLabel = new Intl.DateTimeFormat('az-AZ', {
    timeZone: 'Asia/Baku',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(expiryDate);

  try {
    const payload: Record<string, unknown> = {
      service_id: serviceId,
      template_id: templateId,
      user_id: publicKey,
      template_params: {
        to_email: user.email,
        email: user.email,
        user_email: user.email,
        recipient: user.email,
        reply_to: user.email,
        to_name: user.username,
        passcode,
        time: bakuTimeLabel,
      },
    };
    if (privateKey) {
      payload.accessToken = privateKey;
    }

    const ejRes = await fetch('https://api.emailjs.com/api/v1.0/email/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000),
    });

    if (!ejRes.ok) {
      const errText = (await ejRes.text().catch(() => '')).slice(0, 180);
      const isNonBrowserBlocked = errText.toLowerCase().includes('non-browser') || ejRes.status === 403;
      res.status(502).json({
        error: isNonBrowserBlocked
          ? 'EmailJS panelində (Account → Security) "Allow EmailJS API for non-browser applications" seçimini aktivləşdirin və ya EMAILJS_PRIVATE_KEY əlavə edin.'
          : `OTP kod Gmail-ə göndərilə bilmədi (EmailJS xətası ${ejRes.status}: ${errText || 'naməlum xəta'}).`,
      });
      return;
    }
  } catch (err) {
    res.status(502).json({
      error: `EmailJS bağlantı xətası: ${err instanceof Error ? err.message : 'naməlum xəta'}`,
    });
    return;
  }

  store.otps.set(user.id, {
    userId: user.id,
    email: user.email,
    codeHash: hashToken(`${user.id}:${passcode}`),
    keepSignedIn,
    expiresAt,
    timeLabel: bakuTimeLabel,
    attempts: 0,
  });

  res.json({
    ok: true,
    userId: user.id,
    email: user.email,
    expiresAt,
    timeLabel: bakuTimeLabel,
    serviceId,
    templateId,
    emailSent: true,
  });
});

// Step 3 of Gmail login: verify 6-digit OTP
app.post('/api/auth/verify-otp', (req, res) => {
  const userId = String(req.body?.userId || '');
  const code = String(req.body?.code || '').replace(/\D/g, '');
  const portal: LoginPortal = req.body?.portal === 'student' ? 'student' : 'parent';

  if (code.length !== 6) {
    res.status(400).json({ error: '6 rəqəmli OTP kodu tam daxil edin.' });
    return;
  }

  const record = store.otps.get(userId);
  if (!record) {
    res.status(400).json({ error: 'OTP kod tapılmadı. Yenidən kod göndərin.' });
    return;
  }

  if (Date.now() > record.expiresAt) {
    store.otps.delete(userId);
    res.status(400).json({ error: 'OTP kodun müddəti (5 dəqiqə) bitib. Yenidən göndərin.' });
    return;
  }

  record.attempts += 1;
  if (record.attempts > 5) {
    store.otps.delete(userId);
    res.status(429).json({ error: 'Çox sayda səhv cəhd. Yenidən OTP kod göndərin.' });
    return;
  }

  const expectedHash = hashToken(`${userId}:${code}`);
  if (expectedHash !== record.codeHash) {
    res.status(401).json({ error: 'Daxil edilən OTP kod yanlışdır.' });
    return;
  }

  const user = store.db.users.find((u) => u.id === userId);
  if (!user) {
    res.status(404).json({ error: 'İstifadəçi tapılmadı.' });
    return;
  }

  const roleError = validatePortalRole(user, portal);
  if (roleError) {
    res.status(403).json({ error: roleError });
    return;
  }

  store.otps.delete(userId);
  const keepSignedIn = true;
  const session = store.createSession(user.id, keepSignedIn);
  setSessionCookie(res, session.token, keepSignedIn);
  store.evaluatePaymentLocks();

  res.json({
    ok: true,
    token: session.token,
    keepSignedIn,
    bootstrap: store.buildBootstrap(user),
  });
});

// One-time first login: Hesab adı + Şifrə (consumed permanently after 1 successful login)
app.post('/api/auth/first-login', (req, res) => {
  const portal: LoginPortal = req.body?.portal === 'student' ? 'student' : 'parent';
  const username = stripSpaces(String(req.body?.username || ''));
  const password = String(req.body?.password || '');
  const keepSignedIn = true;

  if (!username || !password) {
    res.status(400).json({ error: 'Hesab adı və şifrəni daxil edin.' });
    return;
  }

  const user = store.db.users.find(
    (u) => u.username.toLowerCase() === username.toLowerCase()
  );
  if (!user) {
    res.status(401).json({ error: 'Bu hesab adı tapılmadı.' });
    return;
  }

  const roleError = validatePortalRole(user, portal);
  if (roleError) {
    res.status(403).json({ error: roleError });
    return;
  }

  if (!user.firstLoginAvailable) {
    res.status(403).json({
      error:
        'Bu hesabın 1 dəfəlik ilk giriş haqqı artıq istifadə edilib. Zəhmət olmasa Gmail və ya Telefon nömrəsi ilə daxil olun.',
    });
    return;
  }

  if (!verifyPassword(password, user.passwordSalt, user.passwordHash)) {
    res.status(401).json({ error: 'Şifrə yanlışdır.' });
    return;
  }

  // Permanently consume the 1-time first login right
  user.firstLoginAvailable = false;
  user.updatedAt = new Date().toISOString();
  store.save();

  const session = store.createSession(user.id, keepSignedIn);
  setSessionCookie(res, session.token, keepSignedIn);
  store.evaluatePaymentLocks();
  broadcastToTeacherAndUsers([user.id]);

  res.json({
    ok: true,
    token: session.token,
    keepSignedIn,
    bootstrap: store.buildBootstrap(user),
  });
});

// Phone login: Hesab adı + Şifrə + Telefon nömrəsi (xx-xxx-xx-xx)
app.post('/api/auth/phone-login', (req, res) => {
  const portal: LoginPortal = req.body?.portal === 'student' ? 'student' : 'parent';
  const username = stripSpaces(String(req.body?.username || ''));
  const password = String(req.body?.password || '');
  const phone = formatPhoneAZ(String(req.body?.phone || ''));
  const keepSignedIn = true;

  if (!username || !password || !isValidPhoneFormat(phone)) {
    res.status(400).json({ error: 'Hesab adı, şifrə və düzgün telefon nömrəsi (xx-xxx-xx-xx) daxil edin.' });
    return;
  }

  const user = store.db.users.find(
    (u) => u.username.toLowerCase() === username.toLowerCase()
  );
  if (!user) {
    res.status(401).json({ error: 'Bu hesab adı tapılmadı.' });
    return;
  }

  const roleError = validatePortalRole(user, portal);
  if (roleError) {
    res.status(403).json({ error: roleError });
    return;
  }

  if (!verifyPassword(password, user.passwordSalt, user.passwordHash)) {
    res.status(401).json({ error: 'Şifrə yanlışdır.' });
    return;
  }

  const storedDigits = user.phone.replace(/\D/g, '');
  const inputDigits = phone.replace(/\D/g, '');
  if (!storedDigits) {
    res.status(400).json({
      error: 'Bu hesaba telefon nömrəsi hələ əlavə edilməyib. İlk giriş haqqından istifadə edin.',
    });
    return;
  }
  if (storedDigits !== inputDigits) {
    res.status(401).json({ error: 'Telefon nömrəsi bu hesaba uyğun gəlmir.' });
    return;
  }

  const session = store.createSession(user.id, keepSignedIn);
  setSessionCookie(res, session.token, keepSignedIn);
  store.evaluatePaymentLocks();

  res.json({
    ok: true,
    token: session.token,
    keepSignedIn,
    bootstrap: store.buildBootstrap(user),
  });
});

app.post('/api/auth/logout', (req: AuthedRequest, res) => {
  const token = extractToken(req);
  if (token) store.deleteSession(token);
  clearSessionCookie(res);
  res.json({ ok: true });
});

// --- Profile & Mandatory Onboarding Updates ---
app.patch('/api/profile', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const rawUsername = req.body?.username;
  const rawEmail = req.body?.email;
  const rawPhone = req.body?.phone;
  const rawPassword = req.body?.password;
  const rawFullName = req.body?.fullName;

  if (typeof rawUsername === 'string') {
    const clean = rawUsername;
    if (/\s/.test(clean)) {
      res.status(400).json({ error: 'İstifadəçi adında boşluq ola bilməz.' });
      return;
    }
    if (clean.length < 2 || clean.length > 32) {
      res.status(400).json({ error: 'İstifadəçi adı 2-32 simvol arası olmalıdır.' });
      return;
    }
    const conflict = store.db.users.find(
      (u) => u.id !== user.id && u.username.toLowerCase() === clean.toLowerCase()
    );
    if (conflict) {
      res.status(409).json({ error: 'Bu istifadəçi adı artıq mövcuddur.' });
      return;
    }
    user.username = clean;
    user.onboarding.usernameChanged = true;
  }

  if (typeof rawFullName === 'string' && rawFullName.trim().length > 0) {
    user.fullName = rawFullName.trim().slice(0, 64);
  }

  if (typeof rawEmail === 'string') {
    if (/\s/.test(rawEmail)) {
      res.status(400).json({ error: 'Gmail ünvanında boşluq ola bilməz.' });
      return;
    }
    const cleanEmail = rawEmail.toLowerCase();
    if (!isValidEmail(cleanEmail)) {
      res.status(400).json({ error: 'Düzgün Gmail ünvanı daxil edin.' });
      return;
    }
    const conflict = store.db.users.find(
      (u) => u.id !== user.id && u.email.toLowerCase() === cleanEmail
    );
    if (conflict) {
      res.status(409).json({ error: 'Bu Gmail ünvanı artıq başqa hesaba bağlıdır.' });
      return;
    }
    user.email = cleanEmail;
    user.onboarding.emailAdded = true;
  }

  if (typeof rawPhone === 'string') {
    if (/\s/.test(rawPhone)) {
      res.status(400).json({ error: 'Telefon nömrəsində boşluq ola bilməz.' });
      return;
    }
    const formatted = formatPhoneAZ(rawPhone);
    if (!isValidPhoneFormat(formatted)) {
      res.status(400).json({ error: 'Telefon nömrəsi xx-xxx-xx-xx formatında olmalıdır.' });
      return;
    }
    user.phone = formatted;
    user.onboarding.phoneAdded = true;
  }

  if (typeof rawPassword === 'string' && rawPassword.length > 0) {
    if (/\s/.test(rawPassword)) {
      res.status(400).json({ error: 'Şifrədə boşluq ola bilməz.' });
      return;
    }
    if (rawPassword.length < 4 || rawPassword.length > 64) {
      res.status(400).json({ error: 'Şifrə ən azı 4 simvol olmalıdır.' });
      return;
    }
    const hashed = hashPassword(rawPassword);
    user.passwordSalt = hashed.salt;
    user.passwordHash = hashed.hash;
    user.onboarding.passwordChanged = true;
  }

  if (
    user.onboarding.usernameChanged &&
    user.onboarding.emailAdded &&
    user.onboarding.phoneAdded &&
    user.onboarding.passwordChanged
  ) {
    user.onboarding.completed = true;
  }

  user.updatedAt = new Date().toISOString();
  store.save();
  broadcastToTeacherAndUsers([user.id, ...user.linkedParentIds, ...user.linkedStudentIds]);
  res.json({ ok: true, bootstrap: store.buildBootstrap(user) });
});

// Upload profile picture (base64 data URI from resized client canvas)
app.post('/api/profile/avatar', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const dataUrl = String(req.body?.dataUrl || '');
  const match = dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    res.status(400).json({ error: 'Düzgün şəkil formatı (JPG, PNG, WEBP) seçin.' });
    return;
  }
  const mime = match[1];
  const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
  const buf = Buffer.from(match[2], 'base64');
  if (buf.length > 600 * 1024) {
    res.status(400).json({ error: 'Şəkil həcmi çox böyükdür (maks. 600 KB).' });
    return;
  }
  const filename = `avatar_${user.id}_${crypto.randomBytes(4).toString('hex')}.${ext}`;
  fs.writeFileSync(path.join(UPLOADS_DIR, filename), buf);
  user.avatarUrl = `/api/uploads/${filename}`;
  user.updatedAt = new Date().toISOString();
  store.save();
  broadcastToTeacherAndUsers([user.id, ...user.linkedParentIds, ...user.linkedStudentIds]);
  res.json({ ok: true, avatarUrl: user.avatarUrl, bootstrap: store.buildBootstrap(user) });
});

// --- Parent: Link Student ("Şagird əlavə et", max 3) ---
app.post('/api/parent/link-student', requireAuth, requireUnlocked, (req: AuthedRequest, res) => {
  const parent = req.user!;
  if (parent.role !== 'parent') {
    res.status(403).json({ error: 'Bu funksiya yalnız valideyn hesabları üçündür.' });
    return;
  }
  if (parent.linkedStudentIds.length >= 3) {
    res.status(400).json({ error: 'Maksimum 3 şagird əlavə edə bilərsiniz.' });
    return;
  }

  const username = stripSpaces(String(req.body?.username || ''));
  const password = String(req.body?.password || '');
  if (!username || !password) {
    res.status(400).json({ error: 'Şagirdin istifadəçi adı və şifrəsini daxil edin.' });
    return;
  }

  const student = store.db.users.find(
    (u) => u.username.toLowerCase() === username.toLowerCase()
  );
  if (!student || student.role !== 'student') {
    res.status(404).json({ error: 'Bu istifadəçi adı ilə şagird hesabı tapılmadı.' });
    return;
  }
  if (!verifyPassword(password, student.passwordSalt, student.passwordHash)) {
    res.status(401).json({ error: 'Şagirdin şifrəsi yanlışdır.' });
    return;
  }
  if (parent.linkedStudentIds.includes(student.id)) {
    res.status(409).json({ error: 'Bu şagird artıq hesabınıza əlavə edilib.' });
    return;
  }

  parent.linkedStudentIds.push(student.id);
  parent.updatedAt = new Date().toISOString();
  if (!student.linkedParentIds.includes(parent.id)) {
    student.linkedParentIds.push(parent.id);
    student.updatedAt = new Date().toISOString();
  }

  store.pushNotification(
    student.id,
    'Valideyn hesabı bağlandı',
    `${parent.fullName || parent.username} hesabınızı öz valideyn hesabına əlavə etdi.`,
    'system'
  );
  store.pushNotification(
    store.getTeacher().id,
    'Valideyn-şagird əlaqəsi',
    `${parent.username} valideyni ${student.username} şagirdini hesabına bağladı.`,
    'system'
  );

  store.save();
  broadcastToTeacherAndUsers([parent.id, student.id]);
  res.json({ ok: true, bootstrap: store.buildBootstrap(parent) });
});

app.delete('/api/parent/unlink-student/:studentId', requireAuth, requireUnlocked, (req: AuthedRequest, res) => {
  const parent = req.user!;
  if (parent.role !== 'parent') {
    res.status(403).json({ error: 'Yalnız valideyn hesabı üçündür.' });
    return;
  }
  const sid = req.params.studentId;
  parent.linkedStudentIds = parent.linkedStudentIds.filter((id) => id !== sid);
  const student = store.db.users.find((u) => u.id === sid);
  if (student) {
    student.linkedParentIds = student.linkedParentIds.filter((id) => id !== parent.id);
  }
  store.save();
  broadcastToTeacherAndUsers([parent.id, sid]);
  res.json({ ok: true, bootstrap: store.buildBootstrap(parent) });
});

// --- Teacher: Create / Manage Users ---
app.post('/api/teacher/users', requireTeacher, (req: AuthedRequest, res) => {
  const rawRole = String(req.body?.role || '');
  if (rawRole !== 'parent' && rawRole !== 'student') {
    res.status(400).json({ error: 'Hesab növü mütləq Valideyn və ya Şagird seçilməlidir.' });
    return;
  }

  const username = String(req.body?.username || '');
  const password = String(req.body?.password || '');
  const fullName = String(req.body?.fullName || username).trim().slice(0, 64);

  if (/\s/.test(username) || username.length < 2 || username.length > 32) {
    res.status(400).json({ error: 'Hesab adı boşluqsuz və 2-32 simvol olmalıdır.' });
    return;
  }
  if (/\s/.test(password) || password.length < 4 || password.length > 64) {
    res.status(400).json({ error: 'Şifrə boşluqsuz və ən azı 4 simvol olmalıdır.' });
    return;
  }

  const existing = store.db.users.find((u) => u.username.toLowerCase() === username.toLowerCase());
  if (existing) {
    res.status(409).json({ error: 'Bu hesab adı artıq mövcuddur.' });
    return;
  }

  const rawEmail = typeof req.body?.email === 'string' ? stripSpaces(req.body.email).toLowerCase() : '';
  const rawPhone = typeof req.body?.phone === 'string' ? formatPhoneAZ(stripSpaces(req.body.phone)) : '';

  if (rawEmail && !isValidEmail(rawEmail)) {
    res.status(400).json({ error: 'Düzgün Gmail ünvanı daxil edin və ya boş saxlayın.' });
    return;
  }
  if (rawEmail) {
    const emailConflict = store.db.users.find((u) => u.email.toLowerCase() === rawEmail);
    if (emailConflict) {
      res.status(409).json({ error: 'Bu Gmail ünvanı artıq başqa hesaba bağlıdır.' });
      return;
    }
  }
  if (rawPhone && !isValidPhoneFormat(rawPhone)) {
    res.status(400).json({ error: 'Telefon nömrəsi xx-xxx-xx-xx formatında olmalıdır və ya boş saxlayın.' });
    return;
  }

  const nowIso = new Date().toISOString();
  const creds = hashPassword(password);
  const newUser: StoredUser = {
    id: generateId('usr'),
    role: rawRole,
    username,
    fullName: fullName || username,
    email: rawEmail,
    phone: rawPhone,
    avatarUrl: DEFAULT_AVATAR_URL,
    firstLoginAvailable: true,
    linkedStudentIds: [],
    linkedParentIds: [],
    groupIds: [],
    onboarding: {
      completed: false,
      usernameChanged: false,
      emailAdded: Boolean(rawEmail),
      phoneAdded: Boolean(rawPhone),
      passwordChanged: false,
    },
    isLocked: false,
    lockReason: '',
    lockedAt: null,
    customPrice: null,
    customDueDay: null,
    customDueDate: null,
    paymentStatus: rawRole === 'parent' ? 'due' : 'none',
    lastPaidAt: null,
    createdAt: nowIso,
    updatedAt: nowIso,
    passwordSalt: creds.salt,
    passwordHash: creds.hash,
  };

  store.db.users.push(newUser);
  store.save();
  broadcastSync([req.user!.id]);
  res.json({ ok: true, user: toPublicUser(newUser), bootstrap: store.buildBootstrap(req.user!) });
});

app.patch('/api/teacher/users/:id', requireTeacher, (req: AuthedRequest, res) => {
  const target = store.db.users.find((u) => u.id === req.params.id);
  if (!target) {
    res.status(404).json({ error: 'İstifadəçi tapılmadı.' });
    return;
  }

  const oldUsername = target.username;
  const oldFullName = target.fullName;
  const oldRole = target.role;
  let bumpResetVersion = false;
  const affectedIds = new Set<string>([target.id, ...target.linkedParentIds, ...target.linkedStudentIds]);

  // Username update
  if (typeof req.body?.username === 'string') {
    const nextUsername = req.body.username;
    if (/\s/.test(nextUsername) || nextUsername.length < 2 || nextUsername.length > 32) {
      res.status(400).json({ error: 'Hesab adı boşluqsuz və 2-32 simvol olmalıdır.' });
      return;
    }
    const conflict = store.db.users.find(
      (u) => u.id !== target.id && u.username.toLowerCase() === nextUsername.toLowerCase()
    );
    if (conflict) {
      res.status(409).json({ error: 'Bu hesab adı artıq başqa hesaba məxsusdur.' });
      return;
    }
    target.username = nextUsername;
  }

  // Full name update
  if (typeof req.body?.fullName === 'string') {
    target.fullName = req.body.fullName.trim().slice(0, 64) || target.username;
  }

  // Email update (optional; empty clears it)
  if (typeof req.body?.email === 'string') {
    const nextEmail = stripSpaces(req.body.email).toLowerCase();
    if (nextEmail && !isValidEmail(nextEmail)) {
      res.status(400).json({ error: 'Düzgün Gmail ünvanı daxil edin və ya boş saxlayın.' });
      return;
    }
    if (nextEmail) {
      const emailConflict = store.db.users.find(
        (u) => u.id !== target.id && u.email.toLowerCase() === nextEmail
      );
      if (emailConflict) {
        res.status(409).json({ error: 'Bu Gmail ünvanı artıq başqa hesaba bağlıdır.' });
        return;
      }
    }
    target.email = nextEmail;
    target.onboarding.emailAdded = Boolean(nextEmail);
  }

  // Phone update (optional; empty clears it)
  if (typeof req.body?.phone === 'string') {
    const strippedPhone = stripSpaces(req.body.phone);
    if (!strippedPhone) {
      target.phone = '';
      target.onboarding.phoneAdded = false;
    } else {
      const formattedPhone = formatPhoneAZ(strippedPhone);
      if (!isValidPhoneFormat(formattedPhone)) {
        res.status(400).json({ error: 'Telefon nömrəsi xx-xxx-xx-xx formatında olmalıdır və ya boş saxlayın.' });
        return;
      }
      target.phone = formattedPhone;
      target.onboarding.phoneAdded = true;
    }
  }

  // Password update (optional; empty keeps existing)
  if (typeof req.body?.password === 'string' && req.body.password.length > 0) {
    if (/\s/.test(req.body.password) || req.body.password.length < 4 || req.body.password.length > 64) {
      res.status(400).json({ error: 'Şifrə boşluqsuz və 4-64 simvol olmalıdır.' });
      return;
    }
    const creds = hashPassword(req.body.password);
    target.passwordSalt = creds.salt;
    target.passwordHash = creds.hash;
  }

  // Role switch (parent <-> student only, never teacher)
  if (typeof req.body?.role === 'string' && req.body.role !== target.role) {
    if (target.role === 'teacher') {
      res.status(400).json({ error: 'Müəllimə hesabının rolu dəyişdirilə bilməz.' });
      return;
    }
    if (req.body.role !== 'parent' && req.body.role !== 'student') {
      res.status(400).json({ error: 'Hesab növü yalnız Valideyn və ya Şagird ola bilər.' });
      return;
    }
    const nextRole = req.body.role;
    if (oldRole === 'parent' && nextRole === 'student') {
      for (const u of store.db.users) {
        if (u.linkedParentIds.includes(target.id)) {
          u.linkedParentIds = u.linkedParentIds.filter((x) => x !== target.id);
          affectedIds.add(u.id);
        }
      }
      target.linkedStudentIds = [];
      target.customPrice = null;
      target.customDueDay = null;
      target.customDueDate = null;
      target.paymentStatus = 'none';
    } else if (oldRole === 'student' && nextRole === 'parent') {
      for (const u of store.db.users) {
        if (u.linkedStudentIds.includes(target.id)) {
          u.linkedStudentIds = u.linkedStudentIds.filter((x) => x !== target.id);
          affectedIds.add(u.id);
        }
      }
      for (const g of store.db.groups) {
        g.studentIds = g.studentIds.filter((x) => x !== target.id);
      }
      for (const s of store.db.schedules) {
        s.studentIds = s.studentIds.filter((x) => x !== target.id);
      }
      target.linkedParentIds = [];
      target.groupIds = [];
      target.paymentStatus = target.lastPaidAt ? 'paid' : 'due';
    }
    target.role = nextRole;
  }

  // Linked students update for parent accounts (max 3)
  if (Array.isArray(req.body?.linkedStudentIds) && target.role === 'parent') {
    const validStudentIds = Array.from(
      new Set(
        req.body.linkedStudentIds
          .map((x: unknown) => String(x))
          .filter((sid: string) =>
            store.db.users.some((u) => u.id === sid && u.role === 'student')
          )
      )
    ) as string[];
    if (validStudentIds.length > 3) {
      res.status(400).json({ error: 'Bir valideyn hesabına maksimum 3 şagird bağlamaq olar.' });
      return;
    }
    for (const prevSid of target.linkedStudentIds) {
      affectedIds.add(prevSid);
      if (!validStudentIds.includes(prevSid)) {
        const prevStudent = store.db.users.find((u) => u.id === prevSid);
        if (prevStudent) {
          prevStudent.linkedParentIds = prevStudent.linkedParentIds.filter((x) => x !== target.id);
        }
      }
    }
    for (const sid of validStudentIds) {
      affectedIds.add(sid);
      const st = store.db.users.find((u) => u.id === sid);
      if (st && !st.linkedParentIds.includes(target.id)) {
        st.linkedParentIds.push(target.id);
      }
    }
    target.linkedStudentIds = validStudentIds;
  }

  // Avatar upload or reset
  if (req.body?.resetAvatar === true) {
    target.avatarUrl = target.role === 'teacher' ? target.avatarUrl : DEFAULT_AVATAR_URL;
  } else if (typeof req.body?.avatarDataUrl === 'string' && req.body.avatarDataUrl.length > 0) {
    const match = req.body.avatarDataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
    if (!match) {
      res.status(400).json({ error: 'Düzgün şəkil formatı (JPG, PNG, WEBP) seçin.' });
      return;
    }
    const mime = match[1];
    const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
    const buf = Buffer.from(match[2], 'base64');
    if (buf.length > 600 * 1024) {
      res.status(400).json({ error: 'Şəkil həcmi çox böyükdür (maks. 600 KB).' });
      return;
    }
    const filename = `avatar_${target.id}_${crypto.randomBytes(4).toString('hex')}.${ext}`;
    fs.writeFileSync(path.join(UPLOADS_DIR, filename), buf);
    target.avatarUrl = `/api/uploads/${filename}`;
  }

  // First-login right toggle
  if (typeof req.body?.firstLoginAvailable === 'boolean' && target.role !== 'teacher') {
    if (req.body.firstLoginAvailable && !target.firstLoginAvailable) {
      bumpResetVersion = true;
    }
    target.firstLoginAvailable = req.body.firstLoginAvailable;
  }

  // Payment settings
  if (target.role === 'parent') {
    if (req.body?.customPrice !== undefined) {
      target.customPrice =
        req.body.customPrice === null || req.body.customPrice === ''
          ? null
          : Math.max(0, Number(req.body.customPrice) || 0);
    }
    if (req.body?.customDueDay !== undefined) {
      target.customDueDay =
        req.body.customDueDay === null || req.body.customDueDay === ''
          ? null
          : Math.max(1, Math.min(31, Math.round(Number(req.body.customDueDay) || 1)));
      target.customDueDate = target.customDueDay
        ? currentMonthDueDateString(target.customDueDay).dateStr
        : null;
    } else if (req.body?.customDueDate !== undefined) {
      target.customDueDate =
        req.body.customDueDate === null || req.body.customDueDate === ''
          ? null
          : String(req.body.customDueDate).slice(0, 10);
      target.customDueDay = target.customDueDate
        ? Number(target.customDueDate.slice(8, 10)) || null
        : null;
    }
  }

  // Lock state
  if (typeof req.body?.isLocked === 'boolean' && target.role !== 'teacher') {
    target.isLocked = req.body.isLocked;
    target.lockReason = target.isLocked
      ? String(req.body?.lockReason || 'Hesab müəllimə tərəfindən müvəqqəti olaraq bağlandı.')
      : '';
    target.lockedAt = target.isLocked ? new Date().toISOString() : null;
    store.pushNotification(
      target.id,
      target.isLocked ? 'Hesab bağlandı' : 'Hesab açıldı',
      target.isLocked ? target.lockReason : 'Müəllimə hesabınızı yenidən aktivləşdirdi.',
      target.isLocked ? 'account_locked' : 'system'
    );
  }

  // Keep denormalized display names in sync
  if (target.username !== oldUsername || target.fullName !== oldFullName) {
    const displayName = target.fullName || target.username;
    for (const p of store.db.payments) {
      if (p.parentId === target.id) {
        p.parentUsername = target.username;
        if (!p.parentFullName || p.parentFullName === oldFullName || p.parentFullName === oldUsername) {
          p.parentFullName = displayName;
        }
      }
    }
    for (const ex of store.db.exams) {
      for (const r of ex.results) {
        if (r.studentId === target.id) {
          r.studentName = displayName;
        }
      }
    }
    for (const m of store.db.messages) {
      if (m.senderId === target.id) {
        m.senderName = displayName;
      }
    }
  }

  const nowIso = new Date().toISOString();
  target.updatedAt = nowIso;
  if (bumpResetVersion) {
    store.db.settings.firstLoginResetVersion = (store.db.settings.firstLoginResetVersion || 1) + 1;
    store.db.settings.updatedAt = nowIso;
  }
  store.evaluatePaymentLocks();
  store.save();
  if (bumpResetVersion || oldRole !== target.role) {
    broadcastSync();
  } else {
    broadcastToTeacherAndUsers(Array.from(affectedIds));
  }
  res.json({ ok: true, user: toPublicUser(target), bootstrap: store.buildBootstrap(req.user!) });
});

app.delete('/api/teacher/users/:id', requireTeacher, (req: AuthedRequest, res) => {
  const id = req.params.id;
  const target = store.db.users.find((u) => u.id === id);
  if (!target || target.role === 'teacher') {
    res.status(400).json({ error: 'Bu hesab silinə bilməz.' });
    return;
  }
  store.db.users = store.db.users.filter((u) => u.id !== id);
  for (const u of store.db.users) {
    u.linkedStudentIds = u.linkedStudentIds.filter((x) => x !== id);
    u.linkedParentIds = u.linkedParentIds.filter((x) => x !== id);
  }
  for (const g of store.db.groups) {
    g.studentIds = g.studentIds.filter((x) => x !== id);
  }
  for (const s of store.db.schedules) {
    s.studentIds = s.studentIds.filter((x) => x !== id);
  }
  store.db.sessions = store.db.sessions.filter((s) => s.userId !== id);
  store.save();
  broadcastEvent('account:deleted', { userId: id }, [id]);
  broadcastSync();
  res.json({ ok: true, bootstrap: store.buildBootstrap(req.user!) });
});

// Teacher resets 1-time first-login right for a specific user
app.post('/api/teacher/users/:id/reset-first-login', requireTeacher, (req: AuthedRequest, res) => {
  const target = store.db.users.find((u) => u.id === req.params.id && u.role !== 'teacher');
  if (!target) {
    res.status(404).json({ error: 'İstifadəçi tapılmadı.' });
    return;
  }
  target.firstLoginAvailable = true;
  target.updatedAt = new Date().toISOString();
  store.db.settings.firstLoginResetVersion = (store.db.settings.firstLoginResetVersion || 1) + 1;
  store.db.settings.updatedAt = target.updatedAt;
  store.save();
  broadcastToTeacherAndUsers([target.id]);
  res.json({ ok: true, bootstrap: store.buildBootstrap(req.user!) });
});

// Teacher resets 1-time first-login right for all parent and student accounts
app.post('/api/teacher/reset-all-first-login', requireTeacher, (req: AuthedRequest, res) => {
  const nowIso = new Date().toISOString();
  for (const u of store.db.users) {
    if (u.role !== 'teacher') {
      u.firstLoginAvailable = true;
      u.updatedAt = nowIso;
    }
  }
  store.db.settings.firstLoginResetVersion = (store.db.settings.firstLoginResetVersion || 1) + 1;
  store.db.settings.updatedAt = nowIso;
  store.save();
  broadcastSync();
  res.json({ ok: true, bootstrap: store.buildBootstrap(req.user!) });
});

// Teacher manually marks parent as PAID (even without submission!)
app.post('/api/teacher/users/:id/mark-paid', requireTeacher, (req: AuthedRequest, res) => {
  const parent = store.db.users.find((u) => u.id === req.params.id && u.role === 'parent');
  if (!parent) {
    res.status(404).json({ error: 'Valideyn hesabı tapılmadı.' });
    return;
  }
  const summary = store.computeParentPaymentSummary(parent);
  const amount = Number(req.body?.amount ?? summary?.amount ?? store.db.settings.standardPrice);
  const nowIso = new Date().toISOString();

  parent.lastPaidAt = nowIso;
  parent.paymentStatus = 'paid';
  parent.isLocked = false;
  parent.lockReason = '';
  parent.lockedAt = null;
  parent.updatedAt = nowIso;

  const submission = {
    id: generateId('pay'),
    parentId: parent.id,
    parentUsername: parent.username,
    parentFullName: parent.fullName || parent.username,
    studentFullName: parent.linkedStudentIds
      .map((sid) => store.db.users.find((u) => u.id === sid)?.fullName || '')
      .filter(Boolean)
      .join(', ') || 'Müəllimə qeydi',
    method: 'cash' as PaymentMethod,
    amount,
    lastFourDigits: '',
    status: 'marked_paid' as const,
    note: 'Müəllimə tərəfindən ödənildi kimi qeyd edildi',
    createdAt: nowIso,
    reviewedAt: nowIso,
  };
  store.db.payments.unshift(submission);

  store.pushNotification(
    parent.id,
    'Ödəniş təsdiqləndi',
    `Müəllimə ${amount} AZN məbləğində ödənişinizi "Ödənildi" kimi qeyd etdi.`,
    'payment_approved'
  );

  store.save();
  broadcastToTeacherAndUsers([parent.id]);
  res.json({ ok: true, bootstrap: store.buildBootstrap(req.user!) });
});

// --- Teacher: Settings (m10, card, phone, wchat, standardPrice, standardDueDate, gracePeriod) ---
app.patch('/api/teacher/settings', requireTeacher, (req: AuthedRequest, res) => {
  const s = store.db.settings;
  if (typeof req.body?.m10Number === 'string') s.m10Number = req.body.m10Number.slice(0, 64);
  if (typeof req.body?.cardNumber === 'string') s.cardNumber = req.body.cardNumber.slice(0, 64);
  if (typeof req.body?.teacherPhone === 'string') s.teacherPhone = req.body.teacherPhone.slice(0, 40);
  if (typeof req.body?.wchatHandle === 'string') s.wchatHandle = req.body.wchatHandle.trim().slice(0, 40) || 'MV_TOFİQ';
  if (req.body?.standardPrice !== undefined) s.standardPrice = Math.max(0, Number(req.body.standardPrice) || 0);
  if (req.body?.standardDueDay !== undefined) {
    s.standardDueDay = Math.max(1, Math.min(31, Math.round(Number(req.body.standardDueDay) || 1)));
    s.standardDueDate = currentMonthDueDateString(s.standardDueDay).dateStr;
  } else if (typeof req.body?.standardDueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.standardDueDate)) {
    s.standardDueDate = req.body.standardDueDate;
    s.standardDueDay = Math.max(1, Math.min(31, Number(req.body.standardDueDate.slice(8, 10)) || 1));
  }
  if (req.body?.graceAmount !== undefined) {
    s.graceAmount = Math.max(0, Number(req.body.graceAmount) || 0);
  }
  const validUnits: GraceUnit[] = ['salise', 'saniye', 'deqiqe', 'saat', 'gun', 'hefte', 'ay', 'il', 'esr', 'minillik'];
  if (typeof req.body?.graceUnit === 'string' && validUnits.includes(req.body.graceUnit as GraceUnit)) {
    s.graceUnit = req.body.graceUnit as GraceUnit;
  }
  s.updatedAt = new Date().toISOString();

  store.evaluatePaymentLocks();
  store.save();
  broadcastSync();
  res.json({ ok: true, bootstrap: store.buildBootstrap(req.user!) });
});

// --- Teacher: Groups ---
app.post('/api/teacher/groups', requireTeacher, (req: AuthedRequest, res) => {
  const name = String(req.body?.name || '').trim().slice(0, 64);
  const description = String(req.body?.description || '').trim().slice(0, 200);
  const studentIds = Array.isArray(req.body?.studentIds)
    ? req.body.studentIds.filter((x: unknown) => typeof x === 'string')
    : [];

  if (!name) {
    res.status(400).json({ error: 'Qrup adını daxil edin.' });
    return;
  }

  const grp = {
    id: generateId('grp'),
    name,
    description,
    studentIds,
    parentIds: Array.isArray(req.body?.parentIds)
      ? req.body.parentIds.map((x: unknown) => String(x))
      : [],
    durationMinutes:
      req.body?.durationMinutes === null || req.body?.durationMinutes === '' || req.body?.durationMinutes === undefined
        ? null
        : Math.max(5, Math.min(600, Math.round(Number(req.body.durationMinutes) || 90))),
    createdAt: new Date().toISOString(),
  };
  store.db.groups.unshift(grp);
  for (const sid of studentIds) {
    const st = store.db.users.find((u) => u.id === sid);
    if (st && !st.groupIds.includes(grp.id)) st.groupIds.push(grp.id);
  }
  store.save();
  broadcastSync();
  res.json({ ok: true, bootstrap: store.buildBootstrap(req.user!) });
});

app.patch('/api/teacher/groups/:id', requireTeacher, (req: AuthedRequest, res) => {
  const grp = store.db.groups.find((g) => g.id === req.params.id);
  if (!grp) {
    res.status(404).json({ error: 'Qrup tapılmadı.' });
    return;
  }
  if (typeof req.body?.name === 'string' && req.body.name.trim()) grp.name = req.body.name.trim().slice(0, 64);
  if (typeof req.body?.description === 'string') grp.description = req.body.description.trim().slice(0, 200);
  if (Array.isArray(req.body?.studentIds)) {
    grp.studentIds = req.body.studentIds.filter((x: unknown) => typeof x === 'string');
    for (const u of store.db.users) {
      if (u.role !== 'student') continue;
      const inGrp = grp.studentIds.includes(u.id);
      if (inGrp && !u.groupIds.includes(grp.id)) u.groupIds.push(grp.id);
      if (!inGrp && u.groupIds.includes(grp.id)) u.groupIds = u.groupIds.filter((x) => x !== grp.id);
    }
  }
  store.save();
  broadcastSync();
  res.json({ ok: true, bootstrap: store.buildBootstrap(req.user!) });
});

app.delete('/api/teacher/groups/:id', requireTeacher, (req: AuthedRequest, res) => {
  const id = req.params.id;
  store.db.groups = store.db.groups.filter((g) => g.id !== id);
  for (const u of store.db.users) {
    u.groupIds = u.groupIds.filter((x) => x !== id);
  }
  store.save();
  broadcastSync();
  res.json({ ok: true, bootstrap: store.buildBootstrap(req.user!) });
});

// --- Teacher: Schedules ---
app.post('/api/teacher/schedules', requireTeacher, (req: AuthedRequest, res) => {
  const groupId = String(req.body?.groupId || '');
  const dayOfWeek = String(req.body?.dayOfWeek || '').trim();
  const startTime = String(req.body?.startTime || '').trim();
  const endTime = String(req.body?.endTime || '').trim();
  const topic = String(req.body?.topic || '').trim().slice(0, 100);
  const room = String(req.body?.room || '').trim().slice(0, 60);
  const studentIds = Array.isArray(req.body?.studentIds)
    ? req.body.studentIds.filter((x: unknown) => typeof x === 'string')
    : [];

  if (!dayOfWeek || !startTime || !endTime) {
    res.status(400).json({ error: 'Gün və dərs saatları mütləqdir.' });
    return;
  }

  const entry = {
    id: generateId('sch'),
    groupId,
    dayOfWeek,
    startTime,
    endTime,
    topic,
    room,
    isExtra: Boolean(req.body?.isExtra),
    studentIds,
    createdAt: new Date().toISOString(),
  };
  store.db.schedules.push(entry);

  // Notify affected students and linked parents
  const grp = store.db.groups.find((g) => g.id === groupId);
  const targetStudents = new Set([...(grp?.studentIds || []), ...studentIds]);
  for (const sid of targetStudents) {
    store.pushNotification(sid, 'Yeni dərs cədvəli', `${dayOfWeek} ${startTime}-${endTime}: ${topic || 'Riyaziyyat dərsi'}`, 'schedule');
    const st = store.db.users.find((u) => u.id === sid);
    for (const pid of st?.linkedParentIds || []) {
      store.pushNotification(pid, 'Yeni dərs cədvəli', `${st?.fullName || st?.username} üçün ${dayOfWeek} ${startTime}-${endTime}`, 'schedule');
    }
  }

  store.save();
  broadcastSync();
  res.json({ ok: true, bootstrap: store.buildBootstrap(req.user!) });
});

app.delete('/api/teacher/schedules/:id', requireTeacher, (req: AuthedRequest, res) => {
  store.db.schedules = store.db.schedules.filter((s) => s.id !== req.params.id);
  store.save();
  broadcastSync();
  res.json({ ok: true, bootstrap: store.buildBootstrap(req.user!) });
});

// --- Teacher: Exams / Trials ---
app.post('/api/teacher/exams', requireTeacher, (req: AuthedRequest, res) => {
  const title = String(req.body?.title || '').trim().slice(0, 100);
  const groupId = String(req.body?.groupId || '').trim();
  const totalQuestions = Math.max(1, Math.min(500, Number(req.body?.totalQuestions) || 0));
  const shareMode: ExamShareMode = req.body?.shareMode === 'all' ? 'all' : 'individual';
  const audience: ExamAudience = req.body?.audience === 'parent_only' ? 'parent_only' : 'parent_and_student';
  const rawResults = Array.isArray(req.body?.results) ? req.body.results : [];

  if (!title || !groupId || !totalQuestions) {
    res.status(400).json({ error: 'Sınaq adı, qrup və sual sayı mütləq doldurulmalıdır.' });
    return;
  }

  const results: ExamResultEntry[] = rawResults
    .map((r: Record<string, unknown>) => {
      const studentId = String(r.studentId || '');
      const student = store.db.users.find((u) => u.id === studentId);
      const correctCount = Math.max(0, Math.min(totalQuestions, Number(r.correctCount) || 0));
      const scoreText = String(r.scoreText || `${correctCount}/${totalQuestions}`).slice(0, 40);
      return {
        studentId,
        studentName: student?.fullName || student?.username || String(r.studentName || 'Şagird'),
        correctCount,
        scoreText,
        note: String(r.note || '').slice(0, 160),
      };
    })
    .filter((r: ExamResultEntry) => Boolean(r.studentId));

  const nowIso = new Date().toISOString();
  const exam = {
    id: generateId('exm'),
    title,
    groupId,
    totalQuestions,
    shareMode,
    audience,
    results,
    createdAt: nowIso,
    publishedAt: nowIso,
  };
  store.db.exams.unshift(exam);

  // Notify parents (and students if audience allows)
  const notifiedUsers = new Set<string>();
  const targetStudents =
    shareMode === 'all'
      ? store.db.users.filter((u) => u.role === 'student')
      : results.map((r) => store.db.users.find((u) => u.id === r.studentId)).filter((u): u is StoredUser => Boolean(u));

  for (const st of targetStudents) {
    const resItem = results.find((r) => r.studentId === st.id);
    const detail = resItem ? `${resItem.scoreText} (${resItem.correctCount}/${totalQuestions})` : `${totalQuestions} sual`;
    if (audience === 'parent_and_student' && !notifiedUsers.has(st.id)) {
      store.pushNotification(st.id, `Sınaq nəticəsi: ${title}`, `Nəticəniz: ${detail}`, 'exam');
      notifiedUsers.add(st.id);
    }
    for (const pid of st.linkedParentIds) {
      if (!notifiedUsers.has(pid)) {
        store.pushNotification(pid, `Sınaq nəticəsi: ${title}`, `${st.fullName || st.username}: ${detail}`, 'exam');
        notifiedUsers.add(pid);
      }
    }
  }

  store.save();
  broadcastSync();
  res.json({ ok: true, bootstrap: store.buildBootstrap(req.user!) });
});

app.patch('/api/teacher/exams/:id', requireTeacher, (req: AuthedRequest, res) => {
  const exam = store.db.exams.find((e) => e.id === req.params.id);
  if (!exam) {
    res.status(404).json({ error: 'Sınaq tapılmadı.' });
    return;
  }
  if (typeof req.body?.title === 'string' && req.body.title.trim()) exam.title = req.body.title.trim().slice(0, 100);
  if (req.body?.shareMode === 'all' || req.body?.shareMode === 'individual') exam.shareMode = req.body.shareMode;
  if (req.body?.audience === 'parent_only' || req.body?.audience === 'parent_and_student') exam.audience = req.body.audience;
  if (Array.isArray(req.body?.results)) {
    exam.results = req.body.results.map((r: Record<string, unknown>) => {
      const studentId = String(r.studentId || '');
      const student = store.db.users.find((u) => u.id === studentId);
      const correctCount = Math.max(0, Math.min(exam.totalQuestions, Number(r.correctCount) || 0));
      return {
        studentId,
        studentName: student?.fullName || student?.username || String(r.studentName || 'Şagird'),
        correctCount,
        scoreText: String(r.scoreText || `${correctCount}/${exam.totalQuestions}`).slice(0, 40),
        note: String(r.note || '').slice(0, 160),
      };
    });
  }
  store.save();
  broadcastSync();
  res.json({ ok: true, bootstrap: store.buildBootstrap(req.user!) });
});

app.delete('/api/teacher/exams/:id', requireTeacher, (req: AuthedRequest, res) => {
  store.db.exams = store.db.exams.filter((e) => e.id !== req.params.id);
  store.save();
  broadcastSync();
  res.json({ ok: true, bootstrap: store.buildBootstrap(req.user!) });
});

// --- Parent: Submit Payment (m10, card, cash) ---
// Intentionally allowed even if account is temporarily locked so parent can pay and get unlocked!
app.post('/api/payments/submit', requireAuth, (req: AuthedRequest, res) => {
  const parent = req.user!;
  if (parent.role !== 'parent') {
    res.status(403).json({ error: 'Ödəniş bölməsi yalnız valideyn hesabları üçündür.' });
    return;
  }

  const method = req.body?.method as PaymentMethod;
  if (method !== 'm10' && method !== 'card' && method !== 'cash') {
    res.status(400).json({ error: 'Düzgün ödəniş üsulu seçin.' });
    return;
  }

  const parentFullName = String(req.body?.parentFullName || '').trim().slice(0, 80);
  const studentFullName = String(req.body?.studentFullName || '').trim().slice(0, 80);
  const lastFourDigits = String(req.body?.lastFourDigits || '').replace(/\D/g, '').slice(0, 4);
  const note = String(req.body?.note || '').trim().slice(0, 200);

  if (!parentFullName || !studentFullName) {
    res.status(400).json({ error: 'Valideynin və şagirdin ad soyadı mütləq doldurulmalıdır.' });
    return;
  }

  if ((method === 'm10' || method === 'card') && lastFourDigits.length !== 4) {
    res.status(400).json({
      error: method === 'm10'
        ? 'm10 nömrənizin son 4 rəqəmi mütləq yazılmalıdır.'
        : 'Kart hesabınızın son 4 rəqəmi mütləq yazılmalıdır.',
    });
    return;
  }

  const summary = store.computeParentPaymentSummary(parent);
  const amount = summary?.amount ?? store.db.settings.standardPrice;

  const submission = {
    id: generateId('pay'),
    parentId: parent.id,
    parentUsername: parent.username,
    parentFullName,
    studentFullName,
    method,
    amount,
    lastFourDigits: method === 'cash' ? '' : lastFourDigits,
    status: 'pending' as const,
    note,
    createdAt: new Date().toISOString(),
    reviewedAt: null,
  };

  store.db.payments.unshift(submission);
  parent.paymentStatus = 'pending';
  parent.updatedAt = new Date().toISOString();

  const methodLabel = method === 'm10' ? 'm10' : method === 'card' ? 'Kart' : 'Nağd';
  const teacher = store.getTeacher();
  store.pushNotification(
    teacher.id,
    `Yeni ödəniş sorğusu (${methodLabel})`,
    `${parentFullName} (${studentFullName}) — ${amount} AZN${lastFourDigits ? ` · Son 4 rəqəm: ${lastFourDigits}` : ''}`,
    'payment_due'
  );

  store.save();
  broadcastToTeacherAndUsers([parent.id]);
  res.json({ ok: true, bootstrap: store.buildBootstrap(parent) });
});

// Teacher approves or rejects a payment submission
app.post('/api/teacher/payments/:id/review', requireTeacher, (req: AuthedRequest, res) => {
  const payment = store.db.payments.find((p) => p.id === req.params.id);
  if (!payment) {
    res.status(404).json({ error: 'Ödəniş sorğusu tapılmadı.' });
    return;
  }
  const decision = req.body?.decision === 'approve' ? 'approve' : req.body?.decision === 'reject' ? 'reject' : null;
  if (!decision) {
    res.status(400).json({ error: 'Qərar approve və ya reject olmalıdır.' });
    return;
  }

  const nowIso = new Date().toISOString();
  payment.status = decision === 'approve' ? 'approved' : 'rejected';
  payment.reviewedAt = nowIso;

  const parent = store.db.users.find((u) => u.id === payment.parentId);
  if (parent) {
    if (decision === 'approve') {
      parent.lastPaidAt = nowIso;
      parent.paymentStatus = 'paid';
      parent.isLocked = false;
      parent.lockReason = '';
      parent.lockedAt = null;
      store.pushNotification(
        parent.id,
        'Ödəniş təsdiqləndi',
        `${payment.amount} AZN məbləğindəki ödənişiniz müəllimə tərəfindən təsdiqləndi. Təşəkkür edirik!`,
        'payment_approved'
      );
    } else {
      parent.paymentStatus = 'due';
      store.pushNotification(
        parent.id,
        'Ödəniş rədd edildi',
        `${payment.amount} AZN məbləğindəki ödəniş sorğunuz rədd edildi. Zəhmət olmasa məlumatları yoxlayın və ya müəllimə ilə əlaqə saxlayın.`,
        'payment_rejected'
      );
    }
    parent.updatedAt = nowIso;
  }

  store.save();
  if (parent) broadcastToTeacherAndUsers([parent.id]);
  else broadcastSync([req.user!.id]);
  res.json({ ok: true, bootstrap: store.buildBootstrap(req.user!) });
});

// --- Notifications: Mark Read ---
app.post('/api/notifications/read-all', requireAuth, (req: AuthedRequest, res) => {
  for (const n of store.db.notifications) {
    if (n.userId === req.user!.id) n.read = true;
  }
  store.save();
  res.json({ ok: true, bootstrap: store.buildBootstrap(req.user!) });
});

// --- Messaging (Text, Stickers, Voice Notes) ---
// Allowed even for locked parents so they can contact Teacher Aynur directly!
app.post('/api/messages/upload-audio', requireAuth, rawAudioParser, (req: AuthedRequest, res) => {
  const buf = req.body as Buffer;
  if (!Buffer.isBuffer(buf) || buf.length === 0) {
    res.status(400).json({ error: 'Səs faylı boşdur.' });
    return;
  }
  if (buf.length > 5.5 * 1024 * 1024) {
    res.status(400).json({ error: 'Səs faylı çox böyükdür (maks. 5 MB).' });
    return;
  }
  const ct = String(req.headers['content-type'] || 'audio/webm');
  const ext = ct.includes('ogg') ? 'ogg' : ct.includes('mp4') ? 'm4a' : ct.includes('mpeg') ? 'mp3' : ct.includes('wav') ? 'wav' : 'webm';
  const filename = `voice_${req.user!.id}_${crypto.randomBytes(6).toString('hex')}.${ext}`;
  fs.writeFileSync(path.join(UPLOADS_DIR, filename), buf);
  res.json({ ok: true, audioUrl: `/api/uploads/${filename}` });
});

app.post('/api/messages', requireAuth, (req: AuthedRequest, res) => {
  const sender = req.user!;
  const kind: MessageKind = req.body?.kind === 'sticker' ? 'sticker' : req.body?.kind === 'voice' ? 'voice' : 'text';
  const conversationUserId =
    sender.role === 'teacher' ? String(req.body?.conversationUserId || '') : sender.id;

  const targetUser = store.db.users.find((u) => u.id === conversationUserId && u.role !== 'teacher');
  if (!targetUser) {
    res.status(404).json({ error: 'Söhbət istifadəçisi tapılmadı.' });
    return;
  }

  const text = kind === 'text' ? String(req.body?.text || '').trim().slice(0, 1500) : '';
  const stickerId = kind === 'sticker' ? String(req.body?.stickerId || '').slice(0, 40) : null;
  const audioUrl = kind === 'voice' ? String(req.body?.audioUrl || '').slice(0, 200) : null;
  const audioDurationSec = kind === 'voice' ? Math.max(0, Math.min(600, Number(req.body?.audioDurationSec) || 0)) : null;

  if (kind === 'text' && !text) {
    res.status(400).json({ error: 'Mesaj mətni boş ola bilməz.' });
    return;
  }
  if (kind === 'sticker' && !stickerId) {
    res.status(400).json({ error: 'Stiker seçin.' });
    return;
  }
  if (kind === 'voice' && (!audioUrl || !audioUrl.startsWith('/api/uploads/'))) {
    res.status(400).json({ error: 'Səsli mesaj yüklənmədi.' });
    return;
  }

  const msg = {
    id: generateId('msg'),
    conversationUserId: targetUser.id,
    senderId: sender.id,
    senderRole: sender.role,
    senderName: sender.fullName || sender.username,
    kind,
    text,
    stickerId,
    audioUrl,
    audioDurationSec,
    readByTeacher: sender.role === 'teacher',
    readByUser: sender.role !== 'teacher',
    createdAt: new Date().toISOString(),
  };

  store.db.messages.push(msg);
  if (store.db.messages.length > 2000) {
    store.db.messages = store.db.messages.slice(-2000);
  }

  const teacher = store.getTeacher();
  const recipientId = sender.role === 'teacher' ? targetUser.id : teacher.id;
  const preview = kind === 'text' ? text.slice(0, 60) : kind === 'sticker' ? 'Stiker göndərdi' : 'Səsli mesaj göndərdi';
  store.pushNotification(recipientId, `Yeni mesaj: ${sender.username}`, preview, 'message');

  store.save();
  broadcastToTeacherAndUsers([targetUser.id]);
  res.json({ ok: true, message: msg, bootstrap: store.buildBootstrap(sender) });
});

app.post('/api/messages/mark-read', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const convId = user.role === 'teacher' ? String(req.body?.conversationUserId || '') : user.id;
  let dirty = false;
  for (const m of store.db.messages) {
    if (m.conversationUserId !== convId) continue;
    if (user.role === 'teacher' && !m.readByTeacher) {
      m.readByTeacher = true;
      dirty = true;
    }
    if (user.role !== 'teacher' && !m.readByUser) {
      m.readByUser = true;
      dirty = true;
    }
  }
  if (dirty) {
    store.save();
    broadcastToTeacherAndUsers([convId]);
  }
  res.json({ ok: true });
});

// --- Serve Vite in Dev / Dist in Production ---
async function start() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`AynurMath server running on http://0.0.0.0:${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start AynurMath server:', err);
  process.exit(1);
});
