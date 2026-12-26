// Loads the owner account and 60 sample documents. Adds only: never deletes or overwrites.
import { createClient } from "@supabase/supabase-js";
import pg from "pg";
import { dbConfig, isLocal } from "./db-connection.ts";
import { confirmKey } from "./seed-live.ts";
import { HIGH_AMOUNT_LIMITS, SAMPLE_NOW, SUPPLIERS, TIMEZONE, bankHash, buildSample } from "./sample-data.ts";

const env = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
};

const local = isLocal(env("SUPABASE_DB_URL"));
const db = new pg.Client(dbConfig(env("SUPABASE_DB_URL")));
await db.connect();
try {
  const email = env("OWNER_EMAIL");
  const existing = await db.query("select id from auth.users where email = lower($1)", [email]);
  let ownerId: string | undefined = existing.rows[0]?.id;
  if (!ownerId && !local) throw new Error("Create the owner account in the Supabase dashboard first. Nothing was added.");
  if (!ownerId) {
    const admin = createClient(env("NEXT_PUBLIC_SUPABASE_URL"), env("SUPABASE_SECRET_KEY"), { auth: { persistSession: false } });
    const { data, error } = await admin.auth.admin.createUser({ email, password: env("OWNER_PASSWORD"), email_confirm: true });
    if (error) throw new Error(`Could not create the owner: ${error.message}`);
    ownerId = data.user.id;
  }

  await db.query("begin");
  // The only place that hands out the owner role, and only to the account named in OWNER_EMAIL.
  await db.query("insert into public.profiles (user_id, role) values ($1, 'owner') on conflict do nothing", [ownerId]);
  await db.query(
    "insert into public.app_settings (timezone, sample_now, high_amount_limits) values ($1, $2, $3) on conflict do nothing",
    [TIMEZONE, SAMPLE_NOW, HIGH_AMOUNT_LIMITS],
  );
  await confirmKey(db, env("BANK_HASH_KEY"));
  const have = await db.query("select count(*)::int as n from public.documents where scope = 'sample'");
  if (have.rows[0].n > 0) {
    console.log(`Sample documents already loaded (${have.rows[0].n}), nothing added`);
  } else {
    for (const s of SUPPLIERS) {
      await db.query(
        "insert into public.suppliers (id, scope, name, tax_id, bank_last4, bank_hash) values ($1, 'sample', $2, $3, $4, $5)",
        [s.id, s.name, s.taxId, s.bank.slice(-4), bankHash(s.bank, env("BANK_HASH_KEY"))],
      );
    }
    const at = (when: Date, actor: string, message = "") =>
      db.query("select set_config('app.event_at', $1, true), set_config('app.event_actor', $2, true), set_config('app.event_message', $3, true)",
        [when.toISOString(), actor, message]);
    const docs = buildSample();
    for (const d of docs) {
      await at(d.receivedAt, "System");
      await db.query(
        "insert into public.documents (id, scope, status, source, file_name, file_hash, received_at) values ($1, 'sample', 'received', $2, $3, $4, $5)",
        [d.id, d.source, d.fileName, d.fileHash, d.receivedAt],
      );
      if (d.invoice) {
        const i = d.invoice;
        await db.query("insert into public.invoices values ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
          [d.id, i.number, i.issueDate, i.dueDate, i.currency, i.subtotal, i.tax, i.total, i.bank]);
        for (const [n, l] of i.lines.entries()) {
          await db.query("insert into public.line_items (document_id, position, description, quantity, unit_price, amount) values ($1,$2,$3,$4,$5,$6)",
            [d.id, n + 1, l.description, l.quantity, l.unitPrice, l.amount]);
        }
      }
      for (const c of d.checks) {
        await db.query("insert into public.checks values ($1,$2,$3,$4,$5)", [d.id, c.code, c.result, c.message, c.relatedId]);
      }
      if (d.status === "received") continue;
      await at(new Date(d.receivedAt.getTime() + 2000), "System");
      await db.query("update public.documents set status = 'extracting' where id = $1", [d.id]);
      if (d.status === "extracting") continue;
      if (d.status === "failed") {
        await at(d.outcomeAt!, "System", d.errorMessage!);
        await db.query("update public.documents set status = 'failed', failed_at = $2 where id = $1", [d.id, d.outcomeAt]);
        continue;
      }
      if (d.status === "auto_approved") {
        await at(d.outcomeAt!, "System", "All checks passed");
        await db.query("update public.documents set status = 'auto_approved', supplier_id = $2, decided_at = $3 where id = $1", [d.id, d.supplierId, d.outcomeAt]);
        continue;
      }
      await at(new Date(d.receivedAt.getTime() + 20000), "System", d.checks.find((c) => c.result === "fail")!.message!);
      await db.query("update public.documents set status = 'needs_review', supplier_id = $2, primary_reason = $3 where id = $1", [d.id, d.supplierId, d.reason]);
      if (d.status === "needs_review") continue;
      await at(d.outcomeAt!, "Sample reviewer", d.rejectReason ?? "");
      await db.query("update public.documents set status = $2, decided_at = $3, reject_reason = $4 where id = $1", [d.id, d.status, d.outcomeAt, d.rejectReason]);
    }
    console.log(`Added ${docs.length} sample documents and ${SUPPLIERS.length} suppliers`);
  }
  await db.query("commit");
} catch (error) {
  await db.query("rollback").catch(() => {});
  throw error;
} finally {
  await db.end();
}
