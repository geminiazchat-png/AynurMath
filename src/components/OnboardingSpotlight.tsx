import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, CheckCircle2 } from 'lucide-react';
import type { OnboardingState } from '../shared/types';

interface OnboardingSpotlightProps {
  onboarding: OnboardingState;
  activeTab: string;
  onGoProfile: () => void;
}

interface SpotlightStep {
  id: string;
  selector: string;
  title: string;
  description: string;
  stepNumber: number;
}

/**
 * Guided spotlight overlay for mandatory first-time account setup:
 * 1) Click Profile button -> 2) Change Username -> 3) Add Gmail -> 4) Add Phone -> 5) Change Password.
 * Rest of the screen is dimmed so user focuses on the highlighted field/button with an animated arrow.
 */
export function OnboardingSpotlight({
  onboarding,
  activeTab,
  onGoProfile,
}: OnboardingSpotlightProps) {
  const [rect, setRect] = useState<DOMRect | null>(null);

  const step: SpotlightStep | null = (() => {
    if (onboarding.completed) return null;
    if (activeTab !== 'profile') {
      return {
        id: 'go_profile',
        selector: '[data-onboard="profile-nav"]',
        title: '1. Profil bölməsini açın',
        description:
          'İlk giriş olduğu üçün məlumatlarınızı tamamlamalısınız. İşarələnmiş "Profil" düyməsinə basın.',
        stepNumber: 1,
      };
    }
    if (!onboarding.usernameChanged) {
      return {
        id: 'username',
        selector: '[data-onboard="field-username"]',
        title: '2. İstifadəçi adınızı dəyişin',
        description:
          'Yeni istifadəçi adı daxil edin (boşluq qoymaq olmaz) və "Yadda saxla" düyməsinə basın.',
        stepNumber: 2,
      };
    }
    if (!onboarding.emailAdded) {
      return {
        id: 'email',
        selector: '[data-onboard="field-email"]',
        title: '3. Gmail ünvanınızı əlavə edin',
        description:
          'OTP təsdiqi üçün Gmail ünvanınızı boşluqsuz daxil edin və "Yadda saxla" düyməsinə basın.',
        stepNumber: 3,
      };
    }
    if (!onboarding.phoneAdded) {
      return {
        id: 'phone',
        selector: '[data-onboard="field-phone"]',
        title: '4. Telefon nömrənizi əlavə edin',
        description:
          'Telefon nömrənizi xx-xxx-xx-xx formatında (boşluqsuz) yazın və "Yadda saxla" düyməsinə basın.',
        stepNumber: 4,
      };
    }
    if (!onboarding.passwordChanged) {
      return {
        id: 'password',
        selector: '[data-onboard="field-password"]',
        title: '5. Şifrənizi dəyişin',
        description:
          'Təhlükəsizlik üçün yeni şifrə təyin edin (boşluq qoymaq olmaz) və "Yadda saxla" düyməsinə basın.',
        stepNumber: 5,
      };
    }
    return null;
  })();

  useEffect(() => {
    if (!step) {
      setRect(null);
      return;
    }

    const updateRect = () => {
      const el = document.querySelector(step.selector);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        const r = el.getBoundingClientRect();
        setRect(r);
      } else {
        setRect(null);
      }
    };

    updateRect();
    const t = window.setTimeout(updateRect, 220);
    window.addEventListener('resize', updateRect);
    window.addEventListener('scroll', updateRect, true);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('resize', updateRect);
      window.removeEventListener('scroll', updateRect, true);
    };
  }, [step?.id, step?.selector, activeTab]);

  if (!step) return null;

  const pad = 8;
  const top = rect ? Math.max(8, rect.top - pad) : 120;
  const left = rect ? Math.max(8, rect.left - pad) : 40;
  const width = rect ? rect.width + pad * 2 : 240;
  const height = rect ? rect.height + pad * 2 : 52;

  const placeBelow = rect ? rect.bottom + 180 < window.innerHeight : true;
  const tooltipTop = rect ? (placeBelow ? rect.bottom + 24 : Math.max(16, rect.top - 164)) : 200;
  const tooltipLeft = rect
    ? Math.min(Math.max(16, rect.left), Math.max(16, window.innerWidth - 336))
    : 24;

  return (
    <div className="fixed inset-0 z-40 pointer-events-none">
      {/* Subtle 4-panel dark dimmer leaving the target element clickable */}
      {rect ? (
        <>
          <div
            className="fixed left-0 right-0 top-0 bg-[#08152E]/65 pointer-events-auto transition-all duration-200"
            style={{ height: `${top}px` }}
          />
          <div
            className="fixed left-0 bg-[#08152E]/65 pointer-events-auto transition-all duration-200"
            style={{ top: `${top}px`, width: `${left}px`, height: `${height}px` }}
          />
          <div
            className="fixed right-0 bg-[#08152E]/65 pointer-events-auto transition-all duration-200"
            style={{
              top: `${top}px`,
              left: `${left + width}px`,
              height: `${height}px`,
            }}
          />
          <div
            className="fixed left-0 right-0 bottom-0 bg-[#08152E]/65 pointer-events-auto transition-all duration-200"
            style={{ top: `${top + height}px` }}
          />
          {/* Blue spotlight ring */}
          <div
            className="fixed rounded-xl ring-4 ring-[#60A5FA] shadow-[0_0_0_2px_#FFFFFF] pointer-events-none transition-all duration-200"
            style={{
              top: `${top}px`,
              left: `${left}px`,
              width: `${width}px`,
              height: `${height}px`,
            }}
          />
        </>
      ) : (
        <div className="fixed inset-0 bg-[#08152E]/55 pointer-events-auto" />
      )}

      {/* Animated instruction card with arrow */}
      <div
        className="fixed w-[316px] max-w-[calc(100vw-32px)] bg-white border border-[#BFD4F2] rounded-2xl p-4 shadow-xl pointer-events-auto z-50 transition-all duration-200"
        style={{ top: `${tooltipTop}px`, left: `${tooltipLeft}px` }}
      >
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-semibold text-[#1D63ED]">
            Öyrədici Mod · Addım {step.stepNumber}/5
          </span>
          <div className="flex items-center gap-1">
            {[
              activeTab === 'profile' || onboarding.usernameChanged,
              onboarding.usernameChanged,
              onboarding.emailAdded,
              onboarding.phoneAdded,
              onboarding.passwordChanged,
            ].map((done, i) => (
              <span
                key={i}
                className={`w-2 h-2 rounded-full ${done ? 'bg-[#059669]' : 'bg-[#D7E3F4]'}`}
              />
            ))}
          </div>
        </div>

        <div className="flex items-start gap-2.5">
          <div className="text-[#1D63ED] animate-arrow-bounce mt-0.5 shrink-0">
            {placeBelow ? <ArrowUp className="w-5 h-5" /> : <ArrowDown className="w-5 h-5" />}
          </div>
          <div>
            <h4 className="text-sm font-bold text-[#0F1F3D]">{step.title}</h4>
            <p className="text-xs text-[#4A6182] mt-1 leading-relaxed">{step.description}</p>
          </div>
        </div>

        {step.id === 'go_profile' && (
          <button
            type="button"
            onClick={onGoProfile}
            className="mt-3 w-full py-2 px-3 rounded-lg bg-[#1D63ED] hover:bg-[#1650C4] text-white text-xs font-semibold cursor-pointer"
          >
            Profilə keç
          </button>
        )}

        <div className="mt-3 pt-2 border-t border-[#EDF3FB] flex items-center gap-1.5 text-[11px] text-[#647B9E]">
          <CheckCircle2 className="w-3.5 h-3.5 text-[#1D63ED] shrink-0" />
          Bütün məcburi xanalar bitdikdən sonra sayt tam açılacaq.
        </div>
      </div>
    </div>
  );
}
