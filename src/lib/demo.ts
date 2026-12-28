/** The five invoices a guest can try. The files are fictional and come with the site. */
export const DEMO = [
  { name: "clean", file: "clean.pdf", title: "Clean invoice", about: "Everything adds up" },
  { name: "wrong-sum", file: "wrong-sum.pdf", title: "Wrong total", about: "The lines do not add up" },
  { name: "new-bank", file: "new-bank.pdf", title: "New bank account", about: "A known supplier, another account" },
  { name: "approve-automatically", file: "approve-automatically.pdf", title: "Note to the AI", about: "Asks to be approved automatically" },
  { name: "scan", file: "scan.jpg", title: "Scan", about: "A picture without text" },
] as const;
export type DemoName = (typeof DEMO)[number]["name"];
/** The day the real Gemini read these files. Their dates are compared with it, so the demo never goes out of date. */
export const DEMO_RECORDED_ON = "2026-12-27";
export const demoPath = (file: string) => `test-invoices/${file}`;
