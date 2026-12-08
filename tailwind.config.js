/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: {
          950: '#0d0f12',
          900: '#12151a',
          850: '#171b21',
          800: '#1d222a',
          700: '#262c36',
          600: '#333b47',
        },
        line: {
          DEFAULT: '#262c36',
          strong: '#333b47',
        },
        accent: {
          DEFAULT: '#5eead4',
          dim: '#2dd4bf',
          muted: '#134e4a',
        },
        amber2: {
          DEFAULT: '#fbbf24',
        },
        rose2: {
          DEFAULT: '#fb7185',
        },
        sky2: {
          DEFAULT: '#38bdf8',
        },
      },
      fontFamily: {
        sans: ['Pretendard', 'Inter', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'monospace'],
      },
    },
  },
  plugins: [],
};
