// Looks through every object git keeps, old commits and commit messages included, before the repository is opened.
//   npm run history:check
// Compares with the values in .env.local and .env.cloud.local and never prints a value, only its name and the file.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const git = (args: string[], input?: string) => execFileSync("git", args, { input, maxBuffer: 1 << 30 });
const names = new Map<string, Set<string>>();
for (const line of git(["rev-list", "--objects", "--all", "--reflog"]).toString().split("\n").filter(Boolean)) {
  const [id, ...rest] = line.split(" ");
  names.set(id!, (names.get(id!) ?? new Set()).add(rest.join(" ")));
}
const PUBLIC = new Set(["NEXT_PUBLIC_SUPABASE_URL"]);
const secrets = [".env.local", ".env.cloud.local"].filter((f) => existsSync(f)).flatMap((f) => readFileSync(f, "utf8").split(/\r?\n/).flatMap((l) => {
  const m = /^(\w+)="?(.*?)"?$/.exec(l);
  return m && m[2]!.length >= 8 && !PUBLIC.has(m[1]!) ? [{ name: `the value of ${m[1]} from ${f}`, value: m[2]! }] : [];
}));
const PATTERNS: [string, RegExp][] = [
  ["Google key", /AIza[\w-]{30,}|\bAQ\.[\w-]{30,}/g], ["Supabase key", /\bsb_(?:secret|publishable)_[\w-]{10,}/g], ["signed token", /\beyJ[\w-]{10,}\.eyJ[\w-]{10,}/g],
  ["GitHub token", /\bgh[pousr]_[A-Za-z0-9]{30,}|\bgithub_pat_\w{20,}/g], ["private key", /-----BEGIN [A-Z ]*PRIVATE KEY/g],
  ["database address with a password", /postgres(?:ql)?:\/\/[^\s:@"'`]+:[^\s@"'`]+@[^\s"'`]+/g],
  ["email", /[\w.%+-]+@[\w-]+(?:\.[\w-]+)*\.[A-Za-z]{2,}/g], ["folder of a person", /[\\/]Users[\\/]+\w+/gi], ["phone", /\+\d[\d\s()-]{9,}\d/g],
];
// Made-up addresses of tests, and the address GitHub gives instead of a real one.
const FINE = /@(?:[\w-]+\.)*(?:test|example\.com|example|localhost)$|@users\.noreply\.github\.com$/i;
const found = new Map<string, Set<string>>();
const add = (what: string, where: string) => found.set(what, (found.get(what) ?? new Set()).add(where));
// One git process hands over everything at once.
const pack = git(["cat-file", "--batch"], `${[...names.keys()].join("\n")}\n`);
let count = 0, at = 0;
while (at < pack.length) {
  const end = pack.indexOf(10, at);
  const [id, type, size] = pack.toString("latin1", at, end).split(" ") as [string, string, string];
  const raw = pack.subarray(end + 1, end + 1 + Number(size));
  at = end + 2 + Number(size);
  if (type === "tree") continue;
  count++;
  const body = raw.toString("latin1");
  const where = [...names.get(id)!].filter(Boolean).join(", ") || `${type} ${id.slice(0, 7)}`;
  for (const s of secrets) if (body.includes(s.value)) add(s.name, where);
  for (const [name, p] of PATTERNS) for (const [m] of body.matchAll(p)) {
    if (name === "email" && FINE.test(m)) continue;
    add(name === "email" || name === "folder of a person" || name === "phone" ? `${name}: ${m}` : `${name}, ${m.length} characters`, where);
  }
}
console.log(`${count} files and messages in the whole history, ${secrets.length} secret values compared.`);
for (const [what, where] of found) console.log(`${what}\n   ${[...where].slice(0, 5).join("\n   ")}${where.size > 5 ? `\n   and ${where.size - 5} more` : ""}`);
if (!found.size) console.log("Nothing found.");
