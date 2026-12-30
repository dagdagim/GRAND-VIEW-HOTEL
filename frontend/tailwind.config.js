/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        hotel: {
          50: '#fbf9f5',
          100: '#f5f0e6',
          200: '#eadecb',
          300: '#dec7a9',
          400: '#cdab83',
          500: '#b88d5e',
          600: '#9d714a',
          700: '#7d573b',
          800: '#644633',
          900: '#523a2c',
        },
        gold: {
          DEFAULT: '#b38728',
          light: '#d4af37',
          dark: '#916b1f',
          50: '#faf6ea',
          100: '#f4ebd0',
          200: '#ead9a6',
          300: '#dfc370',
          400: '#d4af37',
          500: '#b38728',
          600: '#916b1f',
          700: '#745519',
          800: '#574013',
          900: '#3d2d0e',
        },
        navy: {
          50: '#f1f5fa',
          100: '#dfe7f2',
          200: '#bccbe0',
          300: '#8fa6c6',
          400: '#5f7ba4',
          500: '#425d86',
          600: '#32486b',
          700: '#273a57',
          800: '#1c2b43',
          900: '#121e32',
          950: '#0a1220',
        },
        charcoal: {
          DEFAULT: '#1e293b',
          light: '#334155',
          dark: '#0f172a',
        },
        // Guest website, see DESIGN.md
        pine: { DEFAULT: '#24423a', dark: '#162c26', soft: '#3d6156' },
        ink: '#14211d',
        moss: '#55645e',
        mist: '#eef2f0',
        line: '#d5ddd9',
        lamp: '#e8b454',
        madder: '#8f2f38',
        surface: {
          page: '#f8f9fa',
          card: '#ffffff',
          sidebar: '#0f172a',
          subtle: '#f1f5f9',
        }
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
        serif: ['Playfair Display', 'Georgia', 'serif'],
        display: ['Marcellus', 'Noto Serif Ethiopic', 'Georgia', 'serif'],
        body: ['Hanken Grotesk', 'system-ui', 'sans-serif'],
      },
      spacing: { 18: '4.5rem' },
      boxShadow: {
        '2xs': '0 1px 1px 0 rgb(15 23 42 / 0.04)',
        xs: '0 1px 2px 0 rgb(15 23 42 / 0.05)',
      },
      backdropBlur: { xs: '4px' },
      keyframes: {
        'fade-in': { from: { opacity: '0' }, to: { opacity: '1' } },
        'pop-in': {
          from: { opacity: '0', transform: 'translateY(6px) scale(0.98)' },
          to: { opacity: '1', transform: 'none' },
        },
        'slide-in': { from: { transform: 'translateX(-100%)' }, to: { transform: 'none' } },
      },
      animation: {
        'fade-in': 'fade-in 150ms ease-out',
        'pop-in': 'pop-in 180ms ease-out',
        'slide-in': 'slide-in 200ms ease-out',
        in: 'pop-in 180ms ease-out',
      },
    },
  },
  plugins: [],
}
