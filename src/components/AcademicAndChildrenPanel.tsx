import { useState } from 'react';
import { Calendar, CheckCircle2, ClipboardList, Trash2, UserPlus } from 'lucide-react';
import { formatDayLabel, stripSpaces, type BootstrapPayload } from '../shared/types';
import { blockSpaceKey } from '../lib/api';
import { parentLinkStudent, parentUnlinkStudent } from '../lib/supabaseService';
import { Avatar } from './Avatar';

interface AcademicAndChildrenPanelProps {
  data: BootstrapPayload;
  onSync: (b: BootstrapPayload) => void;
  view: 'exams' | 'schedule' | 'children';
}

export function AcademicAndChildrenPanel({
  data,
  onSync,
  view,
}: AcademicAndChildrenPanelProps) {
  const [childUsername, setChildUsername] = useState('');
  const [childPassword, setChildPassword] = useState('');
  const [linking, setLinking] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const isParent = data.user.role === 'parent';
  const linkedChildren = data.users.filter((u) => data.user.linkedStudentIds.includes(u.id));

  async function handleLinkChild(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setLinking(true);
    try {
      const res = await parentLinkStudent(stripSpaces(childUsername), childPassword);
      onSync(res.bootstrap);
      setChildUsername('');
      setChildPassword('');
      setFeedback({ type: 'ok', text: 'Şagird hesabınıza uğurla bağlandı.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Xəta baş verdi.' });
    } finally {
      setLinking(false);
    }
  }

  async function handleUnlinkChild(studentId: string) {
    try {
      const res = await parentUnlinkStudent(studentId);
      onSync(res.bootstrap);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Xəta baş verdi.' });
    }
  }

  if (view === 'children' && isParent) {
    return (
      <div className="max-w-3xl space-y-6 animate-fade-in-up">
        <form
          onSubmit={handleLinkChild}
          className="bg-white border border-[#DCE7F5] rounded-2xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-lg font-bold text-[#0F1F3D] flex items-center gap-2">
                <UserPlus className="w-5 h-5 text-[#1D63ED]" />
                Şagird əlavə et
              </h3>
              <p className="text-xs text-[#647B9E] mt-0.5">
                Övladınızın istifadəçi adı və şifrəsini yazaraq hesabınıza bağlayın (maksimum 3 şagird).
              </p>
            </div>
            <span className="font-mono text-sm font-bold text-[#1D63ED] tabular-nums">
              {linkedChildren.length}/3
            </span>
          </div>

          {feedback && (
            <div
              className={`p-3 rounded-xl text-sm font-medium border flex items-center gap-2 ${
                feedback.type === 'ok'
                  ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]'
                  : 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
              }`}
            >
              {feedback.type === 'ok' && <CheckCircle2 className="w-4 h-4 shrink-0" />}
              {feedback.text}
            </div>
          )}

          {linkedChildren.length >= 3 ? (
            <p className="text-sm text-[#92400E] bg-[#FFFBEB] border border-[#FDE68A] p-3.5 rounded-xl">
              Maksimum 3 şagird limitinə çatmısınız.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="text"
                required
                value={childUsername}
                onKeyDown={blockSpaceKey}
                onChange={(e) => setChildUsername(stripSpaces(e.target.value))}
                placeholder="Şagirdin istifadəçi adı"
                className="px-4 py-2.5 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] text-sm"
              />
              <input
                type="password"
                required
                value={childPassword}
                onChange={(e) => setChildPassword(e.target.value)}
                placeholder="Şagirdin şifrəsi"
                className="px-4 py-2.5 rounded-xl border border-[#CEDCEE] bg-[#FBFDFF] text-sm"
              />
              <button
                type="submit"
                disabled={linking}
                className="px-5 py-2.5 rounded-xl bg-[#1D63ED] hover:bg-[#1650C4] text-white text-sm font-semibold cursor-pointer"
              >
                {linking ? 'Bağlanır...' : 'Əlavə et'}
              </button>
            </div>
          )}
        </form>

        <div className="bg-white border border-[#DCE7F5] rounded-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-[#E6EFFA]">
            <h3 className="text-base font-bold text-[#0F1F3D]">Bağlı şagirdlər</h3>
          </div>
          {linkedChildren.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#647B9E]">
              Hələ hesabınıza şagird bağlamamısınız.
            </div>
          ) : (
            <div className="divide-y divide-[#EDF3FB]">
              {linkedChildren.map((child) => (
                <div key={child.id} className="px-6 py-4 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5">
                    <Avatar src={child.avatarUrl} name={child.username} size="md" />
                    <div>
                      <div className="font-bold text-sm text-[#0F1F3D]">
                        {child.fullName || child.username}
                      </div>
                      <div className="text-xs text-[#647B9E]">@{child.username}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleUnlinkChild(child.id)}
                    className="p-2 text-[#B91C1C] hover:bg-[#FEF2F2] rounded-lg cursor-pointer"
                    title="Əlaqəni sil"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  if (view === 'schedule') {
    return (
      <div className="space-y-4 animate-fade-in-up">
        <div className="bg-white border border-[#DCE7F5] rounded-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-[#E6EFFA] flex items-center gap-2">
            <Calendar className="w-5 h-5 text-[#1D63ED]" />
            <h3 className="text-base font-bold text-[#0F1F3D]">Hazırlıq cədvəli</h3>
          </div>
          {data.schedules.length === 0 ? (
            <div className="p-10 text-center text-sm text-[#647B9E]">
              Sizin üçün hələ dərs cədvəli təyin edilməyib.
            </div>
          ) : (
            <div className="divide-y divide-[#EDF3FB]">
              {data.schedules.map((s) => {
                const grp = data.groups.find((g) => g.id === s.groupId);
                return (
                  <div key={s.id} className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <div className="text-sm font-bold text-[#0F1F3D] flex flex-wrap items-center gap-2">
                        <span>{formatDayLabel(s.dayOfWeek, data.settings.dayLabelMode)}</span>
                        {s.isExtra && (
                          <span className="text-[11px] font-semibold text-[#1D63ED] bg-[#EFF5FF] px-2 py-0.5 rounded-md">
                            Əlavə hazırlıq
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-[#556C8F] mt-0.5">
                        {grp?.name || 'Riyaziyyat qrupu'}
                        {s.topic ? ` · ${s.topic}` : ''}
                        {s.room ? ` · ${s.room}` : ''}
                      </div>
                    </div>
                    <span className="font-mono text-sm font-semibold text-[#1D63ED] tabular-nums">
                      {s.startTime} – {s.endTime}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }

  // Exams view
  return (
    <div className="space-y-4 animate-fade-in-up">
      {data.exams.length === 0 ? (
        <div className="bg-white border border-[#DCE7F5] rounded-2xl p-10 text-center">
          <ClipboardList className="w-9 h-9 text-[#9AB8E6] mx-auto mb-3" />
          <div className="text-sm font-semibold text-[#385073]">Hələ sınaq nəticəsi yoxdur</div>
          <div className="text-xs text-[#647B9E] mt-1">
            Müəllimə yeni sınaq paylaşdıqda burada canlı olaraq görünəcək.
          </div>
        </div>
      ) : (
        data.exams.map((ex) => {
          const grp = data.groups.find((g) => g.id === ex.groupId);
          return (
            <div key={ex.id} className="bg-white border border-[#DCE7F5] rounded-2xl overflow-hidden">
              <div className="px-6 py-4 border-b border-[#E6EFFA]">
                <h4 className="text-base font-bold text-[#0F1F3D]">{ex.title}</h4>
                <p className="text-xs text-[#556C8F] mt-0.5">
                  {grp?.name || 'Qrup'} · {ex.totalQuestions} sual
                  {ex.shareMode === 'all' ? ' · Ümumi nəticələr' : ' · Fərdi nəticə'}
                </p>
              </div>
              {ex.results.length === 0 ? (
                <div className="p-6 text-sm text-[#647B9E]">Bu sınaq üzrə nəticə tapılmadı.</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-[#F8FBFF] text-xs text-[#556C8F]">
                      <tr>
                        <th className="text-left px-6 py-2.5 font-medium">Şagird</th>
                        <th className="text-right px-6 py-2.5 font-medium">Düzgün cavab</th>
                        <th className="text-left px-6 py-2.5 font-medium">Nəticə</th>
                        <th className="text-left px-6 py-2.5 font-medium">Qeyd</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EDF3FB]">
                      {ex.results.map((r) => (
                        <tr key={r.studentId}>
                          <td className="px-6 py-3 font-medium text-[#0F1F3D]">{r.studentName}</td>
                          <td className="px-6 py-3 text-right font-mono font-semibold text-[#1D63ED] tabular-nums">
                            {r.correctCount}/{ex.totalQuestions}
                          </td>
                          <td className="px-6 py-3 text-[#385073]">{r.scoreText}</td>
                          <td className="px-6 py-3 text-[#647B9E]">{r.note || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          );
        })
      )}
    </div>
  );
}
