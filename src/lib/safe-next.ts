/** Where to go after sign-in. Only pages of this site are allowed. */
export function safeNext(value: unknown): string {
  if (typeof value !== "string" || !/^\/(?![/\\])/.test(value) || /[\\\u0000-\u001f]/.test(value)) return "/overview";
  return value.startsWith("/login") ? "/overview" : value;
}
