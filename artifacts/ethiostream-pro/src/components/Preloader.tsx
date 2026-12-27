import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';

const PHASES = [
  'Initializing Alchemist AI',
  'Loading market structure',
  'Syncing live streams',
  'Command center ready',
];
const DURATION_MS = 2400;

export function Preloader({ onComplete }: { onComplete: () => void }) {
  const [progress, setProgress] = useState(0);
  const doneRef = useRef(false);
  const reducedMotion = useMemo(
    () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
    [],
  );

  const finish = () => {
    if (doneRef.current) return;
    doneRef.current = true;
    onComplete();
  };

  useEffect(() => {
    if (reducedMotion) {
      const t = setTimeout(finish, 350);
      return () => clearTimeout(t);
    }
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const raw = Math.min((now - start) / DURATION_MS, 1);
      // Ease-out so the counter surges, then settles into 100.
      setProgress(Math.round((1 - Math.pow(1 - raw, 3)) * 100));
      if (raw < 1) raf = requestAnimationFrame(tick);
      else setTimeout(finish, 180);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reducedMotion]);

  const phase = PHASES[Math.min(Math.floor((progress / 100) * PHASES.length), PHASES.length - 1)];

  // Deterministic gold dust — same field every load, no layout thrash.
  const particles = useMemo(
    () =>
      Array.from({ length: 42 }, (_, i) => {
        const seed = (i * 137.508) % 360;
        return {
          left: `${(seed * 7.13) % 100}%`,
          top: `${(seed * 3.71) % 100}%`,
          size: 1 + ((i * 7) % 3),
          delay: (i % 12) * 0.22,
          duration: 2.6 + (i % 5) * 0.7,
          opacity: 0.25 + ((i * 13) % 50) / 100,
        };
      }),
    [],
  );

  // Candlestick skyline rising behind the logo.
  const candles = useMemo(
    () =>
      Array.from({ length: 28 }, (_, i) => {
        const wave = Math.sin(i * 0.55) * 26 + Math.sin(i * 0.21) * 18;
        const height = 34 + wave + i * 2.1;
        return { height: Math.max(14, height), up: Math.sin(i * 1.7) > -0.35, delay: i * 0.045 };
      }),
    [],
  );

  return (
    <motion.div
      className="fixed inset-0 z-50 overflow-hidden bg-[#040404] cursor-pointer select-none"
      initial={{ opacity: 1 }}
      exit={{ opacity: 0, scale: 1.06, filter: 'blur(12px)' }}
      transition={{ duration: 0.65, ease: 'easeInOut' }}
      onClick={finish}
      role="button"
      aria-label="Skip loading"
      title="Tap to enter"
    >
      {/* Deep radial glow + grid */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 70% 55% at 50% 42%, rgba(212,175,55,0.16), transparent 65%), radial-gradient(ellipse 45% 35% at 82% 88%, rgba(34,197,94,0.08), transparent 70%), radial-gradient(ellipse 40% 30% at 12% 12%, rgba(59,130,246,0.07), transparent 70%)',
        }}
      />
      <div
        className="absolute inset-0 opacity-[0.05]"
        style={{
          backgroundImage:
            'linear-gradient(rgba(212,175,55,0.7) 1px, transparent 1px), linear-gradient(90deg, rgba(212,175,55,0.7) 1px, transparent 1px)',
          backgroundSize: '56px 56px',
          maskImage: 'radial-gradient(ellipse 75% 70% at 50% 45%, black, transparent)',
          WebkitMaskImage: 'radial-gradient(ellipse 75% 70% at 50% 45%, black, transparent)',
        }}
      />

      {/* Gold dust */}
      {particles.map((p, i) => (
        <motion.span
          key={i}
          className="absolute rounded-full bg-[#D4AF37]"
          style={{ left: p.left, top: p.top, width: p.size, height: p.size, opacity: p.opacity }}
          animate={reducedMotion ? undefined : { y: [0, -26, 0], opacity: [p.opacity, p.opacity * 0.25, p.opacity] }}
          transition={{ duration: p.duration, delay: p.delay, repeat: Infinity, ease: 'easeInOut' }}
        />
      ))}

      {/* Candlestick skyline */}
      <div className="absolute bottom-0 left-0 right-0 flex items-end justify-center gap-[6px] px-6 opacity-70 pointer-events-none">
        {candles.map((c, i) => (
          <motion.div
            key={i}
            className="relative w-[10px] sm:w-[14px] rounded-t-sm"
            style={{
              background: c.up
                ? 'linear-gradient(to top, rgba(34,197,94,0.04), rgba(34,197,94,0.5))'
                : 'linear-gradient(to top, rgba(248,113,113,0.04), rgba(248,113,113,0.45))',
              boxShadow: c.up ? '0 0 18px rgba(34,197,94,0.18)' : '0 0 18px rgba(248,113,113,0.15)',
            }}
            initial={{ height: 0 }}
            animate={{ height: c.height * 1.7 }}
            transition={{ delay: 0.25 + c.delay, duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
          >
            <span
              className="absolute left-1/2 -translate-x-1/2 -top-3 w-px h-3"
              style={{ background: c.up ? 'rgba(34,197,94,0.55)' : 'rgba(248,113,113,0.5)' }}
            />
          </motion.div>
        ))}
      </div>
      <div className="absolute bottom-0 left-0 right-0 h-40 bg-gradient-to-t from-transparent to-[#040404]/40 pointer-events-none" />

      {/* Center stage */}
      <div className="relative z-10 h-full flex flex-col items-center justify-center px-6 pb-16">
        <div className="relative w-44 h-44 sm:w-52 sm:h-52 flex items-center justify-center">
          {/* Orbit rings */}
          <motion.div
            className="absolute inset-0 rounded-full border border-dashed border-[rgba(212,175,55,0.35)]"
            animate={reducedMotion ? undefined : { rotate: 360 }}
            transition={{ duration: 14, repeat: Infinity, ease: 'linear' }}
          />
          <motion.div
            className="absolute inset-4 rounded-full border border-[rgba(212,175,55,0.14)]"
            animate={reducedMotion ? undefined : { rotate: -360 }}
            transition={{ duration: 22, repeat: Infinity, ease: 'linear' }}
          />
          {/* Progress ring */}
          <svg className="absolute inset-0 w-full h-full -rotate-90" viewBox="0 0 100 100">
            <circle cx="50" cy="50" r="47" fill="none" stroke="rgba(212,175,55,0.12)" strokeWidth="1.6" />
            <circle
              cx="50" cy="50" r="47" fill="none"
              stroke="url(#preloaderGold)" strokeWidth="1.8" strokeLinecap="round"
              strokeDasharray={2 * Math.PI * 47}
              strokeDashoffset={2 * Math.PI * 47 * (1 - progress / 100)}
              style={{ filter: 'drop-shadow(0 0 6px rgba(212,175,55,0.8))', transition: 'stroke-dashoffset 90ms linear' }}
            />
            <defs>
              <linearGradient id="preloaderGold" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#f6d365" />
                <stop offset="55%" stopColor="#D4AF37" />
                <stop offset="100%" stopColor="#22c55e" />
              </linearGradient>
            </defs>
          </svg>
          {/* Logo */}
          <motion.img
            src="/jj-trades-logo.jpg"
            alt="JJ Trades"
            className="w-28 h-28 sm:w-32 sm:h-32 rounded-full object-cover border-2 border-[rgba(212,175,55,0.8)]"
            style={{ boxShadow: '0 0 55px rgba(212,175,55,0.45), 0 0 120px rgba(212,175,55,0.18)' }}
            initial={{ scale: 0.55, opacity: 0, rotate: -6 }}
            animate={{ scale: 1, opacity: 1, rotate: 0 }}
            transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
          />
          <span className="absolute -bottom-1 px-2.5 py-0.5 rounded-full bg-black/80 border border-[rgba(212,175,55,0.45)] text-[10px] font-black tracking-widest text-[#D4AF37] tabular-nums">
            {progress}%
          </span>
        </div>

        <motion.h1
          initial={{ opacity: 0, y: 18, letterSpacing: '0.55em' }}
          animate={{ opacity: 1, y: 0, letterSpacing: '0.32em' }}
          transition={{ delay: 0.35, duration: 0.9, ease: 'easeOut' }}
          className="mt-7 text-3xl sm:text-5xl font-serif font-black text-center whitespace-nowrap"
          style={{
            background: 'linear-gradient(120deg, #8a6d1f, #f6d365 38%, #fff7d6 50%, #D4AF37 62%, #8a6d1f)',
            backgroundSize: '200% auto',
            WebkitBackgroundClip: 'text',
            WebkitTextFillColor: 'transparent',
          }}
        >
          JJ NEXUS PRO
        </motion.h1>
        <motion.p
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.7, duration: 0.7 }}
          className="mt-2 text-[11px] sm:text-xs tracking-[0.42em] uppercase text-gray-400 text-center"
        >
          The Ultimate Trading Command Center
        </motion.p>

        {/* Progress bar + phase */}
        <div className="mt-10 w-64 sm:w-80">
          <div className="h-[5px] rounded-full bg-white/[0.06] overflow-hidden border border-white/[0.04]">
            <div
              className="h-full rounded-full"
              style={{
                width: `${progress}%`,
                background: 'linear-gradient(90deg, #8a6d1f, #D4AF37, #f6d365, #22c55e)',
                boxShadow: '0 0 16px rgba(212,175,55,0.75)',
                transition: 'width 90ms linear',
              }}
            />
          </div>
          <div className="mt-3 flex items-center justify-between text-[10px] font-mono uppercase tracking-widest">
            <motion.span
              key={phase}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              className="text-[#D4AF37]"
            >
              {phase}
              <span className="animate-pulse">…</span>
            </motion.span>
            <span className="text-gray-600">XAUUSD · LIVE</span>
          </div>
        </div>

        <motion.p
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 1.4 }}
          className="mt-8 text-[10px] tracking-[0.3em] uppercase text-gray-600"
        >
          Tap anywhere to enter
        </motion.p>
      </div>

      {/* Ethiopian tricolor base */}
      <motion.div
        className="absolute bottom-0 left-0 right-0 h-[5px] flex z-10"
        initial={{ scaleX: 0 }}
        animate={{ scaleX: 1 }}
        transition={{ delay: 0.3, duration: 1.1, ease: [0.22, 1, 0.36, 1] }}
        style={{ transformOrigin: 'left' }}
      >
        <div className="flex-1 bg-[#078930]" />
        <div className="flex-1 bg-[#FCDD09]" />
        <div className="flex-1 bg-[#DA121A]" />
      </motion.div>
    </motion.div>
  );
}
