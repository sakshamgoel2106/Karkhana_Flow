/** @type {import('tailwindcss').Config} */
const brandScale = {
  50:  '#FFF4EE',
  100: '#FFE5D6',
  200: '#FFC7AA',
  300: '#FFA073',
  400: '#FF784E',
  500: '#F05D33',
  600: '#DE4C27',
  700: '#B83818',
  800: '#922C16',
  900: '#762616',
  950: '#401108',
};

export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        brand: brandScale,
        indigo: brandScale,
        violet: {
          50:  '#FFF6ED',
          100: '#FFE8D2',
          200: '#FFD0A5',
          300: '#FFB070',
          400: '#FF8B42',
          500: '#E86825',
          600: '#C94E18',
          700: '#9E3914',
          800: '#7A2D13',
          900: '#5D2411',
          950: '#351107',
        },
        espresso: {
          50:  '#FAF7F2',
          100: '#F3EDE4',
          200: '#E8DFD5',
          300: '#D4C6B7',
          400: '#A8998B',
          500: '#7E6F63',
          600: '#5D5148',
          700: '#453B35',
          800: '#332C28',
          900: '#282320',
          950: '#1C1816',
        },
        cream: '#FFF2E6',
      },
      boxShadow: {
        editorial: '0 1px 2px rgba(40, 35, 32, 0.04), 0 10px 28px -12px rgba(40, 35, 32, 0.08)',
        'editorial-lg': '0 4px 12px rgba(40, 35, 32, 0.05), 0 22px 44px -16px rgba(40, 35, 32, 0.14)',
        terracotta: '0 10px 24px -8px rgba(222, 76, 39, 0.35)',
      },
      animation: {
        'fade-in': 'fadeIn 0.35s cubic-bezier(0.16, 1, 0.3, 1)',
        'slide-in': 'slideIn 0.3s cubic-bezier(0.16, 1, 0.3, 1)',
      },
      keyframes: {
        fadeIn: {
          '0%':   { opacity: '0', transform: 'translateY(8px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        slideIn: {
          '0%':   { opacity: '0', transform: 'translateX(-8px)' },
          '100%': { opacity: '1', transform: 'translateX(0)' },
        },
      },
    },
  },
  plugins: [],
};
