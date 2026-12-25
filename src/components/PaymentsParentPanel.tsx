import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Send,
  Smartphone,
} from 'lucide-react';
import {
  computePaymentWindow,
  type BootstrapPayload,
  type PaymentMethod,
} from '../shared/types';
import { copyToClipboard, formatDateTimeAZ, formatDurationAZ } from '../lib/api';
import { submitPayment } from '../lib/supabaseService';

interface PaymentsParentPanelProps {
  data: BootstrapPayload;
  onSync: (b: BootstrapPayload) => void;
}

export function PaymentsParentPanel({ data, onSync }: PaymentsParentPanelProps) {
  const [method, setMethod] = useState<PaymentMethod>('m10');
  const [lastFour, setLastFour] = useState('');
  const [parentFullName, setParentFullName] = useState(data.user.fullName || '');
  const [studentFullName, setStudentFullName] = useState(() => {
    const firstChild = data.users.find((u) => data.user.linkedStudentIds.includes(u.id));
    return firstChild?.fullName || firstChild?.username || '';
  });
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [nowMs, setNowMs] = useState(Date.now());

  const summary = data.paymentSummary;

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(id);
  }, []);

  async function handleCopy(key: string, value: string) {
    const ok = await copyToClipboard(value);
    if (ok) {
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setSubmitting(true);
    try {
      const res = await submitPayment({
        method,
        parentFullName: parentFullName.trim(),
        studentFullName: studentFullName.trim(),
        lastFourDigits: method === 'cash' ? '' : lastFour.replace(/\D/g, '').slice(0, 4),
        note: note.trim(),
      });
      setLastFour('');
      setNote('');
      onSync(res.bootstrap);
      setFeedback({
        type: 'ok',
        text: 'Ödəniş məlumatları müəlliməyə göndərildi. Təsdiq edildikdə sizə bildirim gələcək.',
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Xəta baş verdi.' });
    } finally {
      setSubmitting(false);
    }
  }

  const remainingMs = summary ? Math.max(0, new Date(summary.graceEndsAt).getTime() - nowMs) : 0;
  const paymentWindow = summary
    ? computePaymentWindow(summary.dueDay, summary.status)
    : { canPay: false, windowOpensDate: '', dueDate: '', daysUntilDue: 0 };
  const canPay = summary ? (summary.canPay ?? paymentWindow.canPay) : true;
  const windowOpensAt = summary?.windowOpensAt || paymentWindow.windowOpensDate;
  const daysUntilDue = summary?.daysUntilDue ?? paymentWindow.daysUntilDue;

  return (
    <div className="space-y-6 animate-fade-in-up">
      {/* Status Summary Row */}
      {summary && (
        <div
          className={`rounded-2xl border p-6 flex flex-col md:flex-row md:items-center justify-between gap-4 ${
            summary.status === 'paid'
              ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]'
              : summary.status === 'pending'
              ? 'bg-[#EFF5FF] border-[#BFDBFE] text-[#1E3A8A]'
              : !canPay
              ? 'bg-[#F1F5F9] border-[#CBD5E1] text-[#475569]'
              : 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]'
          }`}
        >
          <div className="flex items-start gap-3.5">
            {summary.status === 'paid' ? (
              <CheckCircle2 className="w-6 h-6 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-6 h-6 shrink-0 mt-0.5" />
            )}
            <div>
              <h3 className="text-base font-bold">
                {summary.status === 'paid'
                  ? 'Bu ayın ödənişi ödənilib (bağlıdır)'
                  : summary.status === 'pending'
                  ? 'Ödəniş müəllimə təsdiqindədir'
                  : !canPay
                  ? 'Ödəniş hələ açılmayıb'
                  : summary.isOverdue
                  ? 'Ödəniş gecikib — ödənilənə qədər açıqdır'
                  : daysUntilDue > 0
                  ? `Ödəniş açıqdır (ödəniş gününə ${daysUntilDue} gün qalıb)`
                  : 'Ödəniş günü çatdı — ödəniş edin'}
              </h3>
              <p className="text-sm opacity-90 mt-0.5">
                Ödəniş günü: <strong className="font-mono">Hər ayın {summary.dueDay}-i</strong>{' '}
                <span className="opacity-75 font-mono text-xs">({summary.dueDate})</span>
                {!canPay && summary.status === 'due' && windowOpensAt && (
                  <>
                    {' · '}Ödəniş günü <strong>3 gün əvvəl</strong> açılacaq:{' '}
                    <strong className="font-mono tabular-nums">{windowOpensAt}</strong>
                  </>
                )}
                {summary.status === 'paid' && (
                  <>
                    {' · '}Növbəti ayın ödəniş günündən 3 gün əvvəl yenidən açılacaq.
                  </>
                )}
                {canPay && summary.status === 'due' && (
                  <>
                    {' · '}Möhlət sonuna qalan:{' '}
                    <strong className="font-mono tabular-nums">
                      {formatDurationAZ(remainingMs)}
                    </strong>
                  </>
                )}
              </p>
            </div>
          </div>
          <div className="text-right shrink-0">
            <div className="text-xs opacity-75">Aylıq məbləğ</div>
            <div className="text-3xl font-bold font-mono tabular-nums">{summary.amount} ₼</div>
          </div>
        </div>
      )}

      {/* Payment Methods Card */}
      <div className="bg-white border border-[#DCE7F5] rounded-2xl p-6 space-y-6">
        <div>
          <h3 className="text-lg font-bold text-[#0F1F3D]">Ödəniş et</h3>
          <p className="text-sm text-[#556C8F] mt-0.5">
            m10, kart hesabı və ya nağd ödəniş üsulunu seçin.
          </p>
        </div>

        {/* 3 Method Tabs */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {[
            { id: 'm10' as const, label: 'm10 ilə ödəniş', icon: Smartphone },
            { id: 'card' as const, label: 'Kart hesabına ödəniş', icon: CreditCard },
            { id: 'cash' as const, label: 'Nağd ödəniş', icon: Banknote },
          ].map((item) => {
            const Icon = item.icon;
            const active = method === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setMethod(item.id);
                  setFeedback(null);
                }}
                className={`p-4 rounded-xl border text-left flex items-center gap-3 transition-all cursor-pointer ${
                  active
                    ? 'border-[#1D63ED] bg-[#EFF5FF] text-[#1D63ED]'
                    : 'border-[#DCE7F5] bg-[#FBFDFF] text-[#385073] hover:border-[#A8C5EC]'
                }`}
              >
                <Icon className="w-5 h-5 shrink-0" />
                <span className="text-sm font-semibold">{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Account details to pay with Copy button */}
        {method === 'm10' && (
          <div className="p-5 rounded-xl bg-[#F4F8FD] border border-[#DCE7F5] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="text-xs font-medium text-[#1D63ED] mb-1">
                Ödəniş edin · Müəllimənin m10 nömrəsi
              </div>
              <div className="font-mono text-2xl font-bold text-[#0F1F3D] tabular-nums">
                {data.settings.m10Number}
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleCopy('m10', data.settings.m10Number)}
              className="px-4 py-2.5 rounded-xl bg-white border border-[#CBD9EE] hover:border-[#1D63ED] text-sm font-semibold text-[#0F1F3D] flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
            >
              {copiedKey === 'm10' ? (
                <>
                  <Check className="w-4 h-4 text-[#059669]" /> Kopyalandı
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4 text-[#1D63ED]" /> Kopyala
                </>
              )}
            </button>
          </div>
        )}

        {method === 'card' && (
          <div className="p-5 rounded-xl bg-[#F4F8FD] border border-[#DCE7F5] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="text-xs font-medium text-[#1D63ED] mb-1">
                Ödəniş edin · Müəllimənin kart nömrəsi
              </div>
              <div className="font-mono text-xl sm:text-2xl font-bold text-[#0F1F3D] tabular-nums break-all">
                {data.settings.cardNumber || 'Kart nömrəsi hələ əlavə edilməyib'}
              </div>
            </div>
            {data.settings.cardNumber && (
              <button
                type="button"
                onClick={() => handleCopy('card', data.settings.cardNumber)}
                className="px-4 py-2.5 rounded-xl bg-white border border-[#CBD9EE] hover:border-[#1D63ED] text-sm font-semibold text-[#0F1F3D] flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
              >
                {copiedKey === 'card' ? (
                  <>
                    <Check className="w-4 h-4 text-[#059669]" /> Kopyalandı
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4 text-[#1D63ED]" /> Kopyala
                  </>
                )}
              </button>
            )}
          </div>
        )}

        {method === 'cash' && (
          <div className="p-4 rounded-xl bg-[#F4F8FD] border border-[#DCE7F5] text-sm text-[#385073]">
            Nağd ödəniş etdikdən sonra aşağıdakı məlumatları dolduraraq müəlliməyə{' '}
            <strong>&ldquo;Nağd ödəniş etdim&rdquo;</strong> mesajını göndərin.
          </div>
        )}

        {feedback && (
          <div
            className={`p-3.5 rounded-xl text-sm font-medium border ${
              feedback.type === 'ok'
                ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]'
                : 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
            }`}
          >
            {feedback.text}
          </div>
        )}

        <form onSubmit={handleSubmit} className={`space-y-4 ${!canPay ? 'opacity-65' : ''}`}>
          {!canPay && summary && (
            <div className="p-3.5 rounded-xl bg-slate-100 border border-slate-200 text-slate-600 text-xs font-medium">
              {summary.status === 'paid'
                ? 'Bu ayın ödənişi tamamlandığı üçün ödəniş düyməsi bağlanıb.'
                : summary.status === 'pending'
                ? 'Ödənişiniz hazırda müəllimə təsdiqində olduğu üçün gözləyin.'
                : `Ödəniş yalnız ödəniş günündən 3 gün əvvəl (${windowOpensAt}) və ödəniş günündə (ödənilənə qədər) açıq olur.`}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-[#243B5E] mb-1.5">
                Valideynin ad və soyadı *
              </label>
              <input
                type="text"
                required
                disabled={!canPay}
                value={parentFullName}
                onChange={(e) => setParentFullName(e.target.value)}
                placeholder="Məs: Əliyev Rəşad"
                className="w-full px-4 py-2.5 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed text-sm focus:outline-none focus:border-[#1D63ED]"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-[#243B5E] mb-1.5">
                Şagirdin ad və soyadı *
              </label>
              <input
                type="text"
                required
                disabled={!canPay}
                value={studentFullName}
                onChange={(e) => setStudentFullName(e.target.value)}
                placeholder="Məs: Əliyev Murad"
                className="w-full px-4 py-2.5 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed text-sm focus:outline-none focus:border-[#1D63ED]"
              />
            </div>
          </div>

          {(method === 'm10' || method === 'card') && (
            <div>
              <label className="block text-sm font-medium text-[#243B5E] mb-1.5">
                {method === 'm10'
                  ? 'm10 nömrənizin son 4 rəqəmi *'
                  : 'Kart hesabınızın son 4 rəqəmi *'}
              </label>
              <input
                type="text"
                required
                disabled={!canPay}
                inputMode="numeric"
                maxLength={4}
                value={lastFour}
                onChange={(e) => setLastFour(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="1234"
                className="w-full sm:w-56 px-4 py-2.5 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed font-mono text-lg tracking-widest tabular-nums focus:outline-none focus:border-[#1D63ED]"
              />
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-[#243B5E] mb-1.5">
              Əlavə qeyd (istəyə bağlı)
            </label>
            <input
              type="text"
              disabled={!canPay}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Müəllimə üçün qeyd"
              className="w-full px-4 py-2.5 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed text-sm focus:outline-none focus:border-[#1D63ED]"
            />
          </div>

          <button
            type="submit"
            disabled={submitting || !canPay}
            className={`px-6 py-3 rounded-xl text-sm font-semibold flex items-center gap-2 transition-colors ${
              !canPay
                ? 'bg-slate-200 text-slate-500 cursor-not-allowed'
                : 'bg-[#1D63ED] hover:bg-[#1650C4] disabled:opacity-60 text-white cursor-pointer'
            }`}
          >
            <Send className="w-4 h-4" />
            {summary?.status === 'paid'
              ? 'Ödənilib (bağlıdır)'
              : summary?.status === 'pending'
              ? 'Təsdiq gözlənilir'
              : !canPay
              ? `Bağlıdır (${windowOpensAt} tarixində açılacaq)`
              : submitting
              ? 'Göndərilir...'
              : method === 'cash'
              ? 'Nağd ödəniş etdim — Göndər'
              : 'Göndər'}
          </button>
        </form>
      </div>

      {/* Submission history */}
      <div className="bg-white border border-[#DCE7F5] rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E6EFFA]">
          <h3 className="text-base font-bold text-[#0F1F3D]">Ödəniş tarixçəsi</h3>
        </div>
        {data.payments.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#647B9E]">
            Hələ ödəniş qeydi yoxdur.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[#F8FBFF] text-[#556C8F] text-xs">
                <tr>
                  <th className="text-left px-5 py-3 font-medium">Tarix</th>
                  <th className="text-left px-5 py-3 font-medium">Üsul</th>
                  <th className="text-left px-5 py-3 font-medium">Şagird</th>
                  <th className="text-right px-5 py-3 font-medium">Məbləğ</th>
                  <th className="text-left px-5 py-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF3FB]">
                {data.payments.map((p) => (
                  <tr key={p.id}>
                    <td className="px-5 py-3 font-mono text-xs tabular-nums text-[#4A6182]">
                      {formatDateTimeAZ(p.createdAt)}
                    </td>
                    <td className="px-5 py-3 text-[#0F1F3D]">
                      {p.method === 'm10' ? 'm10' : p.method === 'card' ? 'Kart' : 'Nağd'}
                      {p.lastFourDigits && (
                        <span className="text-xs font-mono text-[#647B9E] ml-1.5">
                          ····{p.lastFourDigits}
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3 text-[#385073]">{p.studentFullName}</td>
                    <td className="px-5 py-3 text-right font-mono font-semibold tabular-nums text-[#0F1F3D]">
                      {p.amount} ₼
                    </td>
                    <td className="px-5 py-3 font-medium">
                      {p.status === 'approved' || p.status === 'marked_paid' ? (
                        <span className="text-[#059669]">Təsdiqlənib</span>
                      ) : p.status === 'rejected' ? (
                        <span className="text-[#DC2626]">Rədd edilib</span>
                      ) : (
                        <span className="text-[#1D63ED]">Gözləmədə</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
