import React, { createContext, useContext, useEffect, useState } from 'react';

type Theme = 'light' | 'dark';
export type PlanVisualTier = 'standard' | 'premium';

interface ThemeContextValue {
  theme: Theme;
  toggleTheme: () => void;
  setTheme: (theme: Theme) => void;
  planTier: PlanVisualTier;
  setPlanTier: (tier: PlanVisualTier) => void;
}

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined);

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setThemeState] = useState<Theme>(() => {
    try {
      const saved = localStorage.getItem('dukaan_theme');
      if (saved === 'light' || saved === 'dark') return saved;
      return 'dark';
    } catch {
      return 'dark';
    }
  });

  // Visual tier preview only — does not affect billing, pricing, or permissions
  const [planTier, setPlanTierState] = useState<PlanVisualTier>(() => {
    try {
      const saved = localStorage.getItem('dukaan_plan_preview');
      return saved === 'premium' ? 'premium' : 'standard';
    } catch {
      return 'standard';
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('dukaan_theme', theme);
    } catch {
      // ignore storage errors
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme === 'dark' ? '#08090c' : '#f7f5f0');
    }
  }, [theme]);

  useEffect(() => {
    document.documentElement.dataset.plan = planTier;
    try {
      localStorage.setItem('dukaan_plan_preview', planTier);
    } catch {
      // ignore storage errors
    }
  }, [planTier]);

  const toggleTheme = () => setThemeState((prev) => (prev === 'light' ? 'dark' : 'light'));
  const setTheme = (next: Theme) => setThemeState(next);
  const setPlanTier = (next: PlanVisualTier) => setPlanTierState(next);

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme, setTheme, planTier, setPlanTier }}>
      {children}
    </ThemeContext.Provider>
  );
};

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within ThemeProvider');
  return ctx;
}
