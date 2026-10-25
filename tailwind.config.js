/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: {
        // San Francisco on Apple devices, Inter (closest open cut) elsewhere.
        sans: ['-apple-system', 'BlinkMacSystemFont', 'Inter', 'Segoe UI', 'system-ui', 'sans-serif'],
      },
      colors: {
        // Apple palette. The stock slate/blue scales are replaced so every
        // existing utility (text-slate-500, bg-blue-600, ...) picks up the
        // system grays and the system blue.
        slate: {
          50: '#f5f5f7',
          100: '#ebebf0',
          200: '#d2d2d7',
          300: '#c7c7cc',
          400: '#8e8e93',
          500: '#6e6e73',
          600: '#515154',
          700: '#3a3a3c',
          800: '#2c2c2e',
          900: '#1d1d1f',
          950: '#000000',
        },
        blue: {
          50: '#eef6ff',
          100: '#d9ebff',
          200: '#b3d7ff',
          300: '#7dbbff',
          400: '#409cff',
          500: '#0a84ff',
          600: '#0071e3',
          700: '#0062c4',
          800: '#00509e',
          900: '#003f7d',
          950: '#002a54',
        },
        // Legacy accent names still used across components; they resolve to
        // system blue (plus the accessible system green).
        neon: {
          cyan: '#409cff',
          purple: '#0a84ff',
          pink: '#0071e3',
          green: '#248a3d',
        },
        // Theme-aware tokens (values flip in index.css for dark mode).
        ink: 'rgb(var(--ink) / <alpha-value>)',
        line: 'rgb(var(--ink) / 0.1)',
        well: 'rgb(var(--ink) / 0.04)',
        field: 'var(--field)',
        glass: {
          light: 'rgba(255, 255, 255, 0.72)',
          dark: 'rgba(30, 30, 32, 0.72)',
        },
      },
      borderRadius: {
        xl: '0.875rem',
        '2xl': '1.25rem',
        '3xl': '1.75rem',
      },
      backdropBlur: {
        xs: '2px',
      },
      boxShadow: {
        glass: 'var(--lift)',
        neon: '0 1px 0 0 rgb(255 255 255 / 0.2) inset, 0 8px 20px -10px rgb(0 113 227 / 0.65)',
      },
      animation: {
        'fade-in': 'fadeIn 0.5s ease-in-out',
        'slide-up': 'slideUp 0.3s ease-out',
      },
      keyframes: {
        fadeIn: {
          '0%': { opacity: '0' },
          '100%': { opacity: '1' },
        },
        slideUp: {
          '0%': { transform: 'translateY(20px)', opacity: '0' },
          '100%': { transform: 'translateY(0)', opacity: '1' },
        },
      },
    },
  },
  plugins: [
    // Hover-revealed controls stay visible on touch screens, which cannot hover.
    ({ addVariant }) => addVariant('can-hover', '@media (hover: hover) and (pointer: fine)'),
  ],
}
