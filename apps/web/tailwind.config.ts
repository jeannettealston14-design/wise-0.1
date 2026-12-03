import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: 'class',
  content: [
    './app/**/*.{js,ts,jsx,tsx,mdx}',
    './components/**/*.{js,ts,jsx,tsx,mdx}',
    './features/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        ink: 'var(--wise-t1)',
        muted: 'var(--wise-t3)',
        surface: 'var(--wise-s0)',
        elevated: 'var(--wise-s1)',
        subtle: 'var(--wise-b2)',
        s0: 'var(--wise-s0)',
        s1: 'var(--wise-s1)',
        s2: 'var(--wise-s2)',
        s3: 'var(--wise-s3)',
        s4: 'var(--wise-s4)',
        b1: 'var(--wise-b1)',
        b2: 'var(--wise-b2)',
        b3: 'var(--wise-b3)',
        t1: 'var(--wise-t1)',
        t2: 'var(--wise-t2)',
        t3: 'var(--wise-t3)',
        t4: 'var(--wise-t4)',
        accent: {
          DEFAULT: 'var(--wise-accent)',
          hover: 'var(--wise-accent-hover)',
          text: 'var(--wise-accent-text)',
          subtle: 'var(--wise-accent-subtle)',
        },
        brand: {
          50: 'var(--wise-accent-subtle)',
          100: 'var(--wise-s2)',
          500: 'var(--wise-cobalt)',
          600: 'var(--wise-accent)',
          700: 'var(--wise-accent-hover)',
          900: 'var(--wise-s0)',
          DEFAULT: 'var(--wise-accent)',
          strong: 'var(--wise-accent-hover)',
        },
        success: 'var(--wise-success)',
        warning: 'var(--wise-warning)',
        danger: 'var(--wise-danger)',
      },
    },
  },
  plugins: [],
};

export default config;
