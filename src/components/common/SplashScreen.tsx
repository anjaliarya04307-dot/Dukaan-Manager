import React from 'react';
import { BrandLogo } from './BrandLogo';

interface SplashScreenProps {
  message?: string;
}

export const SplashScreen: React.FC<SplashScreenProps> = ({
  message = 'Preparing your workspace...',
}) => {
  return (
    <div
      className="fixed inset-0 z-50 bg-[#07080a] text-[#f5f6f8] pt-safe pb-safe flex flex-col items-center justify-center px-6 text-center overflow-hidden"
      role="status"
      aria-label="Loading Dukaan Manager"
    >
      {/* Subtle radial royal gold ambient backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 42%, rgba(212, 175, 55, 0.14) 0%, rgba(8, 9, 12, 0.96) 56%, #07080a 100%)',
        }}
      />

      <div className="relative z-10 flex flex-col items-center max-w-md w-full">
        {/* Animated DM + AI Microphone Emblem */}
        <div className="relative flex items-center justify-center mb-7">
          <div
            aria-hidden="true"
            className="absolute -inset-3 rounded-full border border-[#d4af37]/30 dm-animate-ring"
          />
          <div
            aria-hidden="true"
            className="absolute -inset-6 rounded-full border border-[#d4af37]/12"
          />
          <BrandLogo
            size="hero"
            variant="emblem"
            alt="Dukaan Manager — Powered by BETU AI"
            className="border-[#d4af37]/45 shadow-[0_0_48px_rgba(212,175,55,0.16)]"
          />
        </div>

        {/* Official Brand Identity & Taglines */}
        <div className="space-y-2 dm-animate-fade-up">
          <p className="text-xs font-medium tracking-[0.22em] text-[#d4af37]">
            Welcome to
          </p>
          <h1 className="font-display font-extrabold text-3xl sm:text-4xl tracking-tight text-gold-metallic">
            Dukaan Manager
          </h1>
          <p className="text-xs sm:text-sm font-medium tracking-[0.14em] text-[#c9cdd4] pt-0.5">
            Powered by <span className="text-[#f2dda0] font-semibold">BETU AI</span>
          </p>
        </div>

        <div className="mt-6 space-y-1 dm-animate-fade-up">
          <p className="text-sm sm:text-base font-medium text-[#f5f6f8]">
            Manage Smarter, Grow Faster.
          </p>
          <p className="text-xs text-[#9ca3af]">
            One Platform. Complete Business Control.
          </p>
        </div>

        {/* Lightweight Gold Shimmer Loading Bar */}
        <div className="mt-8 w-44 sm:w-52 space-y-2.5">
          <div className="h-[2px] w-full bg-[#1f2330] rounded-full overflow-hidden">
            <div
              className="h-full w-1/2 rounded-full dm-animate-shimmer"
              style={{
                background:
                  'linear-gradient(90deg, transparent 0%, #d4af37 50%, #f3e0a4 100%)',
              }}
            />
          </div>
          <p className="text-[11px] text-[#9ca3af]">{message}</p>
        </div>
      </div>
    </div>
  );
};
