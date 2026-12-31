/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  // Érintőképernyőn a hover-szín koppintás után beragadna, ezért csak egeres eszközön él.
  future: { hoverOnlyWhenSupported: true },
  theme: {
    extend: {
      // Dömetéka: kék–lila márkaszín (a korábbi arany „amber” helyett)
      colors: {
        brand: {
          100: '#e4e1ff',
          200: '#d0cbff',
          300: '#b3acff',
          400: '#9a8cff',
          500: '#7c6cf5',
          600: '#6a4fe0',
          700: '#5638c2',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
