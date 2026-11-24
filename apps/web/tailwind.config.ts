import type { Config } from 'tailwindcss';

const config: Config = {
  content: [
    './app/**/*.{js,ts,jsx,tsx,mdx}',
    './components/**/*.{js,ts,jsx,tsx,mdx}',
    './features/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        ink: '#0f172a',
        surface: '#f8fafc',
        brand: {
          50: '#eef2ff',
          100: '#e0e7ff',
          600: '#4338ca',
          700: '#3730a3',
          900: '#1e1b4b',
        },
        emerald: {
          600: '#059669',
        },
      },
    },
  },
  plugins: [],
};

export default config;
