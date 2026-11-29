/** @type {import('tailwindcss').Config} */
import plugin from 'tailwindcss/plugin';

/**
 * Theme system
 * ------------
 * Semantic tokens (bg, surface, ink, muted, line, subtle, accent, on-accent) are CSS variables
 * swapped by the `theme-light` / `theme-dark` class on <html>. Use them for all new UI
 * (`bg-surface`, `text-muted`, `border-line`, …). Opacity modifiers work (`bg-ink/10`).
 */
const THEMES = {
  light: {
    bg: '#CFE3F7', surface: '#EAF3FC', ink: '#10203A', muted: '#45546F',
    line: '#A9C8E8', subtle: '#BCD6F1', accent: '#B02E12', 'on-accent': '#EAF3FC',
  },
  dark: {
    bg: '#15110E', surface: '#1D1814', ink: '#F1E7D6', muted: '#B0A291',
    line: '#2E2620', subtle: '#251F1A', accent: '#F2D34B', 'on-accent': '#15110E',
  },
};
const TOKENS = Object.keys(THEMES.light);

const toRgb = (hex) => {
  const n = parseInt(hex.replace('#', ''), 16);
  return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`;
};
const cssVar = (name) => `rgb(var(--${name}) / <alpha-value>)`;

const buildVars = (name) => Object.fromEntries(TOKENS.map((t) => [`--${t}`, toRgb(THEMES[name][t])]));

export default {
  darkMode: ['class', '.theme-dark'],
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        ...Object.fromEntries(TOKENS.map((t) => [t, cssVar(t)])),
      },
      fontFamily: {
        sans: ['"Sofia Sans"', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
      borderRadius: { DEFAULT: '8px', lg: '10px' },
    },
  },
  plugins: [
    plugin(({ addBase }) => {
      addBase({
        ':root, .theme-dark': { ...buildVars('dark'), colorScheme: 'dark' },
        '.theme-light': { ...buildVars('light'), colorScheme: 'light' },
      });
    }),
  ],
};
