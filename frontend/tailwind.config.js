/** @type {import('tailwindcss').Config} */
import defaultColors from 'tailwindcss/colors';
import plugin from 'tailwindcss/plugin';

/**
 * Theme system
 * ------------
 * Semantic tokens (bg, surface, ink, muted, line, subtle, accent, on-accent) are CSS variables
 * swapped by the `theme-light` / `theme-dark` class on <html>. Use them for all new UI
 * (`bg-surface`, `text-muted`, `border-line`, …). Opacity modifiers work (`bg-ink/10`).
 *
 * Legacy `slate-*` / `white` classes are mapped onto the same tokens so older screens follow
 * the theme until they are restyled; don't use them in new code.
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

// Legacy slate step -> token (both themes; the old light theme was an inverted slate scale)
const SLATE_TO_TOKEN = {
  50: 'ink', 100: 'ink', 200: 'ink', 300: 'ink', 400: 'muted', 500: 'muted',
  600: 'line', 700: 'line', 800: 'subtle', 900: 'surface', 950: 'bg',
};

// Legacy accent text shades (until every screen is restyled). Light theme uses darker tones.
const ACCENTS = ['emerald', 'teal', 'red', 'amber', 'indigo', 'blue', 'purple', 'rose', 'sky'];
const ACCENT_STEPS = [200, 300, 400];
const LIGHT_ACCENT_MAP = { 200: 800, 300: 700, 400: 600 };

const toRgb = (hex) => {
  const n = parseInt(hex.replace('#', ''), 16);
  return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`;
};
const cssVar = (name) => `rgb(var(--${name}) / <alpha-value>)`;

const buildVars = (name) => {
  const vars = Object.fromEntries(TOKENS.map((t) => [`--${t}`, toRgb(THEMES[name][t])]));
  ACCENTS.forEach((accent) => {
    ACCENT_STEPS.forEach((s) => {
      const source = name === 'light' ? LIGHT_ACCENT_MAP[s] : s;
      vars[`--${accent}-${s}`] = toRgb(defaultColors[accent][source]);
    });
  });
  return vars;
};

const accentColors = Object.fromEntries(
  ACCENTS.map((name) => [
    name,
    {
      ...defaultColors[name],
      ...Object.fromEntries(ACCENT_STEPS.map((s) => [s, cssVar(`${name}-${s}`)])),
    },
  ])
);

export default {
  darkMode: ['class', '.theme-dark'],
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        ...Object.fromEntries(TOKENS.map((t) => [t, cssVar(t)])),
        ...accentColors,
        white: cssVar('ink'),
        slate: Object.fromEntries(Object.entries(SLATE_TO_TOKEN).map(([s, t]) => [s, cssVar(t)])),
        'app-bg': cssVar('bg'),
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
