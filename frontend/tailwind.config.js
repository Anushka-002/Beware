/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        navy: {
          950: '#070b14',
          900: '#0b1220',
          850: '#101a2e',
          800: '#16233d',
          700: '#213356',
        },
      },
    },
  },
  plugins: [],
}
