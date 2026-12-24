import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Calendar,
  ClipboardList,
  CreditCard,
  Lock,
  LogOut,
  Menu,
  MessageCircle,
  User,
  Users,
  X,
} from 'lucide-react';
import type { BootstrapPayload } from './shared/types';
import { apiRequest, formatDateTimeAZ, getMemoryToken, setMemoryToken } from './lib/api';
import { AuthScreen } from './components/AuthScreen';
import { Avatar } from './components/Avatar';
import { OnboardingSpotlight } from './components/OnboardingSpotlight';
import { ProfilePanel } from './components/ProfilePanel';
import { ContactAndChatPanel } from './components/ContactAndChatPanel';
import { PaymentsParentPanel } from './components/PaymentsParentPanel';
import { TeacherPanel } from './components/TeacherPanel';
import { AcademicAndChildrenPanel } from './components/AcademicAndChildrenPanel';

type NavTab =
  | 'users'
  | 'groups'
  | 'exams'
  | 'schedule'
  | 'children'
  | 'payments'
  | 'contact'
  | 'profile';

export default function App() {
  const [data, setData] = useState<BootstrapPayload | null>(null);
  const [booting, setBooting] = useState(true);
  const [activeTab, setActiveTab] = useState<NavTab>('exams');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [dueModalDismissed, setDueModalDismissed] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);

  const pickDefaultTab = useCallback((b: BootstrapPayload): NavTab => {
    if (b.user.role === 'teacher') return 'users';
    if (b.user.isLocked && b.user.role === 'parent') return 'payments';
    return 'exams';
  }, []);

  // Restore session cookie on first load ("Hesabı açıq tut")
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const b = await apiRequest<BootstrapPayload>('/api/bootstrap');
        if (!active) return;
        setData(b);
        setActiveTab(pickDefaultTab(b));
      } catch {
        if (!active) return;
        setData(null);
      } finally {
        if (active) setBooting(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [pickDefaultTab]);

  // Real-time WebSocket connection for instant updates across all connected users
  const userId = data?.user.id;
  useEffect(() => {
    if (!userId) return;
    let disposed = false;

    const connect = () => {
      if (disposed) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const token = getMemoryToken();
      const wsUrl = `${proto}//${window.location.host}/ws${
        token ? `?token=${encodeURIComponent(token)}` : ''
      }`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data) as {
            event: string;
            payload?: BootstrapPayload;
          };
          if (msg.event === 'state:sync' && msg.payload) {
            setData(msg.payload);
          } else if (msg.event === 'account:deleted') {
            setMemoryToken(null);
            setData(null);
          }
        } catch {
          // ignore invalid frames
        }
      };

      ws.onclose = () => {
        if (!disposed) {
          reconnectTimerRef.current = window.setTimeout(connect, 2500);
        }
      };
    };

    connect();
    return () => {
      disposed = true;
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      wsRef.current?.close();
    };
  }, [userId]);

  async function handleLogout() {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    wsRef.current?.close();
    setMemoryToken(null);
    setData(null);
    setDueModalDismissed(false);
  }

  async function handleMarkNotificationsRead() {
    try {
      const res = await apiRequest<{ ok: boolean; bootstrap: BootstrapPayload }>(
        '/api/notifications/read-all',
        { method: 'POST' }
      );
      setData(res.bootstrap);
    } catch {
      // ignore
    }
  }

  if (booting) {
    return (
      <div className="min-h-screen math-grid-bg flex items-center justify-center">
        <div className="text-center space-y-3">
          <div className="w-16 h-16 rounded-2xl bg-white border border-[#DCE7F5] shadow-sm overflow-hidden flex items-center justify-center mx-auto">
            <img
              src="/assets/aistudio/logo_75915095.jpg"
              alt="AynurMath loqosu"
              className="w-full h-full object-contain scale-[1.18] translate-y-[-3%]"
            />
          </div>
          <div className="text-sm font-medium text-[#4A6182]">AynurMath yüklənir...</div>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <AuthScreen
        onSuccess={(b) => {
          setData(b);
          setActiveTab(pickDefaultTab(b));
          setDueModalDismissed(false);
        }}
      />
    );
  }

  const { user } = data;
  const isTeacher = user.role === 'teacher';
  const isParent = user.role === 'parent';
  const isStudent = user.role === 'student';
  const unreadNotifs = data.notifications.filter((n) => !n.read).length;
  const unreadMessages = data.messages.filter((m) =>
    isTeacher ? !m.readByTeacher : !m.readByUser
  ).length;
  const pendingPayments = isTeacher
    ? data.payments.filter((p) => p.status === 'pending').length
    : 0;

  const navItems: Array<{
    id: NavTab;
    label: string;
    icon: typeof Users;
    badge?: number;
    onboardAttr?: string;
  }> = isTeacher
    ? [
        { id: 'users', label: 'İstifadəçilər', icon: Users },
        { id: 'groups', label: 'Qruplar və Cədvəl', icon: Calendar },
        { id: 'exams', label: 'Sınaqlar', icon: ClipboardList },
        { id: 'payments', label: 'Ödənişlər', icon: CreditCard, badge: pendingPayments },
        { id: 'contact', label: 'Mesajlar', icon: MessageCircle, badge: unreadMessages },
        { id: 'profile', label: 'Profil', icon: User, onboardAttr: 'profile-nav' },
      ]
    : isParent
    ? [
        { id: 'exams', label: 'Sınaq nəticələri', icon: ClipboardList },
        { id: 'schedule', label: 'Hazırlıq cədvəli', icon: Calendar },
        { id: 'children', label: 'Şagird əlavə et', icon: Users },
        { id: 'payments', label: 'Ödəniş', icon: CreditCard },
        { id: 'contact', label: 'Müəllimə ilə əlaqə', icon: MessageCircle, badge: unreadMessages },
        { id: 'profile', label: 'Profil', icon: User, onboardAttr: 'profile-nav' },
      ]
    : [
        // Student role: NO payments tab!
        { id: 'exams', label: 'Sınaq nəticələri', icon: ClipboardList },
        { id: 'schedule', label: 'Hazırlıq cədvəli', icon: Calendar },
        { id: 'contact', label: 'Müəllimə ilə əlaqə', icon: MessageCircle, badge: unreadMessages },
        { id: 'profile', label: 'Profil', icon: User, onboardAttr: 'profile-nav' },
      ];

  const isLockedParent = isParent && user.isLocked;
  const showDueModal =
    isParent &&
    !isLockedParent &&
    user.onboarding.completed &&
    data.paymentSummary?.isDueNow &&
    data.paymentSummary.status === 'due' &&
    !dueModalDismissed;

  const pageTitleMap: Record<NavTab, string> = {
    users: 'İstifadəçilər və Hesablar',
    groups: 'Qruplar və Hazırlıq Cədvəli',
    exams: 'Sınaqlar və Nəticələr',
    schedule: 'Hazırlıq Cədvəli',
    children: 'Bağlı Şagirdlər',
    payments: isTeacher ? 'Ödəniş İdarəetməsi' : 'Ödəniş Bölməsi',
    contact: isTeacher ? 'Mesajlar' : 'Müəllimə ilə Əlaqə',
    profile: 'Profil Tənzimləmələri',
  };

  return (
    <div className="min-h-screen bg-[#F4F8FD] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-64 shrink-0 bg-white border-r border-[#DCE7F5] flex-col">
        <div className="px-5 py-4 border-b border-[#EBF2FB]">
          <div className="text-lg font-bold tracking-tight text-[#0F1F3D] flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-white border border-[#E2ECF8] overflow-hidden flex items-center justify-center shrink-0">
              <img
                src="/assets/aistudio/logo_75915095.jpg"
                alt="AynurMath loqosu"
                className="w-full h-full object-contain scale-[1.18] translate-y-[-3%]"
              />
            </span>
            AynurMath
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            const lockedOut = isLockedParent && item.id !== 'payments' && item.id !== 'contact';
            return (
              <button
                key={item.id}
                type="button"
                data-onboard={item.onboardAttr}
                disabled={lockedOut}
                onClick={() => setActiveTab(item.id)}
                className={`w-full px-3.5 py-2.5 rounded-xl text-sm font-medium flex items-center justify-between gap-2 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                  active
                    ? 'bg-[#EFF5FF] text-[#1D63ED]'
                    : 'text-[#4A6182] hover:bg-[#F5F9FF] hover:text-[#0F1F3D]'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.badge && item.badge > 0 ? (
                  <span className="px-1.5 py-0.5 rounded-full bg-[#1D63ED] text-white font-mono text-[11px] tabular-nums">
                    {item.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-[#EBF2FB]">
          <div className="flex items-center gap-3 mb-3 px-1">
            <Avatar src={user.avatarUrl} name={user.username} size="sm" />
            <div className="min-w-0">
              <div className="text-sm font-semibold text-[#0F1F3D] truncate">{user.username}</div>
              <div className="text-xs text-[#647B9E] truncate">
                {isTeacher ? 'Müəllimə' : isParent ? 'Valideyn' : 'Şagird'}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full py-2 px-3 rounded-lg text-xs font-medium text-[#B91C1C] hover:bg-[#FEF2F2] flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Çıxış et
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#08152E]/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-64 bg-white h-full flex flex-col border-r border-[#DCE7F5]">
            <div className="px-5 py-4 border-b border-[#EBF2FB] flex items-center justify-between">
              <span className="text-lg font-bold text-[#0F1F3D] flex items-center gap-2.5">
                <span className="w-8 h-8 rounded-lg bg-white border border-[#E2ECF8] overflow-hidden flex items-center justify-center shrink-0">
                  <img
                    src="/assets/aistudio/logo_75915095.jpg"
                    alt="AynurMath loqosu"
                    className="w-full h-full object-contain scale-[1.18] translate-y-[-3%]"
                  />
                </span>
                AynurMath
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1 text-[#556C8F]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                const lockedOut = isLockedParent && item.id !== 'payments' && item.id !== 'contact';
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-onboard={item.onboardAttr}
                    disabled={lockedOut}
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full px-3.5 py-2.5 rounded-xl text-sm font-medium flex items-center justify-between gap-2 disabled:opacity-40 ${
                      active ? 'bg-[#EFF5FF] text-[#1D63ED]' : 'text-[#4A6182]'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="w-4 h-4" />
                      {item.label}
                    </span>
                    {item.badge && item.badge > 0 ? (
                      <span className="px-1.5 py-0.5 rounded-full bg-[#1D63ED] text-white font-mono text-[11px]">
                        {item.badge}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-[#EBF2FB]">
              <button
                type="button"
                onClick={handleLogout}
                className="w-full py-2 px-3 rounded-lg text-xs font-medium text-[#B91C1C] hover:bg-[#FEF2F2] flex items-center justify-center gap-2"
              >
                <LogOut className="w-3.5 h-3.5" />
                Çıxış et
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main content area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top bar */}
        <header className="h-16 bg-white border-b border-[#DCE7F5] px-4 sm:px-8 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg text-[#4A6182] hover:bg-[#F2F6FC]"
              aria-label="Menyu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="lg:hidden w-8 h-8 rounded-lg bg-white border border-[#E2ECF8] overflow-hidden flex items-center justify-center shrink-0">
              <img
                src="/assets/aistudio/logo_75915095.jpg"
                alt="AynurMath loqosu"
                className="w-full h-full object-contain scale-[1.18] translate-y-[-3%]"
              />
            </span>
            <h1 className="text-base sm:text-lg font-bold text-[#0F1F3D] truncate">
              {pageTitleMap[activeTab]}
            </h1>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((p) => !p);
                  if (!notifOpen && unreadNotifs > 0) void handleMarkNotificationsRead();
                }}
                className="relative w-9 h-9 rounded-xl border border-[#DCE7F5] hover:border-[#1D63ED] text-[#4A6182] flex items-center justify-center cursor-pointer"
                aria-label="Bildirişlər"
              >
                <Bell className="w-4 h-4" />
                {unreadNotifs > 0 && (
                  <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[#DC2626] text-white text-[10px] font-mono flex items-center justify-center">
                    {unreadNotifs > 9 ? '9+' : unreadNotifs}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-32px)] bg-white border border-[#DCE7F5] rounded-2xl shadow-lg z-40 overflow-hidden">
                  <div className="px-4 py-3 border-b border-[#EBF2FB] flex items-center justify-between">
                    <span className="text-sm font-bold text-[#0F1F3D]">Bildirişlər</span>
                    <button
                      type="button"
                      onClick={() => setNotifOpen(false)}
                      className="text-xs text-[#647B9E] cursor-pointer"
                    >
                      Bağla
                    </button>
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-[#F1F5FB]">
                    {data.notifications.length === 0 ? (
                      <div className="p-5 text-center text-xs text-[#647B9E]">
                        Yeni bildiriş yoxdur.
                      </div>
                    ) : (
                      data.notifications.slice(0, 20).map((n) => (
                        <div key={n.id} className="p-3.5">
                          <div className="text-xs font-bold text-[#0F1F3D]">{n.title}</div>
                          <div className="text-xs text-[#556C8F] mt-0.5 leading-relaxed">{n.body}</div>
                          <div className="text-[10px] text-[#8DA2BE] mt-1 font-mono tabular-nums">
                            {formatDateTimeAZ(n.createdAt)}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setActiveTab('profile')}
              className="flex items-center gap-2 cursor-pointer"
            >
              <Avatar src={user.avatarUrl} name={user.username} size="sm" />
            </button>
          </div>
        </header>

        {/* Account locked banner for overdue parents */}
        {isLockedParent && (
          <div className="mx-4 sm:mx-8 mt-5 p-4 rounded-2xl bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <Lock className="w-5 h-5 mt-0.5 shrink-0" />
              <div>
                <div className="text-sm font-bold">Hesabınız müvəqqəti olaraq bağlanıb</div>
                <div className="text-xs mt-0.5">{user.lockReason}</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('payments')}
              className="px-4 py-2 rounded-xl bg-[#DC2626] text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
            >
              Ödəniş et
            </button>
          </div>
        )}

        {/* Viewport content */}
        <main className="flex-1 p-4 sm:p-8 max-w-6xl w-full mx-auto">
          {isTeacher &&
            (activeTab === 'users' ||
              activeTab === 'groups' ||
              activeTab === 'exams' ||
              activeTab === 'payments') && (
              <TeacherPanel section={activeTab} data={data} onSync={setData} />
            )}

          {!isTeacher && (activeTab === 'exams' || activeTab === 'schedule' || activeTab === 'children') && (
            <AcademicAndChildrenPanel data={data} onSync={setData} view={activeTab} />
          )}

          {isParent && activeTab === 'payments' && (
            <PaymentsParentPanel data={data} onSync={setData} />
          )}

          {activeTab === 'contact' && <ContactAndChatPanel data={data} onSync={setData} />}

          {activeTab === 'profile' && <ProfilePanel user={user} onSync={setData} />}

          {/* Prevent students from landing on parent-only tab */}
          {isStudent && (activeTab === 'payments' || activeTab === 'children') && (
            <AcademicAndChildrenPanel data={data} onSync={setData} view="exams" />
          )}
        </main>
      </div>

      {/* Mandatory first-time onboarding spotlight tutorial */}
      {!user.onboarding.completed && !isLockedParent && (
        <OnboardingSpotlight
          onboarding={user.onboarding}
          activeTab={activeTab}
          onGoProfile={() => setActiveTab('profile')}
        />
      )}

      {/* Payment due day alert modal for parents */}
      {showDueModal && data.paymentSummary && (
        <div className="fixed inset-0 z-50 bg-[#08152E]/55 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white rounded-2xl border border-[#FDE68A] p-6 animate-fade-in-up">
            <div className="w-12 h-12 rounded-2xl bg-[#FFFBEB] text-[#D97706] flex items-center justify-center mb-4">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h3 className="text-lg font-bold text-[#0F1F3D] mb-1.5">Ödəniş günü çatdı</h3>
            <p className="text-sm text-[#4A6182] leading-relaxed mb-5">
              <strong className="font-mono text-[#0F1F3D]">
                Hər ayın {data.paymentSummary.dueDay}-i ({data.paymentSummary.dueDate})
              </strong>{' '}
              tarixi üçün <strong className="font-mono text-[#1D63ED]">{data.paymentSummary.amount} AZN</strong>{' '}
              ödəniş tələb olunur. Zəhmət olmasa möhlət müddəti bitmədən ödənişi tamamlayın.
            </p>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setDueModalDismissed(true)}
                className="flex-1 py-2.5 px-4 rounded-xl border border-[#CBD9EE] text-sm font-medium text-[#4A6182] cursor-pointer"
              >
                Sonra
              </button>
              <button
                type="button"
                onClick={() => {
                  setDueModalDismissed(true);
                  setActiveTab('payments');
                }}
                className="flex-1 py-2.5 px-4 rounded-xl bg-[#1D63ED] hover:bg-[#1650C4] text-white text-sm font-semibold cursor-pointer"
              >
                Ödəniş et
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
