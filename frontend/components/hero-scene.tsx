/** Decorative 3D shapes for the welcome banner: books and a graduation cap. */
export function HeroScene() {
  return (
    <svg className="hero-scene" viewBox="84 30 242 148" aria-hidden focusable="false">
      <defs>
        <linearGradient id="hero-page" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#fff" /><stop offset="1" stopColor="#cfdde2" /></linearGradient>
        <linearGradient id="hero-blue" x1="0" x2="1"><stop offset="0" stopColor="#6fb0f5" /><stop offset="1" stopColor="#2c62b8" /></linearGradient>
        <linearGradient id="hero-coral" x1="0" x2="1"><stop offset="0" stopColor="#ffa58d" /><stop offset="1" stopColor="#d2553f" /></linearGradient>
        <linearGradient id="hero-cap" x1="0" x2="1" y2="1"><stop offset="0" stopColor="#4c6a86" /><stop offset="1" stopColor="#1b2f45" /></linearGradient>
        <filter id="hero-soft" x="-30%" y="-60%" width="160%" height="220%"><feGaussianBlur stdDeviation="6" /></filter>
      </defs>
      <ellipse cx="205" cy="164" rx="120" ry="9" fill="#0b3540" opacity=".45" filter="url(#hero-soft)" />
      {/* two closed books */}
      <rect x="112" y="134" width="180" height="28" rx="9" fill="url(#hero-blue)" />
      <rect x="126" y="139" width="166" height="18" rx="4" fill="url(#hero-page)" />
      <path d="M130 145h160M130 151h160" stroke="#b3c6cd" strokeWidth="1" />
      <rect x="130" y="106" width="150" height="27" rx="9" fill="url(#hero-coral)" />
      <rect x="130" y="111" width="137" height="17" rx="4" fill="url(#hero-page)" />
      <path d="M130 117h135M130 122h135" stroke="#b3c6cd" strokeWidth="1" />
      {/* cap */}
      <path d="M170 76v20c0 14 70 14 70 0V76z" fill="#223a52" />
      <path d="M205 42 278 70 205 98 132 70z" fill="url(#hero-cap)" />
      <path d="M205 42 278 70l-3 1-70-26-70 26-3-1z" fill="#8fb0cc" opacity=".7" />
      <path d="M205 70 262 79v20" fill="none" stroke="#f7c65c" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M257 98h10l2 16h-14z" fill="#f7c65c" />
    </svg>
  );
}
