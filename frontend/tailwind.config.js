/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./src/**/*.{js,jsx}", "./public/index.html"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["Inter", "system-ui", "sans-serif"],
        display: ["Outfit", "system-ui", "sans-serif"],
      },
      colors: {
        brand: {
          red: "#E23B2E",
          green: "#2F8F4F",
          greenDark: "#1E6B39",
          lime: "#8FCB3F",
          limeLight: "#C5E86B",
          cream: "#FFFCF4",
          amber: "#F59E0B",
        },
        stone: {
          50: "#fafaf9",
          100: "#f5f5f4",
          200: "#e7e5e4",
          300: "#d6d3d1",
          400: "#a8a29e",
          500: "#78716c",
          600: "#57534e",
          700: "#44403c",
          800: "#292524",
          900: "#1c1917",
        },
      },
      borderRadius: {
        "4xl": "2rem",
        "5xl": "3rem",
      },
      boxShadow: {
        soft: "0 20px 45px -20px rgba(47, 143, 79, 0.35)",
        sticker: "3px 4px 0px rgba(30, 107, 57, 0.15)",
      },
      keyframes: {
        floaty: {
          "0%, 100%": { transform: "translateY(0px)" },
          "50%": { transform: "translateY(-12px)" },
        },
        "fade-up": {
          "0%": { opacity: "0", transform: "translateY(24px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        "pop-in": {
          "0%": { opacity: "0", transform: "scale(0.9)" },
          "100%": { opacity: "1", transform: "scale(1)" },
        },
        // These three move `translate` / `rotate` / `scale` rather than `transform`,
        // so they add to any tilt or offset a class already gives the element.
        bob: {
          "0%, 100%": { translate: "0 0" },
          "50%": { translate: "0 -10px" },
        },
        blob: {
          "0%, 100%": { translate: "0 0", scale: "1" },
          "33%": { translate: "26px -18px", scale: "1.08" },
          "66%": { translate: "-18px 14px", scale: "0.95" },
        },
        wiggle: {
          "0%, 84%, 100%": { rotate: "0deg" },
          "88%": { rotate: "-7deg" },
          "92%": { rotate: "6deg" },
          "96%": { rotate: "-3deg" },
        },
      },
      animation: {
        floaty: "floaty 6s ease-in-out infinite",
        "fade-up": "fade-up 0.7s ease-out both",
        "pop-in": "pop-in 0.5s ease-out both",
        bob: "bob 5s ease-in-out infinite",
        "bob-slow": "bob 7s ease-in-out infinite",
        blob: "blob 18s ease-in-out infinite",
        wiggle: "wiggle 5s ease-in-out infinite",
      },
    },
  },
  plugins: [],
};
