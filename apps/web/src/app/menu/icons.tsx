import type { PICKABLE_MODES } from '@dj-experience/game';
import type { ReactNode } from 'react';

type PickableMode = (typeof PICKABLE_MODES)[number];

/** A 20px line icon, decorative: whatever it marks is always named in text beside it. */
function Icon({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <svg
      className={['icon', className].filter(Boolean).join(' ')}
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

const MODE_ICON_PATHS: Record<PickableMode, ReactNode> = {
  career: (
    <>
      <path d="M22 7l-8.5 8.5-5-5L2 17" />
      <path d="M16 7h6v6" />
    </>
  ),
  challenge: (
    <>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="5" />
      <circle cx="12" cy="12" r="1" />
    </>
  ),
  dailyChallenge: (
    <>
      <rect x="3" y="4.5" width="18" height="17" rx="2.5" />
      <path d="M16 2.5v4M8 2.5v4M3 10h18" />
    </>
  ),
  freePlay: <path d="M12 12c-2-2.67-4-4-6-4a4 4 0 1 0 0 8c2 0 4-1.33 6-4zm0 0c2 2.67 4 4 6 4a4 4 0 0 0 0-8c-2 0-4 1.33-6 4z" />,
  tutorial: (
    <>
      <path d="M22 10L12 5 2 10l10 5 10-5z" />
      <path d="M6 12v5c3 2.5 9 2.5 12 0v-5M22 10v6" />
    </>
  ),
};

export function ModeIcon({ mode }: { mode: PickableMode }) {
  return <Icon className="mode-icon">{MODE_ICON_PATHS[mode]}</Icon>;
}

export function LockIcon() {
  return (
    <Icon className="lock-icon">
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7.5a4 4 0 0 1 8 0V11" />
    </Icon>
  );
}

export function ArrowIcon() {
  return (
    <Icon className="arrow-icon">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </Icon>
  );
}
