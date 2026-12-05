/** @type {import('tailwindcss').Config} */
// Colours come from CSS variables in src/index.css (shared with the "Who watched what" palette).
const v = (name) => `rgb(var(--${name}) / <alpha-value>)`;
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        den: v("bg"), surface: v("surface"), raised: v("surface-2"), high: v("surface-3"),
        ink: v("ink"), "ink-2": v("ink-2"), "ink-3": v("ink-3"),
        p1: v("p1"), p2: v("p2"), p3: v("p3"), p4: v("p4"), p5: v("p5"), p6: v("p6"),
        me: v("me"), partner: v("partner"),
        good: v("good"), warn: v("warn"), bad: v("bad"),
        paper: "#ede6d6", night: "#142030",
      },
      fontFamily: {
        sans: ['"Atkinson Next"', "system-ui", "-apple-system", '"Segoe UI"', "sans-serif"],
        display: ['"Big Shoulders"', '"Arial Narrow"', "system-ui", "sans-serif"],
      },
      borderRadius: { card: "8px", ctl: "6px", poster: "3px" },
      boxShadow: { lift: "0 18px 50px rgb(4 10 20 / .55)" },
    },
  },
  plugins: [],
};
