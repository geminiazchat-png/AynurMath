import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  GraduationCap,
  KeyRound,
  Mail,
  Phone,
  ShieldCheck,
  User,
  Users,
} from 'lucide-react';
import type { BootstrapPayload, LoginPortal } from '../shared/types';
import { formatPhoneAZ, stripSpaces } from '../shared/types';
import { blockSpaceKey, setMemoryToken } from '../lib/api';
import { isSupabaseConfigured } from '../lib/supabase';
import {
  authFirstLogin,
  authGmailCheck,
  authPhoneLogin,
  authSendOtp,
  authVerifyOtp,
  fetchLoginState,
  type GmailCheckResponse,
  type SendOtpResult,
} from '../lib/supabaseService';
import { Avatar } from './Avatar';

interface AuthScreenProps {
  onSuccess: (bootstrap: BootstrapPayload, token: string, keepSignedIn: boolean) => void;
}

type AuthMethod = 'first' | 'gmail' | 'phone';
type GmailStep = 'credentials' | 'profile_confirm' | 'otp';

type GmailPreviewUser = GmailCheckResponse;
type OtpResponseData = SendOtpResult;

const FIRST_LOGIN_KEY = 'aynurmath_first_login_used';
const FIRST_LOGIN_RESET_VER_KEY = 'aynurmath_first_login_reset_ver';

function readFirstLoginUsed(): boolean {
  try {
    return window.localStorage.getItem(FIRST_LOGIN_KEY) === 'true';
  } catch {
    return false;
  }
}

