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
    bg: '#0E1E19', surface: '#142821', ink: '#F1EBD0', muted: '#9DB0A4',
    line: '#24392F', subtle: '#1B3229', accent: '#F2D34B', 'on-accent': '#0E1E19',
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
