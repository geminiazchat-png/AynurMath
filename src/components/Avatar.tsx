import { useState } from 'react';
import { DEFAULT_AVATAR_URL } from '../shared/types';

interface AvatarProps {
  src?: string;
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  xs: 'w-7 h-7 text-[11px]',
  sm: 'w-9 h-9 text-xs',
  md: 'w-11 h-11 text-sm',
  lg: 'w-16 h-16 text-xl',
  xl: 'w-20 h-20 text-2xl',
};

export function Avatar({ src, name, size = 'md', className = '' }: AvatarProps) {
  const [customFailed, setCustomFailed] = useState(false);
  const [defaultFailed, setDefaultFailed] = useState(false);

  const initials = (name || 'A')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  const resolvedSrc = src && !customFailed ? src : !defaultFailed ? DEFAULT_AVATAR_URL : '';

  if (resolvedSrc) {
    return (
      <img
        src={resolvedSrc}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => {
          if (resolvedSrc === DEFAULT_AVATAR_URL) {
            setDefaultFailed(true);
          } else {
            setCustomFailed(true);
          }
        }}
        className={`${SIZE_CLASSES[size]} rounded-full object-cover object-center border border-[#DCE7F5] bg-[#F4F8FD] shrink-0 ${className}`}
      />
    );
  }

  return (
    <div
      className={`${SIZE_CLASSES[size]} rounded-full bg-[#1D63ED] text-white font-semibold flex items-center justify-center border border-[#1751C4]/20 shrink-0 select-none ${className}`}
      aria-label={name}
    >
      {initials || 'A'}
    </div>
  );
}
