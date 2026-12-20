/** @type {import('tailwindcss').Config} */
// Design tokens: see DESIGN.md. Dark everywhere (games are at night), Brophy
// red, black and white. Use these names instead of raw slate/white classes.
export default {
  content: ["./index.html", "./live.html", "./src/**/*.{js,jsx,ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // Surfaces, darkest to lightest
        ink: {
          950: "#070708", // page background
          900: "#0e0e10", // app chrome (header, tab bar)
          850: "#141417", // cards
          800: "#1b1b1f", // raised: inputs, list rows, chips
          700: "#26262b", // pressed / selected rows
          600: "#34343a", // strong borders, disabled fills
        },
        line: { DEFAULT: "rgba(255,255,255,0.08)", strong: "rgba(255,255,255,0.14)" },
        brand: {
          DEFAULT: "#980000", // Brophy red: fills (buttons, Brophy side of stats)
          deep: "#5c0000", // gradients, pressed buttons
          bright: "#e0202f", // lines, active tab bar, focus rings, small accents
          text: "#ff5a66", // red TEXT on dark backgrounds (readable, 5.6:1)
        },
      },
      fontFamily: {
        display: ['"Barlow Condensed"', "Impact", "Arial Narrow", "system-ui", "sans-serif"],
      },
      keyframes: {
        "sheet-up": { from: { transform: "translateY(100%)" }, to: { transform: "translateY(0)" } },
        "fade-in": { from: { opacity: 0 }, to: { opacity: 1 } },
        "rise-in": { from: { opacity: 0, transform: "translateY(6px)" }, to: { opacity: 1, transform: "none" } },
        shimmer: { from: { backgroundPosition: "-200% 0" }, to: { backgroundPosition: "200% 0" } },
      },
      animation: {
        // Spring-like ease-out (fast start, soft settle), per DESIGN.md motion.
        "sheet-up": "sheet-up 380ms cubic-bezier(0.32, 0.72, 0, 1) backwards",
        "fade-in": "fade-in 200ms ease-out both",
        "rise-in": "rise-in 260ms cubic-bezier(0.32, 0.72, 0, 1) backwards",
        shimmer: "shimmer 1.6s linear infinite",
      },
    },
  },
  plugins: [],
};
