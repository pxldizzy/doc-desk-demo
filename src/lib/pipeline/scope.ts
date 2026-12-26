/** Uploads of a person live in "live". Automated tests have their own scope and clock, so they never mix. */
const testing = () => process.env.DOCDESK_TEST === "1";
export const uploadScope = () => (testing() ? "test" as const : "live" as const);

export function today(timeZone: string): string {
  if (testing() && process.env.DOCDESK_TEST_TODAY) return process.env.DOCDESK_TEST_TODAY;
  return new Date().toLocaleDateString("sv-SE", { timeZone });
}
