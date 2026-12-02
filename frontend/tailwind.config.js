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
    bg: '#F7F5F0', surface: '#FFFFFF', ink: '#141413', muted: '#57534E',
    line: '#E4DFD7', subtle: '#EFECE6', accent: '#B02E12', 'on-accent': '#FFFFFF',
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
      borderRadius: { md: '6px', DEFAULT: '8px', lg: '8px', xl: '12px' },
      transitionTimingFunction: {
        weighted: 'cubic-bezier(0.22, 1, 0.36, 1)',
      },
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
