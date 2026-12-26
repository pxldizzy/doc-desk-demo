import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { safeNext } from "@/lib/safe-next";
import { getSupabase } from "@/lib/supabase/server";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const next = safeNext((await searchParams).next);
  const { data } = await (await getSupabase()).auth.getClaims();
  if (data?.claims) redirect(next);
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center px-4 py-10">
      <h1 className="text-[34px] leading-10 font-semibold text-primary">Doc Desk</h1>
      <p className="mt-2 mb-8 text-muted-foreground">
        Supplier invoices, checked. This demo uses a fictional company and fictional documents.
      </p>
      <LoginForm next={next} />
    </main>
  );
}
