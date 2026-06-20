import animate from 'tailwindcss-animate';

/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'sans-serif'],
        display: ['Outfit', 'sans-serif'],
      },
      colors: {
        stone: {
          50: '#fafaf9',
          100: '#f5f5f4',
          200: '#e7e5e4',
          300: '#d6d3d1',
          400: '#a8a29e',
          500: '#78716c',
          600: '#57534e',
          700: '#44403c',
          800: '#292524',
          900: '#1c1917',
        },
        // 'orange' is remapped to the CaterTots brand green so every existing
        // accent across the app instantly matches the brand. Full 50-900 scale.
        orange: {
          50: '#f1faf2',
          100: '#dcf3df',
          200: '#bce8c4',
          300: '#8fd49f',
          400: '#57b574',
          500: '#2F8F4F', // brand green
          600: '#24773f',
          700: '#1E6B39', // brand green dark
          800: '#185530',
          900: '#133f25',
        },
        lime: {
          50: '#f7fee7',
          100: '#ecfccb',
          200: '#d9f99d',
          300: '#bef264',
          400: '#a3e635', // Fresh Green
          500: '#84cc16',
        },
        // CaterTots brand palette (from the logo)
        brand: {
          red: '#E23B2E',       // apple red
          green: '#2F8F4F',     // primary forest green
          greenDark: '#1E6B39', // deep green (letters / shadows)
          lime: '#8FCB3F',      // bright lime outline
          limeLight: '#C5E86B',
          cream: '#FFFCF4',     // warm page background
        },
      },
      borderRadius: {
        '4xl': '2rem',
        '5xl': '3rem',
      },
      animation: {
        shimmer: 'shimmer 1.5s infinite',
      },
      keyframes: {
        shimmer: {
          '0%': { transform: 'translateX(-100%)' },
          '100%': { transform: 'translateX(100%)' },
        },
      },
    },
  },
  plugins: [animate],
};
