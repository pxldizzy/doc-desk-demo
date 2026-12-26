/** Which group of documents is on the screen. Sample data is shown until the owner chooses My uploads. */
export const SCOPE_COOKIE = "docdesk-data";
export const scopeCookie = { path: "/", httpOnly: true, sameSite: "lax", maxAge: 60 * 60 * 24 * 365 } as const;
