export default function AetherforgeMark({ size = 32 }: { size?: number }) {
  return (
    <svg
      className="brand-mark"
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden
    >
      <defs>
        <linearGradient id="af-face-top" x1="18" y1="14" x2="46" y2="30" gradientUnits="userSpaceOnUse">
          <stop stopColor="#9AF4FF" />
          <stop offset="1" stopColor="#55E6FF" />
        </linearGradient>
        <linearGradient id="af-face-left" x1="14" y1="24" x2="32" y2="52" gradientUnits="userSpaceOnUse">
          <stop stopColor="#4F7CFF" />
          <stop offset="1" stopColor="#2A3FBF" />
        </linearGradient>
        <linearGradient id="af-face-right" x1="32" y1="24" x2="52" y2="50" gradientUnits="userSpaceOnUse">
          <stop stopColor="#C084FF" />
          <stop offset="1" stopColor="#6D3DFF" />
        </linearGradient>
        <linearGradient id="af-ring" x1="6" y1="18" x2="58" y2="48" gradientUnits="userSpaceOnUse">
          <stop stopColor="#55E6FF" />
          <stop offset="0.48" stopColor="#7C8CFF" />
          <stop offset="1" stopColor="#C084FF" />
        </linearGradient>
        <radialGradient id="af-core" cx="32" cy="30" r="10" gradientUnits="userSpaceOnUse">
          <stop stopColor="#F4FDFF" />
          <stop offset="0.45" stopColor="#55E6FF" />
          <stop offset="1" stopColor="#55E6FF" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill="#090C10" />
      <ellipse cx="32" cy="33" rx="25" ry="11.5" transform="rotate(-18 32 33)" stroke="url(#af-ring)" strokeWidth="1.7" opacity="0.95" />
      <ellipse cx="32" cy="33" rx="25" ry="11.5" transform="rotate(28 32 33)" stroke="url(#af-ring)" strokeWidth="1.15" opacity="0.55" />
      <path d="M32 14.5 47.2 23.2 32 31.8 16.8 23.2Z" fill="url(#af-face-top)" />
      <path d="M16.8 23.2 32 31.8 32 49.2 16.8 40.6Z" fill="url(#af-face-left)" />
      <path d="M47.2 23.2 47.2 40.6 32 49.2 32 31.8Z" fill="url(#af-face-right)" />
      <path d="M32 14.5 47.2 23.2 32 31.8 16.8 23.2Z" stroke="#E8FBFF" strokeOpacity="0.55" strokeWidth="0.7" />
      <path d="M16.8 23.2 32 31.8 32 49.2 16.8 40.6Z" stroke="#D7E4FF" strokeOpacity="0.28" strokeWidth="0.6" />
      <path d="M47.2 23.2 47.2 40.6 32 49.2 32 31.8Z" stroke="#F0E4FF" strokeOpacity="0.28" strokeWidth="0.6" />
      <circle cx="32" cy="31.6" r="3.1" fill="url(#af-core)" />
      <circle cx="32" cy="31.6" r="1.35" fill="#F7FEFF" />
      <circle cx="10.8" cy="28.4" r="2.05" fill="#55E6FF" />
      <circle cx="52.6" cy="24.8" r="1.85" fill="#C084FF" />
      <circle cx="41.8" cy="46.6" r="1.7" fill="#7C8CFF" />
      <circle cx="10.8" cy="28.4" r="0.7" fill="#F7FEFF" />
      <circle cx="52.6" cy="24.8" r="0.65" fill="#F7FEFF" />
      <circle cx="41.8" cy="46.6" r="0.6" fill="#F7FEFF" />
    </svg>
  );
}
