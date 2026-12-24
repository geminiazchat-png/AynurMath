import { useEffect, useRef, useState } from 'react';
import {
  ExternalLink,
  MessageCircle,
  Mic,
  Phone,
  PhoneCall,
  Send,
  Smile,
  Square,
  X,
} from 'lucide-react';
import {
  STICKERS,
  type BootstrapPayload,
  type ChatMessage,
} from '../shared/types';
import { apiRequest, formatDateTimeAZ } from '../lib/api';
import { Avatar } from './Avatar';

interface ContactAndChatPanelProps {
  data: BootstrapPayload;
  onSync: (b: BootstrapPayload) => void;
  initialMode?: 'chat' | 'phone';
}

export function ContactAndChatPanel({ data, onSync }: ContactAndChatPanelProps) {
  const isTeacher = data.user.role === 'teacher';
  const nonTeacherUsers = data.users.filter((u) => u.role !== 'teacher');

  const [selectedConvId, setSelectedConvId] = useState<string>(
    isTeacher ? nonTeacherUsers[0]?.id || '' : data.user.id
  );
  const [text, setText] = useState('');
  const [showStickers, setShowStickers] = useState(false);
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState('');

  // Voice recording state
  const [recording, setRecording] = useState(false);
  const [recordSec, setRecordSec] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const recordStartRef = useRef<number>(0);

  // Phone / WChat modals
  const [showCallChoice, setShowCallChoice] = useState(false);
  const [showWChatConfirm, setShowWChatConfirm] = useState(false);

  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (isTeacher && !selectedConvId && nonTeacherUsers[0]) {
      setSelectedConvId(nonTeacherUsers[0].id);
    }
  }, [isTeacher, nonTeacherUsers, selectedConvId]);

  const activeConvId = isTeacher ? selectedConvId : data.user.id;
  const activeMessages: ChatMessage[] = data.messages.filter(
    (m) => m.conversationUserId === activeConvId
  );

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeMessages.length, activeConvId]);

  useEffect(() => {
    if (!activeConvId) return;
    const hasUnread = activeMessages.some((m) =>
      isTeacher ? !m.readByTeacher : !m.readByUser
    );
    if (hasUnread) {
      void apiRequest('/api/messages/mark-read', {
        method: 'POST',
        body: JSON.stringify({ conversationUserId: activeConvId }),
      }).catch(() => undefined);
    }
  }, [activeConvId, activeMessages.length, isTeacher]);

  async function sendText(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim() || !activeConvId) return;
    setChatError('');
    setSending(true);
    try {
      const res = await apiRequest<{ ok: boolean; bootstrap: BootstrapPayload }>('/api/messages', {
        method: 'POST',
        body: JSON.stringify({
          conversationUserId: activeConvId,
          kind: 'text',
          text: text.trim(),
        }),
      });
      setText('');
      onSync(res.bootstrap);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Mesaj göndərilmədi.');
    } finally {
      setSending(false);
    }
  }

  async function sendSticker(stickerId: string) {
    if (!activeConvId) return;
    setChatError('');
    setShowStickers(false);
    setSending(true);
    try {
      const res = await apiRequest<{ ok: boolean; bootstrap: BootstrapPayload }>('/api/messages', {
        method: 'POST',
        body: JSON.stringify({
          conversationUserId: activeConvId,
          kind: 'sticker',
          stickerId,
        }),
      });
      onSync(res.bootstrap);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Stiker göndərilmədi.');
    } finally {
      setSending(false);
    }
  }

  async function startRecording() {
    setChatError('');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setChatError('Brauzeriniz mikrofon yazısını dəstəkləmir.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : MediaRecorder.isTypeSupported('audio/mp4')
        ? 'audio/mp4'
        : '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      chunksRef.current = [];
      recordStartRef.current = Date.now();
      setRecordSec(0);

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        if (timerRef.current) window.clearInterval(timerRef.current);
        setRecording(false);

        const durationSec = Math.max(1, Math.round((Date.now() - recordStartRef.current) / 1000));
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size < 200) return;

        setSending(true);
        try {
          const uploadRes = await apiRequest<{ ok: boolean; audioUrl: string }>(
            '/api/messages/upload-audio',
            {
              method: 'POST',
              headers: { 'Content-Type': blob.type || 'audio/webm' },
              body: blob,
            }
          );
          const msgRes = await apiRequest<{ ok: boolean; bootstrap: BootstrapPayload }>(
            '/api/messages',
            {
              method: 'POST',
              body: JSON.stringify({
                conversationUserId: activeConvId,
                kind: 'voice',
                audioUrl: uploadRes.audioUrl,
                audioDurationSec: durationSec,
              }),
            }
          );
          onSync(msgRes.bootstrap);
        } catch (err) {
          setChatError(err instanceof Error ? err.message : 'Səsli mesaj göndərilmədi.');
        } finally {
          setSending(false);
        }
      };

      recorder.start();
      recorderRef.current = recorder;
      setRecording(true);
      timerRef.current = window.setInterval(() => {
        setRecordSec(Math.floor((Date.now() - recordStartRef.current) / 1000));
      }, 400);
    } catch {
      setChatError('Mikrofon icazəsi verilmədi. Brauzer tənzimləmələrindən icazə verin.');
    }
  }

  function stopRecording() {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
  }

  const activePartner = isTeacher
    ? nonTeacherUsers.find((u) => u.id === activeConvId)
    : data.teacher;

  const cleanPhoneHref = `tel:+994${data.teacher.phone.replace(/\D/g, '')}`;

  return (
    <div className="space-y-6 animate-fade-in-up">
      {/* Contact options bar for parents & students (Telefon ilə / WChat) */}
      {!isTeacher && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-white border border-[#DCE7F5] rounded-2xl p-5 flex items-center justify-between gap-4">
            <div className="flex items-center gap-4 min-w-0">
              <Avatar src={data.teacher.avatarUrl} name={data.teacher.username} size="md" />
              <div className="min-w-0">
                <div className="text-sm font-bold text-[#0F1F3D] truncate">
                  {data.teacher.username} Müəllimə
                </div>
                <div className="text-xs text-[#647B9E]">Telefon ilə əlaqə · WChat</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowCallChoice(true)}
              className="px-4 py-2.5 rounded-xl bg-[#1D63ED] hover:bg-[#1650C4] text-white text-sm font-semibold font-mono tabular-nums flex items-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <Phone className="w-4 h-4" />
              {data.teacher.phone}
            </button>
          </div>

          <div className="bg-white border border-[#DCE7F5] rounded-2xl p-5 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-full bg-[#EFF5FF] text-[#1D63ED] flex items-center justify-center shrink-0">
                <MessageCircle className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-bold text-[#0F1F3D]">WChat hesabı</div>
                <div className="text-xs font-mono text-[#1D63ED] truncate">
                  {data.teacher.wchatHandle}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowWChatConfirm(true)}
              className="px-4 py-2.5 rounded-xl border border-[#CBD9EE] hover:border-[#1D63ED] text-[#0F1F3D] text-sm font-semibold flex items-center gap-2 whitespace-nowrap cursor-pointer"
            >
              WChat aç
              <ExternalLink className="w-4 h-4 text-[#1D63ED]" />
            </button>
          </div>
        </div>
      )}

      {/* Real-time WebSocket Chat Box */}
      <div className="bg-white border border-[#DCE7F5] rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 min-h-[520px] max-h-[680px]">
        {/* Teacher inbox list */}
        {isTeacher && (
          <aside className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-[#E6EFFA] flex flex-col max-h-[260px] lg:max-h-full">
            <div className="p-4 border-b border-[#E6EFFA]">
              <h3 className="text-sm font-bold text-[#0F1F3D]">Mesaj qutusu</h3>
              <p className="text-xs text-[#647B9E]">Valideynlər və şagirdlər</p>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-[#F1F5FB]">
              {nonTeacherUsers.length === 0 ? (
                <div className="p-6 text-center text-sm text-[#647B9E]">
                  Hələ istifadəçi yaradılmayıb.
                </div>
              ) : (
                nonTeacherUsers.map((u) => {
                  const convMsgs = data.messages.filter((m) => m.conversationUserId === u.id);
                  const unread = convMsgs.filter((m) => !m.readByTeacher).length;
                  const last = convMsgs[convMsgs.length - 1];
                  const active = u.id === activeConvId;
                  return (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => setSelectedConvId(u.id)}
                      className={`w-full text-left p-3.5 flex items-center gap-3 transition-colors cursor-pointer ${
                        active ? 'bg-[#EFF5FF]' : 'hover:bg-[#F8FBFF]'
                      }`}
                    >
                      <Avatar src={u.avatarUrl} name={u.username} size="sm" />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-[#0F1F3D] truncate">
                            {u.fullName || u.username}
                          </span>
                          {unread > 0 && (
                            <span className="px-1.5 py-0.5 rounded-full bg-[#1D63ED] text-white text-[11px] font-mono tabular-nums">
                              {unread}
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-[#647B9E] truncate">
                          {u.role === 'parent' ? 'Valideyn' : 'Şagird'}
                          {last
                            ? ` · ${
                                last.kind === 'text'
                                  ? last.text
                                  : last.kind === 'sticker'
                                  ? 'Stiker'
                                  : 'Səsli mesaj'
                              }`
                            : ''}
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </aside>
        )}

        {/* Chat conversation pane */}
        <section
          className={`${
            isTeacher ? 'lg:col-span-8' : 'lg:col-span-12'
          } flex flex-col min-h-[420px] max-h-[680px]`}
        >
          {/* Chat header */}
          <div className="px-5 py-3.5 border-b border-[#E6EFFA] flex items-center justify-between gap-3 bg-[#FBFDFF]">
            <div className="flex items-center gap-3 min-w-0">
              {activePartner && (
                <Avatar src={activePartner.avatarUrl} name={activePartner.username} size="sm" />
              )}
              <div className="min-w-0">
                <div className="text-sm font-bold text-[#0F1F3D] truncate">
                  {activePartner
                    ? isTeacher
                      ? (activePartner as { fullName?: string; username: string }).fullName ||
                        activePartner.username
                      : `${activePartner.username} Müəllimə`
                    : 'Söhbət seçin'}
                </div>
                <div className="text-xs text-[#647B9E]">Canlı mesajlaşma · Sayt üzərindən</div>
              </div>
            </div>
          </div>

          {/* Messages scroll area */}
          <div className="flex-1 overflow-y-auto p-5 space-y-3 bg-[#F7FAFE]">
            {!activeConvId ? (
              <div className="h-full flex items-center justify-center text-sm text-[#647B9E]">
                Mesajlaşmaq üçün sol siyahıdan istifadəçi seçin.
              </div>
            ) : activeMessages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center py-12">
                <MessageCircle className="w-9 h-9 text-[#9AB8E6] mb-3" />
                <div className="text-sm font-medium text-[#385073]">Hələ mesaj yoxdur</div>
                <div className="text-xs text-[#647B9E] mt-1">
                  Yazılı mesaj, stiker və ya səsli mesaj göndərin.
                </div>
              </div>
            ) : (
              activeMessages.map((msg) => {
                const mine = msg.senderId === data.user.id;
                const sticker = msg.stickerId
                  ? STICKERS.find((s) => s.id === msg.stickerId)
                  : null;
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}
                  >
                    {msg.kind === 'sticker' && sticker ? (
                      <div
                        className="rounded-2xl border border-[#DCE7F5] bg-white px-5 py-4 flex flex-col items-center gap-1 shadow-xs"
                        style={{ minWidth: 120 }}
                      >
                        <span
                          className="font-mono text-3xl font-bold"
                          style={{ color: sticker.accent }}
                        >
                          {sticker.symbol}
                        </span>
                        <span className="text-xs font-semibold text-[#0F1F3D]">
                          {sticker.label}
                        </span>
                      </div>
                    ) : msg.kind === 'voice' && msg.audioUrl ? (
                      <div
                        className={`rounded-2xl px-4 py-3 max-w-[300px] border ${
                          mine
                            ? 'bg-[#1D63ED] border-[#1D63ED] text-white'
                            : 'bg-white border-[#DCE7F5] text-[#0F1F3D]'
                        }`}
                      >
                        <div className="text-[11px] opacity-80 mb-1.5 font-medium">
                          Səsli mesaj · {msg.audioDurationSec || 0} san
                        </div>
                        <audio controls src={msg.audioUrl} className="h-8 w-56 max-w-full" />
                      </div>
                    ) : (
                      <div
                        className={`rounded-2xl px-4 py-2.5 max-w-[78%] text-sm leading-relaxed break-words ${
                          mine
                            ? 'bg-[#1D63ED] text-white rounded-br-md'
                            : 'bg-white border border-[#DCE7F5] text-[#0F1F3D] rounded-bl-md'
                        }`}
                      >
                        {msg.text}
                      </div>
                    )}
                    <span className="text-[11px] text-[#7D93B2] mt-1 px-1 tabular-nums">
                      {mine ? 'Siz' : msg.senderName} · {formatDateTimeAZ(msg.createdAt)}
                    </span>
                  </div>
                );
              })
            )}
            <div ref={endRef} />
          </div>

          {chatError && (
            <div className="px-4 py-2 bg-[#FEF2F2] text-[#B91C1C] text-xs border-t border-[#FECACA]">
              {chatError}
            </div>
          )}

          {/* Sticker drawer */}
          {showStickers && (
            <div className="p-3 bg-white border-t border-[#E6EFFA] grid grid-cols-4 sm:grid-cols-8 gap-2">
              {STICKERS.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => sendSticker(s.id)}
                  className="p-2.5 rounded-xl border border-[#E6EFFA] hover:border-[#1D63ED] hover:bg-[#F4F8FD] flex flex-col items-center gap-0.5 transition-colors cursor-pointer"
                >
                  <span className="font-mono text-lg font-bold" style={{ color: s.accent }}>
                    {s.symbol}
                  </span>
                  <span className="text-[10px] font-medium text-[#385073] whitespace-nowrap">
                    {s.label}
                  </span>
                </button>
              ))}
            </div>
          )}

          {/* Input composer */}
          <form
            onSubmit={sendText}
            className="p-3 bg-white border-t border-[#E6EFFA] flex items-center gap-2"
          >
            <button
              type="button"
              disabled={!activeConvId}
              onClick={() => setShowStickers((p) => !p)}
              className={`w-10 h-10 rounded-xl flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                showStickers
                  ? 'bg-[#EFF5FF] text-[#1D63ED]'
                  : 'text-[#556C8F] hover:bg-[#F2F6FC]'
              }`}
              title="Stikerlər"
            >
              <Smile className="w-5 h-5" />
            </button>

            {recording ? (
              <div className="flex-1 flex items-center justify-between px-4 py-2 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] text-sm">
                <span className="font-mono tabular-nums font-semibold">
                  Səs yazılır... {recordSec} san
                </span>
                <button
                  type="button"
                  onClick={stopRecording}
                  className="px-3 py-1 rounded-lg bg-[#DC2626] text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <Square className="w-3 h-3 fill-current" />
                  Dayandır və göndər
                </button>
              </div>
            ) : (
              <>
                <input
                  type="text"
                  disabled={!activeConvId || sending}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="Mesajınızı yazın..."
                  className="flex-1 px-4 py-2.5 rounded-xl border border-[#CEDCEE] bg-[#F8FBFF] focus:bg-white text-sm focus:outline-none focus:border-[#1D63ED]"
                />
                <button
                  type="button"
                  disabled={!activeConvId || sending}
                  onClick={startRecording}
                  className="w-10 h-10 rounded-xl text-[#556C8F] hover:text-[#1D63ED] hover:bg-[#F2F6FC] flex items-center justify-center transition-colors shrink-0 cursor-pointer"
                  title="Səsli mesaj göndər"
                >
                  <Mic className="w-5 h-5" />
                </button>
                <button
                  type="submit"
                  disabled={!activeConvId || !text.trim() || sending}
                  className="px-4 h-10 rounded-xl bg-[#1D63ED] hover:bg-[#1650C4] disabled:opacity-50 text-white text-sm font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                  <span className="hidden sm:inline">Göndər</span>
                </button>
              </>
            )}
          </form>
        </section>
      </div>

      {/* Modal 1: Choice when clicking Teacher Phone Number (Ara / WChat) */}
      {showCallChoice && (
        <div className="fixed inset-0 z-50 bg-[#08152E]/55 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white rounded-2xl border border-[#DCE7F5] p-6 animate-fade-in-up">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-[#0F1F3D]">Əlaqə üsulunu seçin</h3>
              <button
                type="button"
                onClick={() => setShowCallChoice(false)}
                className="p-1 text-[#647B9E] hover:text-[#0F1F3D] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-sm text-[#556C8F] mb-5 font-mono tabular-nums">
              {data.teacher.username} Müəllimə: {data.teacher.phone}
            </p>
            <div className="space-y-3">
              <a
                href={cleanPhoneHref}
                onClick={() => setShowCallChoice(false)}
                className="w-full py-3 px-4 rounded-xl bg-[#1D63ED] hover:bg-[#1650C4] text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
              >
                <PhoneCall className="w-4 h-4" />
                Ara (Zəng et)
              </a>
              <button
                type="button"
                onClick={() => {
                  setShowCallChoice(false);
                  setShowWChatConfirm(true);
                }}
                className="w-full py-3 px-4 rounded-xl border border-[#CBD9EE] hover:border-[#1D63ED] bg-[#F8FBFF] text-[#0F1F3D] text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <MessageCircle className="w-4 h-4 text-[#1D63ED]" />
                WChat proqramı
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal 2: WChat confirmation modal showing MV_TOFİQ handle */}
      {showWChatConfirm && (
        <div className="fixed inset-0 z-50 bg-[#08152E]/55 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white rounded-2xl border border-[#DCE7F5] p-6 text-center animate-fade-in-up">
            <div className="w-12 h-12 rounded-2xl bg-[#EFF5FF] text-[#1D63ED] flex items-center justify-center mx-auto mb-4">
              <MessageCircle className="w-6 h-6" />
            </div>
            <h3 className="text-lg font-bold text-[#0F1F3D] mb-2">WChat ilə mesaj</h3>
            <p className="text-sm text-[#385073] mb-6 leading-relaxed">
              <strong className="font-mono text-[#1D63ED]">{data.teacher.wchatHandle}</strong>{' '}
              hesabına mesaj göndərin.
            </p>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setShowWChatConfirm(false)}
                className="flex-1 py-2.5 px-4 rounded-xl border border-[#CBD9EE] text-sm font-medium text-[#4A6182] hover:bg-[#F4F8FD] cursor-pointer"
              >
                Ləğv et
              </button>
              <a
                href="https://wchat-global.vercel.app/"
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setShowWChatConfirm(false)}
                className="flex-1 py-2.5 px-4 rounded-xl bg-[#1D63ED] hover:bg-[#1650C4] text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5"
              >
                OK
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
