import { useRef, useState } from 'react';
import { Camera, CheckCircle2, KeyRound, Mail, Phone, Save, User } from 'lucide-react';
import type { BootstrapPayload, PublicUser } from '../shared/types';
import { formatPhoneAZ, stripSpaces } from '../shared/types';
import { apiRequest, blockSpaceKey, resizeImageToDataUrl } from '../lib/api';
import { Avatar } from './Avatar';

interface ProfilePanelProps {
  user: PublicUser;
  onSync: (b: BootstrapPayload) => void;
}

export function ProfilePanel({ user, onSync }: ProfilePanelProps) {
  const [username, setUsername] = useState(user.username);
  const [fullName, setFullName] = useState(user.fullName);
  const [email, setEmail] = useState(user.email);
  const [phone, setPhone] = useState(user.phone);
  const [newPassword, setNewPassword] = useState('');

  const [savingField, setSavingField] = useState<string | null>(null);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  async function savePatch(fieldKey: string, payload: Record<string, string>) {
    setFeedback(null);
    setSavingField(fieldKey);
    try {
      const res = await apiRequest<{ ok: boolean; bootstrap: BootstrapPayload }>('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      onSync(res.bootstrap);
      if (fieldKey === 'password') setNewPassword('');
      setFeedback({ type: 'ok', text: 'Məlumat uğurla yadda saxlanıldı.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Xəta baş verdi.' });
    } finally {
      setSavingField(null);
    }
  }

  async function handleAvatarChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setFeedback(null);
    setUploadingAvatar(true);
    try {
      const dataUrl = await resizeImageToDataUrl(file, 256);
      const res = await apiRequest<{ ok: boolean; bootstrap: BootstrapPayload }>(
        '/api/profile/avatar',
        {
          method: 'POST',
          body: JSON.stringify({ dataUrl }),
        }
      );
      onSync(res.bootstrap);
      setFeedback({ type: 'ok', text: 'Profil şəkli yeniləndi.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Şəkil yüklənmədi.' });
    } finally {
      setUploadingAvatar(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  return (
    <div className="max-w-3xl space-y-6 animate-fade-in-up">
      <div className="bg-white border border-[#DCE7F5] rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
        <div className="flex items-center gap-5">
          <div className="relative">
            <Avatar src={user.avatarUrl} name={user.username} size="xl" />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={uploadingAvatar}
              className="absolute -bottom-1 -right-1 w-8 h-8 rounded-full bg-[#1D63ED] hover:bg-[#1650C4] text-white flex items-center justify-center border-2 border-white cursor-pointer"
              title="Profil şəkli yüklə"
            >
              <Camera className="w-4 h-4" />
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleAvatarChange}
              className="hidden"
            />
          </div>

          <div>
            <h2 className="text-xl font-bold text-[#0F1F3D]">{user.username}</h2>
            <p className="text-sm text-[#556C8F] mt-0.5">
              {user.role === 'teacher'
                ? 'Müəllimə (Admin) Hesabı'
                : user.role === 'parent'
                ? 'Valideyn Hesabı'
                : 'Şagird Hesabı'}
              {user.email ? ` · ${user.email}` : ''}
            </p>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={uploadingAvatar}
              className="mt-2.5 text-xs font-medium text-[#1D63ED] hover:underline cursor-pointer"
            >
              {uploadingAvatar ? 'Yüklənir...' : 'Profil şəklini dəyiş'}
            </button>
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

      {/* Mandatory fields section */}
      <div className="bg-white border border-[#DCE7F5] rounded-2xl divide-y divide-[#EDF3FB]">
        {/* Full Name */}
        <div className="p-6">
          <label className="block text-sm font-semibold text-[#0F1F3D] mb-1">Ad və Soyad</label>
          <p className="text-xs text-[#647B9E] mb-3">
            Siyahılarda və ödənişlərdə görünən tam adınız.
          </p>
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Ad Soyad"
              className="flex-1 px-4 py-2.5 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] text-sm focus:outline-none focus:border-[#1D63ED]"
            />
            <button
              type="button"
              disabled={savingField === 'fullName'}
              onClick={() => savePatch('fullName', { fullName })}
              className="px-5 py-2.5 rounded-xl bg-[#EFF5FF] hover:bg-[#DCE9FD] text-[#1D63ED] text-sm font-semibold flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <Save className="w-4 h-4" />
              Yadda saxla
            </button>
          </div>
        </div>

        {/* Username (NO spaces allowed) */}
        <div className="p-6" data-onboard="field-username">
          <div className="flex items-center justify-between mb-1">
            <label className="text-sm font-semibold text-[#0F1F3D] flex items-center gap-2">
              <User className="w-4 h-4 text-[#1D63ED]" />
              İstifadəçi adı
            </label>
            {user.onboarding.usernameChanged && (
              <span className="text-xs font-medium text-[#059669]">Təsdiqlənib</span>
            )}
          </div>
          <p className="text-xs text-[#647B9E] mb-3">
            Məcburidir · boşluq qoymaq olmaz (boşluq düyməsi bloklanıb).
          </p>
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              value={username}
              onKeyDown={blockSpaceKey}
              onChange={(e) => setUsername(stripSpaces(e.target.value))}
              placeholder="yeni_istifadeci"
              className="flex-1 px-4 py-2.5 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] text-sm focus:outline-none focus:border-[#1D63ED]"
            />
            <button
              type="button"
              disabled={savingField === 'username'}
              onClick={() => savePatch('username', { username })}
              className="px-5 py-2.5 rounded-xl bg-[#1D63ED] hover:bg-[#1650C4] text-white text-sm font-semibold flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <Save className="w-4 h-4" />
              {savingField === 'username' ? 'Saxlanılır...' : 'Yadda saxla'}
            </button>
          </div>
        </div>

        {/* Gmail (NO spaces allowed) */}
        <div className="p-6" data-onboard="field-email">
          <div className="flex items-center justify-between mb-1">
            <label className="text-sm font-semibold text-[#0F1F3D] flex items-center gap-2">
              <Mail className="w-4 h-4 text-[#1D63ED]" />
              Gmail ünvanı
            </label>
            {user.onboarding.emailAdded && (
              <span className="text-xs font-medium text-[#059669]">Təsdiqlənib</span>
            )}
          </div>
          <p className="text-xs text-[#647B9E] mb-3">
            OTP kod ilə giriş üçün vacibdir · boşluq qoymaq olmaz.
          </p>
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="email"
              value={email}
              onKeyDown={blockSpaceKey}
              onChange={(e) => setEmail(stripSpaces(e.target.value))}
              placeholder="example@gmail.com"
              className="flex-1 px-4 py-2.5 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] text-sm focus:outline-none focus:border-[#1D63ED]"
            />
            <button
              type="button"
              disabled={savingField === 'email'}
              onClick={() => savePatch('email', { email })}
              className="px-5 py-2.5 rounded-xl bg-[#1D63ED] hover:bg-[#1650C4] text-white text-sm font-semibold flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <Save className="w-4 h-4" />
              {savingField === 'email' ? 'Saxlanılır...' : 'Yadda saxla'}
            </button>
          </div>
        </div>

        {/* Phone Number (xx-xxx-xx-xx, NO spaces allowed) */}
        <div className="p-6" data-onboard="field-phone">
          <div className="flex items-center justify-between mb-1">
            <label className="text-sm font-semibold text-[#0F1F3D] flex items-center gap-2">
              <Phone className="w-4 h-4 text-[#1D63ED]" />
              Telefon nömrəsi
            </label>
            {user.onboarding.phoneAdded && (
              <span className="text-xs font-medium text-[#059669]">Təsdiqlənib</span>
            )}
          </div>
          <p className="text-xs text-[#647B9E] mb-3">
            Format: xx-xxx-xx-xx (tirelər avtomatik qoyulur, boşluq qoymaq olmaz).
          </p>
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="tel"
              value={phone}
              onKeyDown={blockSpaceKey}
              onChange={(e) => setPhone(formatPhoneAZ(e.target.value))}
              placeholder="60-579-65-91"
              maxLength={12}
              className="flex-1 px-4 py-2.5 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] font-mono tabular-nums text-sm focus:outline-none focus:border-[#1D63ED]"
            />
            <button
              type="button"
              disabled={savingField === 'phone'}
              onClick={() => savePatch('phone', { phone })}
              className="px-5 py-2.5 rounded-xl bg-[#1D63ED] hover:bg-[#1650C4] text-white text-sm font-semibold flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <Save className="w-4 h-4" />
              {savingField === 'phone' ? 'Saxlanılır...' : 'Yadda saxla'}
            </button>
          </div>
        </div>

        {/* Password (NO spaces allowed) */}
        <div className="p-6" data-onboard="field-password">
          <div className="flex items-center justify-between mb-1">
            <label className="text-sm font-semibold text-[#0F1F3D] flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#1D63ED]" />
              Şifrəni dəyiş
            </label>
            {user.onboarding.passwordChanged && (
              <span className="text-xs font-medium text-[#059669]">Təsdiqlənib</span>
            )}
          </div>
          <p className="text-xs text-[#647B9E] mb-3">
            Ən azı 4 simvol · boşluq qoymaq olmaz.
          </p>
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="password"
              value={newPassword}
              onKeyDown={blockSpaceKey}
              onChange={(e) => setNewPassword(stripSpaces(e.target.value))}
              placeholder="Yeni şifrənizi daxil edin"
              className="flex-1 px-4 py-2.5 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] text-sm focus:outline-none focus:border-[#1D63ED]"
            />
            <button
              type="button"
              disabled={savingField === 'password' || newPassword.length < 4}
              onClick={() => savePatch('password', { password: newPassword })}
              className="px-5 py-2.5 rounded-xl bg-[#1D63ED] hover:bg-[#1650C4] disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <Save className="w-4 h-4" />
              {savingField === 'password' ? 'Saxlanılır...' : 'Yadda saxla'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
