import { useEffect, useState } from 'react';

export type ThemeMode = 'light' | 'dark';

export interface TreeThemePalette {
  mode: ThemeMode;
  background: string;
  branch: string;
  negativeBranch: string;
  branchHighlight: string;
  tipLabel: string;
  supportLabel: string;
  nodeDot: string;
  nodeHover: string;
  nodeSelected: string;
  collapsedFill: string;
  collapsedStroke: string;
  scaleBar: string;
  scaleBarBg: string;
}

/**
 * High-contrast scientific color palettes aligned with `src/app/index.css`
 * semantic dark/light tokens (hex strings for universal PixiJS WebGL/Canvas support).
 */
const DARK_PALETTE: TreeThemePalette = {
  mode: 'dark',
  background: '#0a0a0a',
  branch: '#94a3b8',
  negativeBranch: '#f87171',
  branchHighlight: '#38bdf8',
  tipLabel: '#e2e8f0',
  supportLabel: '#38bdf8',
  nodeDot: '#64748b',
  nodeHover: '#fbbf24',
  nodeSelected: '#38bdf8',
  collapsedFill: '#172536',
  collapsedStroke: '#38bdf8',
  scaleBar: '#e2e8f0',
  scaleBarBg: '#141414',
};

const LIGHT_PALETTE: TreeThemePalette = {
  mode: 'light',
  background: '#fcfcfc',
  branch: '#475569',
  negativeBranch: '#dc2626',
  branchHighlight: '#0284c7',
  tipLabel: '#0f172a',
  supportLabel: '#0369a1',
  nodeDot: '#64748b',
  nodeHover: '#d97706',
  nodeSelected: '#0284c7',
  collapsedFill: '#e0f2fe',
  collapsedStroke: '#0284c7',
  scaleBar: '#0f172a',
  scaleBarBg: '#f1f5f9',
};

export function getTreeThemePalette(mode: ThemeMode): TreeThemePalette {
  return mode === 'dark' ? DARK_PALETTE : LIGHT_PALETTE;
}

function readSystemTheme(): ThemeMode {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return 'dark';
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

/**
 * Reactive hook tracking the OS/browser `prefers-color-scheme` preference.
 */
export function useSystemTheme(): ThemeMode {
  const [theme, setTheme] = useState<ThemeMode>(readSystemTheme);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = (event: MediaQueryListEvent) => {
      setTheme(event.matches ? 'dark' : 'light');
    };
    setTheme(mq.matches ? 'dark' : 'light');

    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', handleChange);
      return () => mq.removeEventListener('change', handleChange);
    }
    // Legacy Safari fallback
    mq.addListener(handleChange);
    return () => mq.removeListener(handleChange);
  }, []);

  return theme;
}
