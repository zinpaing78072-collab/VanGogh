/**
 * Transport and row icons. Inline SVG keeps every glyph in the same box: text
 * symbols (`▶`, `❚❚`) vary by platform font and were the reason the play
 * button lost its mark and the queue circle sat off-centre.
 */
export interface IconProps {
  className?: string;
}

export function PlayIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
      <path d="M8 5.2v13.6a.8.8 0 0 0 1.22.68l10.5-6.8a.8.8 0 0 0 0-1.36L9.22 4.52A.8.8 0 0 0 8 5.2Z" fill="currentColor" />
    </svg>
  );
}

export function PauseIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
      <rect x="6.5" y="5" width="4" height="14" rx="1" fill="currentColor" />
      <rect x="13.5" y="5" width="4" height="14" rx="1" fill="currentColor" />
    </svg>
  );
}

export function PrevIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
      <rect x="5" y="5" width="2.6" height="14" rx="0.8" fill="currentColor" />
      <path d="M19 6.4v11.2a.8.8 0 0 1-1.2.7l-8.1-5.6a.8.8 0 0 1 0-1.4l8.1-5.6a.8.8 0 0 1 1.2.7Z" fill="currentColor" />
    </svg>
  );
}

export function NextIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
      <rect x="16.4" y="5" width="2.6" height="14" rx="0.8" fill="currentColor" />
      <path d="M5 6.4v11.2a.8.8 0 0 0 1.2.7l8.1-5.6a.8.8 0 0 0 0-1.4L6.2 5.7A.8.8 0 0 0 5 6.4Z" fill="currentColor" />
    </svg>
  );
}

export function StopIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="false" focusable="false">
      <rect x="6" y="6" width="12" height="12" rx="1.5" fill="currentColor" />
    </svg>
  );
}

export function ShuffleIcon({ className }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      aria-hidden="true"
      focusable="false"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M3 6h3.2c1.2 0 2.3.6 3 1.6l5.6 8.8c.7 1 1.8 1.6 3 1.6H21" />
      <path d="m18 4.2 3 3.8-3 3.8" />
      <path d="M3 18h3.2c1.2 0 2.3-.6 3-1.6l.7-1.1" />
      <path d="m18 14.2 3 3.8-3 3.8" />
      <path d="m14.2 8.3.6-.9c.7-1 1.8-1.6 3-1.6H21" />
    </svg>
  );
}

export function RepeatIcon({ className }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      aria-hidden="true"
      focusable="false"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M17 3.2 20 6l-3 2.8" />
      <path d="M4 11V9.8C4 7.7 5.7 6 7.8 6H20" />
      <path d="m7 20.8-3-2.8 3-2.8" />
      <path d="M20 13v1.2c0 2.1-1.7 3.8-3.8 3.8H4" />
    </svg>
  );
}

export function RepeatOneIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
      <g fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M17 3.2 20 6l-3 2.8" />
        <path d="M4 11V9.8C4 7.7 5.7 6 7.8 6H20" />
        <path d="m7 20.8-3-2.8 3-2.8" />
        <path d="M20 13v1.2c0 2.1-1.7 3.8-3.8 3.8H4" />
      </g>
      <text x="12" y="15.4" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="currentColor">
        1
      </text>
    </svg>
  );
}

export function VolumeIcon({ className }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      aria-hidden="true"
      focusable="false"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M4 9.5h3.2L12 5.6v12.8L7.2 14.5H4z" fill="currentColor" stroke="none" />
      <path d="M15.2 9a4.2 4.2 0 0 1 0 6" />
      <path d="M17.8 6.4a7.7 7.7 0 0 1 0 11.2" />
    </svg>
  );
}

export function MutedIcon({ className }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      aria-hidden="true"
      focusable="false"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M4 9.5h3.2L12 5.6v12.8L7.2 14.5H4z" fill="currentColor" stroke="none" />
      <path d="m15.5 9.5 5 5" />
      <path d="m20.5 9.5-5 5" />
    </svg>
  );
}

export function CloseIcon({ className }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      aria-hidden="true"
      focusable="false"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    >
      <path d="m6 6 12 12M18 6 6 18" />
    </svg>
  );
}

export function GripIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 12 18" className={className} aria-hidden="true" focusable="false">
      {[4, 9, 14].map((y) => (
        <g key={y} fill="currentColor">
          <circle cx="3.5" cy={y} r="1.25" />
          <circle cx="8.5" cy={y} r="1.25" />
        </g>
      ))}
    </svg>
  );
}

export function FullscreenIcon({ className }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      aria-hidden="true"
      focusable="false"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
    </svg>
  );
}
