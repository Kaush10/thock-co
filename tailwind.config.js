// Tailwind is wired to the thock&co. design system tokens in src/styles/system.css.
module.exports = {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        void: "var(--void)",
        panel: "var(--panel)",
        surface: "var(--surface)",
        line: "var(--line)",
        bone: "var(--bone)",
        ash: "var(--ash)",
        signal: "var(--signal)",
        ember: "var(--ember)",
      },
      fontFamily: {
        display: ["Inter", "monospace"],
        body: ["Inter", "system-ui", "sans-serif"],
      },
      borderRadius: {
        stage: "1.1rem",
        panel: "1.25rem",
        cap: "0.75rem",
      },
      spacing: {
        dot: "var(--dot-pitch)",
      },
    },
  },
  plugins: [],
};