export function AuthScreen({ onSuccess }: AuthScreenProps) {
  const [firstLoginUsed, setFirstLoginUsed] = useState<boolean>(() => readFirstLoginUsed());
  const [teacherOverride, setTeacherOverride] = useState(false);
  const [portal, setPortal] = useState<LoginPortal | null>(null);
  const [method, setMethod] = useState<AuthMethod>(() => (readFirstLoginUsed() ? 'gmail' : 'first'));
  const keepSignedIn = true;
  const [showPassword, setShowPassword] = useState(false);

  // Gmail flow state
  const [gmailStep, setGmailStep] = useState<GmailStep>('credentials');
  const [email, setEmail] = useState('');
  const [gmailPassword, setGmailPassword] = useState('');
  const [previewUser, setPreviewUser] = useState<GmailPreviewUser | null>(null);
  const [otpMeta, setOtpMeta] = useState<OtpResponseData | null>(null);
  const [otpDigits, setOtpDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [countdownSec, setCountdownSec] = useState(0);
  const otpRefs = useRef<Array<HTMLInputElement | null>>([]);

  // First login flow state (1-time username + password)
  const [firstUsername, setFirstUsername] = useState('');
  const [firstPassword, setFirstPassword] = useState('');

  // Phone flow state
  const [phoneUsername, setPhoneUsername] = useState('');
  const [phonePassword, setPhonePassword] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');

  // Status
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [heroFailed, setHeroFailed] = useState(false);

  useEffect(() => {
    if (!otpMeta) return;
    const tick = () => {
      const rem = Math.max(0, Math.floor((otpMeta.expiresAt - Date.now()) / 1000));
      setCountdownSec(rem);
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [otpMeta]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const state = await fetchLoginState();
        if (!active) return;
        const serverVer = String(state.firstLoginResetVersion || 1);
        let savedVer: string | null = null;
        try {
          savedVer = window.localStorage.getItem(FIRST_LOGIN_RESET_VER_KEY);
        } catch {
          savedVer = null;
        }
        if (savedVer !== serverVer) {
          try {
            window.localStorage.setItem(FIRST_LOGIN_RESET_VER_KEY, serverVer);
            window.localStorage.removeItem(FIRST_LOGIN_KEY);
          } catch {
            // ignore storage errors
          }
          setFirstLoginUsed(false);
          setTeacherOverride(false);
          setMethod('first');
        }
      } catch {
        // keep current local state on transient failure
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (gmailStep === 'otp') {
      window.setTimeout(() => otpRefs.current[0]?.focus(), 80);
    }
  }, [gmailStep]);

  function resetPortal(nextPortal: LoginPortal | null) {
    const used = readFirstLoginUsed();
    setFirstLoginUsed(used);
    setTeacherOverride(false);
    setPortal(nextPortal);
    setMethod(used ? 'gmail' : 'first');
    setGmailStep('credentials');
    setPreviewUser(null);
    setOtpMeta(null);
    setOtpDigits(['', '', '', '', '', '']);
    setError('');
    setShowPassword(false);
  }

  async function handleGmailCheck(e: React.FormEvent) {
    e.preventDefault();
    if (!portal) return;
    setError('');
    setLoading(true);
    try {
      const data = await authGmailCheck(
        portal,
        stripSpaces(email).toLowerCase(),
        gmailPassword
      );
      setPreviewUser(data);
      setGmailStep('profile_confirm');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Xəta baş verdi.');
    } finally {
      setLoading(false);
    }
  }

  async function handleSendOtp() {
    if (!portal || !previewUser) return;
    setError('');
    setLoading(true);
    try {
      const data = await authSendOtp(
        portal,
        stripSpaces(email).toLowerCase(),
        gmailPassword,
        keepSignedIn
      );
      setOtpMeta(data);
      setOtpDigits(['', '', '', '', '', '']);
      setGmailStep('otp');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OTP kod göndərilmədi.');
    } finally {
      setLoading(false);
    }
  }

  async function submitOtpCode(fullCode: string) {
    if (!portal || !otpMeta || fullCode.length !== 6) return;
    setError('');
    setLoading(true);
    try {
      const data = await authVerifyOtp(portal, otpMeta.userId, fullCode, keepSignedIn);
      setMemoryToken(data.token);
      onSuccess(data.bootstrap, data.token, data.keepSignedIn);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OTP kod yanlışdır.');
    } finally {
      setLoading(false);
    }
  }

  function handleOtpDigitChange(index: number, raw: string) {
    const cleaned = raw.replace(/\D/g, '');
    if (!cleaned) {
      const next = [...otpDigits];
      next[index] = '';
      setOtpDigits(next);
      return;
    }

    if (cleaned.length > 1) {
      // Handle pasting multiple digits
      const next = [...otpDigits];
      for (let i = 0; i < 6 && index + i < 6 && i < cleaned.length; i++) {
        next[index + i] = cleaned[i];
      }
      setOtpDigits(next);
      const nextFocus = Math.min(5, index + cleaned.length);
      otpRefs.current[nextFocus]?.focus();
      const joined = next.join('');
      if (joined.length === 6 && next.every((d) => d !== '')) {
        void submitOtpCode(joined);
      }
      return;
    }

    const next = [...otpDigits];
    next[index] = cleaned;
    setOtpDigits(next);

    if (index < 5) {
      otpRefs.current[index + 1]?.focus();
    }
    const joined = next.join('');
    if (joined.length === 6 && next.every((d) => d !== '')) {
      void submitOtpCode(joined);
    }
  }

  function handleOtpKeyDown(index: number, e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Backspace') {
      if (otpDigits[index]) {
        const next = [...otpDigits];
        next[index] = '';
        setOtpDigits(next);
      } else if (index > 0) {
        const next = [...otpDigits];
        next[index - 1] = '';
        setOtpDigits(next);
        otpRefs.current[index - 1]?.focus();
      }
      e.preventDefault();
    } else if (e.key === 'ArrowLeft' && index > 0) {
      otpRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < 5) {
      otpRefs.current[index + 1]?.focus();
    }
  }

  function handleOtpPaste(e: React.ClipboardEvent<HTMLInputElement>) {
    e.preventDefault();
    const digits = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!digits) return;
    const next = ['', '', '', '', '', ''];
    for (let i = 0; i < digits.length; i++) next[i] = digits[i];
    setOtpDigits(next);
    otpRefs.current[Math.min(5, digits.length - 1)]?.focus();
    if (digits.length === 6) {
      void submitOtpCode(digits);
    }
  }

  async function handleFirstLogin(e: React.FormEvent) {
    e.preventDefault();
    if (!portal) return;
    setError('');
    setLoading(true);
    try {
      const data = await authFirstLogin(
        portal,
        stripSpaces(firstUsername),
        firstPassword,
        keepSignedIn
      );
      try {
        window.localStorage.setItem(FIRST_LOGIN_KEY, 'true');
      } catch {
        // ignore storage errors
      }
      setFirstLoginUsed(true);
      setMemoryToken(data.token);
      onSuccess(data.bootstrap, data.token, data.keepSignedIn);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'İlk giriş alınmadı.';
      const alreadyUsed =
        /artıq\s+istifadə\s+olunub|ilk\s+giriş\s+haqqı/i.test(msg);
      if (alreadyUsed) {
        try {
          window.localStorage.setItem(FIRST_LOGIN_KEY, 'true');
        } catch {
          // ignore storage errors
        }
        setFirstLoginUsed(true);
        setMethod('gmail');
        const cleanedUser = stripSpaces(firstUsername);
        if (cleanedUser && !phoneUsername) {
          setPhoneUsername(cleanedUser);
        }
      }
      setError(msg);
    } finally {
      setLoading(false);
    }
  }

  async function handlePhoneLogin(e: React.FormEvent) {
    e.preventDefault();
    if (!portal) return;
    setError('');
    setLoading(true);
    try {
      const data = await authPhoneLogin(
        portal,
        stripSpaces(phoneUsername),
        phonePassword,
        phoneNumber,
        keepSignedIn
      );
      setMemoryToken(data.token);
      onSuccess(data.bootstrap, data.token, data.keepSignedIn);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Giriş alınmadı.');
    } finally {
      setLoading(false);
    }
  }

  const mm = String(Math.floor(countdownSec / 60)).padStart(2, '0');
  const ss = String(countdownSec % 60).padStart(2, '0');

  return (
    <div className="min-h-screen math-grid-bg flex flex-col">
      {/* Clean 3-zone top bar */}
      <header className="w-full max-w-6xl mx-auto px-6 py-5 flex items-center justify-between gap-8">
        <button
          type="button"
          onClick={() => resetPortal(null)}
          className="text-xl font-bold tracking-tight text-[#0F1F3D] flex items-center gap-2.5 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <span className="w-10 h-10 rounded-xl bg-white border border-[#E2ECF8] overflow-hidden flex items-center justify-center shrink-0">
            <img
              src="/assets/aistudio/logo_75915095.jpg"
              alt="AynurMath loqosu"
              className="w-full h-full object-contain scale-[1.18] translate-y-[-3%]"
            />
          </span>
          AynurMath
        </button>

        <div className="hidden sm:flex items-center gap-6 text-sm text-[#4A6182]">
          <span className="whitespace-nowrap shrink-0">Sınaq Nəticələri</span>
          <span className="whitespace-nowrap shrink-0">Hazırlıq Cədvəli</span>
          <span className="whitespace-nowrap shrink-0">Canlı Əlaqə</span>
        </div>

        <button
          type="button"
          onClick={() => resetPortal('parent')}
          className="px-4 py-2 rounded-lg bg-[#1D63ED] hover:bg-[#1650C4] text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Daxil ol
        </button>
      </header>

      <main className="flex-1 w-full max-w-6xl mx-auto px-6 pb-12 pt-4 flex flex-col justify-center gap-4">
        {!isSupabaseConfigured && (
          <div className="p-3.5 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] text-[#92400E] text-xs font-medium">
            Supabase bağlantısı qurulmayıb. Deploy ayarlarına <strong className="font-mono">VITE_SUPABASE_URL</strong> və{' '}
            <strong className="font-mono">VITE_SUPABASE_ANON_KEY</strong> dəyişənlərini əlavə edin.
          </div>
        )}
        <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          {/* Left architectural visual column */}
          <div className="lg:col-span-6 relative rounded-2xl overflow-hidden border border-[#DCE7F5] bg-white min-h-[280px] lg:min-h-[540px] flex flex-col justify-end">
            {!heroFailed ? (
              <img
                src="/src/assets/images/aynurmath_hero_visual_1798122272321.jpg"
                alt="AynurMath riyaziyyat studiyası"
                referrerPolicy="no-referrer"
                onError={() => setHeroFailed(true)}
                className="absolute inset-0 w-full h-full object-cover"
              />
            ) : (
              <div className="absolute inset-0 bg-gradient-to-br from-[#0B57D0] via-[#1D63ED] to-[#0F2C6B]" />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-[#0A1A3A]/85 via-[#0A1A3A]/35 to-transparent" />
            <div className="relative z-10 p-8 sm:p-10 text-white">
              <p className="text-xs font-medium tracking-wide text-[#BBD6FF] mb-3">
                Riyaziyyat Hazırlıq Platforması
              </p>
              <h1 className="text-3xl sm:text-4xl font-bold leading-tight text-balance mb-3">
                Nəticələr, cədvəl və ödənişlər bir yerdə.
              </h1>
              <p className="text-sm sm:text-base text-white/85 max-w-md leading-relaxed">
                Müəllimə, valideyn və şagirdlər üçün canlı sınaq nəticələri, şəxsi mesajlaşma və
                asan ödəniş nəzarəti.
              </p>
            </div>
          </div>

          {/* Right portal selection / login form */}
          <div className="lg:col-span-6 bg-white border border-[#DCE7F5] rounded-2xl p-6 sm:p-10 flex flex-col justify-center">
            {!portal ? (
              <div className="animate-fade-in-up">
                <p className="text-xs font-medium text-[#1D63ED] mb-2">Xoş gəlmisiniz</p>
                <h2 className="text-2xl sm:text-3xl font-bold text-[#0F1F3D] text-balance mb-2">
                  Giriş növünü seçin
                </h2>
                <p className="text-sm text-[#556C8F] mb-8">
                  Davam etmək üçün valideyn (və ya müəllimə) və ya şagird girişini seçin.
                </p>

                <div className="space-y-4">
                  <button
                    type="button"
                    onClick={() => resetPortal('parent')}
                    className="w-full group text-left p-6 rounded-xl border border-[#DCE7F5] hover:border-[#1D63ED] bg-[#F8FBFF] hover:bg-[#EFF5FF] transition-all flex items-center justify-between gap-4 cursor-pointer"
                  >
                    <div className="flex items-center gap-4">
                      <div className="w-12 h-12 rounded-xl bg-[#1D63ED] text-white flex items-center justify-center shrink-0">
                        <Users className="w-6 h-6" />
                      </div>
                      <div>
                        <div className="text-lg font-semibold text-[#0F1F3D]">Valideyn Girişi</div>
                        <div className="text-sm text-[#556C8F]">
                          Valideyn və müəllimə hesabı üçün giriş
                        </div>
                      </div>
                    </div>
                    <ArrowRight className="w-5 h-5 text-[#1D63ED] group-hover:translate-x-1 transition-transform shrink-0" />
                  </button>

                  <button
                    type="button"
                    onClick={() => resetPortal('student')}
                    className="w-full group text-left p-6 rounded-xl border border-[#DCE7F5] hover:border-[#1D63ED] bg-[#F8FBFF] hover:bg-[#EFF5FF] transition-all flex items-center justify-between gap-4 cursor-pointer"
                  >
                    <div className="flex items-center gap-4">
                      <div className="w-12 h-12 rounded-xl bg-[#0F2C6B] text-white flex items-center justify-center shrink-0">
                        <GraduationCap className="w-6 h-6" />
                      </div>
                      <div>
                        <div className="text-lg font-semibold text-[#0F1F3D]">Şagird Girişi</div>
                        <div className="text-sm text-[#556C8F]">
                          Sınaq nəticələri, cədvəl və müəllimə ilə əlaqə
                        </div>
                      </div>
                    </div>
                    <ArrowRight className="w-5 h-5 text-[#1D63ED] group-hover:translate-x-1 transition-transform shrink-0" />
                  </button>
                </div>

                <div className="mt-8 pt-6 border-t border-[#E8F0FA] flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#647B9E]">
                  <span className="flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-[#1D63ED]" />
                    OTP təsdiqli təhlükəsiz giriş
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>Canlı sinxronizasiya</span>
                </div>
              </div>
            ) : (
              <div className="animate-fade-in-up">
                <button
                  type="button"
                  onClick={() => {
                    if (gmailStep === 'otp') {
                      setGmailStep('profile_confirm');
                      setError('');
                    } else if (gmailStep === 'profile_confirm') {
                      setGmailStep('credentials');
                      setError('');
                    } else {
                      resetPortal(null);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-[#1D63ED] hover:text-[#1650C4] mb-5 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Geri qayıt
                </button>

                <div className="mb-5">
                  <p className="text-xs font-medium text-[#1D63ED] mb-1">
                    {portal === 'parent' ? 'Valideyn və Müəllimə Portalı' : 'Şagird Portalı'}
                  </p>
                  <h2 className="text-2xl font-bold text-[#0F1F3D]">
                    {portal === 'parent' ? 'Valideyn Girişi' : 'Şagird Girişi'}
                  </h2>
                </div>

                {/* Method Segmented Tabs (hide when in step 2/3 of Gmail flow) */}
                {gmailStep === 'credentials' && (
                  <div
                    className={`grid gap-1 p-1 bg-[#F0F5FC] rounded-xl mb-6 border border-[#E2ECF8] ${
                      firstLoginUsed ? 'grid-cols-2' : 'grid-cols-3'
                    }`}
                  >
                    {!firstLoginUsed && (
                      <button
                        type="button"
                        onClick={() => {
                          setMethod('first');
                          setError('');
                        }}
                        className={`py-2.5 px-2 rounded-lg text-xs sm:text-sm font-medium flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                          method === 'first'
                            ? 'bg-white text-[#1D63ED] shadow-sm'
                            : 'text-[#556C8F] hover:text-[#0F1F3D]'
                        }`}
                      >
                        <User className="w-3.5 h-3.5 shrink-0" />
                        İlk giriş
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={!firstLoginUsed && !teacherOverride}
                      onClick={() => {
                        if (!firstLoginUsed && !teacherOverride) return;
                        setMethod('gmail');
                        setError('');
                      }}
                      className={`py-2.5 px-2 rounded-lg text-xs sm:text-sm font-medium flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                        !firstLoginUsed && !teacherOverride
                          ? 'text-slate-400 opacity-60 cursor-not-allowed'
                          : method === 'gmail'
                          ? 'bg-white text-[#1D63ED] shadow-sm cursor-pointer'
                          : 'text-[#556C8F] hover:text-[#0F1F3D] cursor-pointer'
                      }`}
                    >
                      <Mail className="w-3.5 h-3.5 shrink-0" />
                      Gmail
                    </button>
                    <button
                      type="button"
                      disabled={!firstLoginUsed}
                      onClick={() => {
                        if (!firstLoginUsed) return;
                        setMethod('phone');
                        setError('');
                      }}
                      className={`py-2.5 px-2 rounded-lg text-xs sm:text-sm font-medium flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                        !firstLoginUsed
                          ? 'text-slate-400 opacity-60 cursor-not-allowed'
                          : method === 'phone'
                          ? 'bg-white text-[#1D63ED] shadow-sm cursor-pointer'
                          : 'text-[#556C8F] hover:text-[#0F1F3D] cursor-pointer'
                      }`}
                    >
                      <Phone className="w-3.5 h-3.5 shrink-0" />
                      Nömrə
                    </button>
                  </div>
                )}

                {error && (
                  <div className="mb-5 p-3.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] text-sm font-medium">
                    {error}
                  </div>
                )}

                {/* --- FIRST LOGIN (ONE-TIME USERNAME + PASSWORD) --- */}
                {method === 'first' && gmailStep === 'credentials' && (
                  <form onSubmit={handleFirstLogin} className="space-y-4">
                    <div className="p-3.5 rounded-xl bg-[#F4F8FD] border border-[#DCE7F5] text-xs text-[#385073] leading-relaxed">
                      Hər hesab üçün <strong>1 dəfəlik ilk giriş haqqı</strong>. İstifadə edilmədikcə
                      saxlanılır; 1 dəfə daxil olduqdan sonra ləğv edilir və sonrakı girişlər Gmail
                      (OTP) və ya telefon nömrəsi ilə aparılır.
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-[#243B5E] mb-1.5">
                        Hesab adı
                      </label>
                      <input
                        type="text"
                        required
                        value={firstUsername}
                        onKeyDown={blockSpaceKey}
                        onChange={(e) => setFirstUsername(stripSpaces(e.target.value))}
                        placeholder="İstifadəçi adınız"
                        className="w-full px-4 py-3 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] text-[#0F1F3D] placeholder:text-[#8DA2BE] focus:outline-none focus:border-[#1D63ED] focus:ring-2 focus:ring-[#1D63ED]/15 text-sm"
                      />
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-[#243B5E] mb-1.5">
                        Şifrə
                      </label>
                      <div className="relative">
                        <input
                          type={showPassword ? 'text' : 'password'}
                          required
                          value={firstPassword}
                          onChange={(e) => setFirstPassword(e.target.value)}
                          placeholder="Şifrənizi daxil edin"
                          className="w-full px-4 py-3 pr-11 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] text-[#0F1F3D] placeholder:text-[#8DA2BE] focus:outline-none focus:border-[#1D63ED] focus:ring-2 focus:ring-[#1D63ED]/15 text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((p) => !p)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-[#647B9E] hover:text-[#1D63ED] p-1 cursor-pointer"
                          aria-label="Şifrəni göstər"
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <label className="flex items-center gap-2.5 text-sm text-slate-400 cursor-not-allowed select-none pt-1">
                      <input
                        type="checkbox"
                        checked={true}
                        disabled
                        readOnly
                        className="w-4 h-4 rounded border-slate-300 text-slate-400 accent-slate-400 opacity-70 cursor-not-allowed"
                      />
                      Hesabı açıq tut
                    </label>

                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full py-3.5 px-5 rounded-xl bg-[#1D63ED] hover:bg-[#1650C4] disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      {loading ? 'Daxil olunur...' : 'Daxil ol'}
                      {!loading && <ArrowRight className="w-4 h-4" />}
                    </button>

                    {portal === 'parent' && !firstLoginUsed && (
                      <div className="pt-1 text-center">
                        <button
                          type="button"
                          onClick={() => {
                            setTeacherOverride(true);
                            setMethod('gmail');
                            setError('');
                          }}
                          className="text-xs text-[#647B9E] hover:text-[#1D63ED] hover:underline cursor-pointer"
                        >
                          Müəllimə hesabı ilə (OTP) daxil ol
                        </button>
                      </div>
                    )}
                  </form>
                )}

                {/* --- GMAIL LOGIN FLOW --- */}
                {method === 'gmail' && gmailStep === 'credentials' && (
                  <form onSubmit={handleGmailCheck} className="space-y-4">
                    <div>
                      <label className="block text-sm font-medium text-[#243B5E] mb-1.5">
                        Gmail ünvanı
                      </label>
                      <input
                        type="email"
                        required
                        value={email}
                        onKeyDown={blockSpaceKey}
                        onChange={(e) => setEmail(stripSpaces(e.target.value))}
                        placeholder="example@gmail.com"
                        className="w-full px-4 py-3 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] text-[#0F1F3D] placeholder:text-[#8DA2BE] focus:outline-none focus:border-[#1D63ED] focus:ring-2 focus:ring-[#1D63ED]/15 text-sm"
                      />
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-[#243B5E] mb-1.5">
                        Şifrə
                      </label>
                      <div className="relative">
                        <input
                          type={showPassword ? 'text' : 'password'}
                          required
                          value={gmailPassword}
                          onChange={(e) => setGmailPassword(e.target.value)}
                          placeholder="Şifrənizi daxil edin"
                          className="w-full px-4 py-3 pr-11 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] text-[#0F1F3D] placeholder:text-[#8DA2BE] focus:outline-none focus:border-[#1D63ED] focus:ring-2 focus:ring-[#1D63ED]/15 text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((p) => !p)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-[#647B9E] hover:text-[#1D63ED] p-1 cursor-pointer"
                          aria-label="Şifrəni göstər"
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <label className="flex items-center gap-2.5 text-sm text-slate-400 cursor-not-allowed select-none pt-1">
                      <input
                        type="checkbox"
                        checked={true}
                        disabled
                        readOnly
                        className="w-4 h-4 rounded border-slate-300 text-slate-400 accent-slate-400 opacity-70 cursor-not-allowed"
                      />
                      Hesabı açıq tut
                    </label>

                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full py-3.5 px-5 rounded-xl bg-[#1D63ED] hover:bg-[#1650C4] disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      {loading ? 'Yoxlanılır...' : 'Növbəti'}
                      {!loading && <ArrowRight className="w-4 h-4" />}
                    </button>
                  </form>
                )}

                {method === 'gmail' && gmailStep === 'profile_confirm' && previewUser && (
                  <div className="space-y-6 animate-fade-in-up">
                    <div className="p-6 rounded-2xl bg-[#F4F8FD] border border-[#DCE7F5] flex flex-col items-center text-center">
                      <Avatar src={previewUser.avatarUrl} name={previewUser.username} size="xl" />
                      <div className="mt-4 text-xl font-bold text-[#0F1F3D]">
                        {previewUser.username}
                      </div>
                      <div className="text-sm text-[#556C8F] mt-0.5">{previewUser.email}</div>
                      <div className="mt-2 text-xs font-medium text-[#1D63ED]">
                        {previewUser.role === 'teacher'
                          ? 'Müəllimə (Admin) Hesabı'
                          : previewUser.role === 'parent'
                          ? 'Valideyn Hesabı'
                          : 'Şagird Hesabı'}
                      </div>
                    </div>

                    <p className="text-sm text-[#556C8F] text-center">
                      Təsdiq üçün Gmail ünvanınıza birdəfəlik 6 rəqəmli OTP şifrə göndəriləcək.
                    </p>

                    <button
                      type="button"
                      disabled={loading}
                      onClick={handleSendOtp}
                      className="w-full py-3.5 px-5 rounded-xl bg-[#1D63ED] hover:bg-[#1650C4] disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <KeyRound className="w-4 h-4" />
                      {loading ? 'Göndərilir...' : 'OTP kod göndər'}
                    </button>
                  </div>
                )}

                {method === 'gmail' && gmailStep === 'otp' && otpMeta && (
                  <div className="space-y-5 animate-fade-in-up">
                    <div className="flex items-center gap-3 p-3 rounded-xl bg-[#F4F8FD] border border-[#DCE7F5]">
                      <Avatar
                        src={previewUser?.avatarUrl}
                        name={previewUser?.username || 'A'}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[#0F1F3D] truncate">
                          {previewUser?.username}
                        </div>
                        <div className="text-xs text-[#556C8F] truncate">{otpMeta.email}</div>
                      </div>
                    </div>

                    <div className="rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] p-4 text-sm text-[#065F46] flex items-start gap-2.5">
                      <CheckCircle2 className="w-5 h-5 mt-0.5 shrink-0" />
                      <div className="space-y-1">
                        <div>
                          6 rəqəmli OTP kod birbaşa <strong>{otpMeta.email}</strong> ünvanına
                          göndərildi.
                        </div>
                        <div className="text-xs text-[#047857]">
                          Gmail gələn qutusunu (və ya Spam qovluğunu) yoxlayın. Kod saat{' '}
                          <strong className="font-mono tabular-nums">{otpMeta.timeLabel}</strong>{' '}
                          -dək (5 dəqiqə) aktivdir.
                        </div>
                      </div>
                    </div>

                    {/* 6 Separate OTP digit boxes with auto-advance & auto-backspace */}
                    <div>
                      <label className="block text-sm font-medium text-[#243B5E] mb-2.5 text-center">
                        6 rəqəmli OTP kodu daxil edin
                      </label>
                      <div className="grid grid-cols-6 gap-2 sm:gap-3">
                        {otpDigits.map((digit, idx) => (
                          <input
                            key={idx}
                            ref={(el) => {
                              otpRefs.current[idx] = el;
                            }}
                            type="text"
                            inputMode="numeric"
                            maxLength={6}
                            value={digit}
                            onChange={(e) => handleOtpDigitChange(idx, e.target.value)}
                            onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                            onPaste={handleOtpPaste}
                            aria-label={`OTP rəqəmi ${idx + 1}`}
                            className="w-full h-13 sm:h-14 text-center font-mono text-2xl font-semibold text-[#0F1F3D] tabular-nums rounded-xl border border-[#CBD9EE] bg-[#F8FBFF] focus:bg-white focus:border-[#1D63ED] focus:ring-2 focus:ring-[#1D63ED]/20 focus:outline-none transition-colors"
                          />
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#556C8F]">
                      <span className="font-mono tabular-nums">
                        Qalan vaxt: {mm}:{ss} · Göndərmə: {otpMeta.otpSendsUsed}/{otpMeta.otpSendsMax}
                      </span>
                      <button
                        type="button"
                        disabled={loading || otpMeta.otpSendsUsed >= otpMeta.otpSendsMax}
                        onClick={handleSendOtp}
                        className="font-medium text-[#1D63ED] hover:underline disabled:text-slate-400 disabled:no-underline disabled:cursor-not-allowed cursor-pointer"
                      >
                        {otpMeta.otpSendsUsed >= otpMeta.otpSendsMax
                          ? 'Limit doldu (2/2)'
                          : 'Kodu yenidən göndər'}
                      </button>
                    </div>

                    <button
                      type="button"
                      disabled={loading || otpDigits.some((d) => !d)}
                      onClick={() => submitOtpCode(otpDigits.join(''))}
                      className="w-full py-3.5 px-5 rounded-xl bg-[#1D63ED] hover:bg-[#1650C4] disabled:opacity-50 text-white font-semibold text-sm transition-colors cursor-pointer"
                    >
                      {loading ? 'Təsdiqlənir...' : 'Təsdiqlə və daxil ol'}
                    </button>
                  </div>
                )}

                {/* --- PHONE LOGIN FLOW --- */}
                {method === 'phone' && (
                  <form onSubmit={handlePhoneLogin} className="space-y-4">
                    <div>
                      <label className="block text-sm font-medium text-[#243B5E] mb-1.5">
                        Hesab adı
                      </label>
                      <input
                        type="text"
                        required
                        value={phoneUsername}
                        onKeyDown={blockSpaceKey}
                        onChange={(e) => setPhoneUsername(stripSpaces(e.target.value))}
                        placeholder="İstifadəçi adınız"
                        className="w-full px-4 py-3 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] text-[#0F1F3D] placeholder:text-[#8DA2BE] focus:outline-none focus:border-[#1D63ED] focus:ring-2 focus:ring-[#1D63ED]/15 text-sm"
                      />
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-[#243B5E] mb-1.5">
                        Şifrə
                      </label>
                      <div className="relative">
                        <input
                          type={showPassword ? 'text' : 'password'}
                          required
                          value={phonePassword}
                          onChange={(e) => setPhonePassword(e.target.value)}
                          placeholder="Şifrənizi daxil edin"
                          className="w-full px-4 py-3 pr-11 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] text-[#0F1F3D] placeholder:text-[#8DA2BE] focus:outline-none focus:border-[#1D63ED] focus:ring-2 focus:ring-[#1D63ED]/15 text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((p) => !p)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-[#647B9E] hover:text-[#1D63ED] p-1 cursor-pointer"
                          aria-label="Şifrəni göstər"
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-[#243B5E] mb-1.5">
                        Telefon nömrəsi (xx-xxx-xx-xx)
                      </label>
                      <input
                        type="tel"
                        required
                        value={phoneNumber}
                        onKeyDown={blockSpaceKey}
                        onChange={(e) => setPhoneNumber(formatPhoneAZ(e.target.value))}
                        placeholder="60-579-65-91"
                        maxLength={12}
                        className="w-full px-4 py-3 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] text-[#0F1F3D] font-mono tabular-nums placeholder:text-[#8DA2BE] focus:outline-none focus:border-[#1D63ED] focus:ring-2 focus:ring-[#1D63ED]/15 text-sm"
                      />
                    </div>

                    <label className="flex items-center gap-2.5 text-sm text-slate-400 cursor-not-allowed select-none pt-1">
                      <input
                        type="checkbox"
                        checked={true}
                        disabled
                        readOnly
                        className="w-4 h-4 rounded border-slate-300 text-slate-400 accent-slate-400 opacity-70 cursor-not-allowed"
                      />
                      Hesabı açıq tut
                    </label>

                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full py-3.5 px-5 rounded-xl bg-[#1D63ED] hover:bg-[#1650C4] disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      {loading ? 'Daxil olunur...' : 'Daxil ol'}
                      {!loading && <ArrowRight className="w-4 h-4" />}
                    </button>
                  </form>
                )}
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
