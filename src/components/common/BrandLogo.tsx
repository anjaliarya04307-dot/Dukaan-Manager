import React, { useState } from 'react';
import dmLogoMark from '../../assets/images/dukaan_logo_mark_1798195865209.jpg';
import dmSplashEmblem from '../../assets/images/dukaan_splash_emblem_1798195868350.jpg';

interface BrandLogoProps {
  src?: string;
  alt?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'hero';
  variant?: 'mark' | 'emblem';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<BrandLogoProps['size']>, string> = {
  xs: 'w-7 h-7 rounded-lg',
  sm: 'w-8 h-8 rounded-lg',
  md: 'w-9 h-9 rounded-xl',
  lg: 'w-12 h-12 rounded-xl',
  xl: 'w-16 h-16 rounded-2xl',
  hero: 'w-32 h-32 sm:w-40 sm:h-40 rounded-full',
};

export const BrandLogo: React.FC<BrandLogoProps> = ({
  src,
  alt = 'Dukaan Manager',
  size = 'md',
  variant,
  className = '',
}) => {
  const [failed, setFailed] = useState(false);
  const resolvedVariant = variant ?? (size === 'hero' || size === 'xl' ? 'emblem' : 'mark');
  const defaultLogo = resolvedVariant === 'emblem' ? dmSplashEmblem : dmLogoMark;
  const logoSrc = src && src.trim().length > 0 ? src : defaultLogo;

  if (failed) {
    return (
      <div
        aria-label={alt}
        className={`${SIZE_CLASSES[size]} bg-[#08090c] border border-[#d4af37]/40 flex items-center justify-center shrink-0 select-none ${className}`}
      >
        <span className="font-display font-extrabold text-gold-metallic tracking-tight text-xs sm:text-sm">
          DM
        </span>
      </div>
    );
  }

  return (
    <img
      src={logoSrc}
      alt={alt}
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${SIZE_CLASSES[size]} object-cover bg-[#08090c] border border-[#d4af37]/25 shrink-0 select-none ${className}`}
    />
  );
};
