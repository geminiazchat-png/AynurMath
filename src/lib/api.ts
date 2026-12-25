// Shared frontend helpers & persistent session token wrappers.
// All backend operations now communicate directly with Supabase via src/lib/supabaseService.ts.

export {
  getSessionToken as getMemoryToken,
  setSessionToken as setMemoryToken,
} from './supabaseService';

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function resizeImageToDataUrl(file: File, maxDim = 256): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Şəkil oxuna bilmədi.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Şəkil formatı dəstəklənmir.'));
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let { width, height } = img;
        const scale = Math.min(1, maxDim / Math.max(width, height));
        width = Math.max(1, Math.round(width * scale));
        height = Math.max(1, Math.round(height * scale));
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Şəkil emal edilə bilmədi.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.84));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function formatDateTimeAZ(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${dd}.${mm}.${yyyy} ${hh}:${min}`;
}

export function formatDurationAZ(ms: number): string {
  if (ms <= 0) return '0 san';
  const totalSec = Math.floor(ms / 1000);
  if (totalSec < 60) {
    const salise = Math.floor((ms % 1000) / (1000 / 60));
    return `${totalSec} san ${salise} sal`;
  }
  const days = Math.floor(totalSec / 86400);
  if (days >= 365000) return `${Math.floor(days / 365000)} minillik`;
  if (days >= 36500) return `${Math.floor(days / 36500)} əsr`;
  if (days >= 365) return `${Math.floor(days / 365)} il`;
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (days > 0) return `${days} gün ${hours} saat`;
  if (hours > 0) return `${hours} saat ${mins} dəq`;
  return `${mins} dəq ${secs} san`;
}

export function blockSpaceKey(e: React.KeyboardEvent<HTMLInputElement>): void {
  if (e.key === ' ' || e.code === 'Space') {
    e.preventDefault();
  }
}
