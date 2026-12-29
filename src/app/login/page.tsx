import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { safeNext } from "@/lib/safe-next";
import { getSupabase } from "@/lib/supabase/server";
import { OpenDemo } from "@/components/demo/open-demo";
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
      <OpenDemo />
      <p className="mt-2 text-sm text-pretty text-muted-foreground">No account needed. Everything you do is deleted after 24 hours.</p>
      <h2 className="mt-9 mb-4 border-t border-line pt-6 text-lg font-semibold">Owner sign-in</h2>
      <LoginForm next={next} />
      <footer className="mt-10 border-t border-line pt-4 text-sm text-pretty text-muted-foreground">
        Made by <a href="https://github.com/pxldizzy" className="text-primary underline underline-offset-2">Daniil Vasenkov</a>.
      </footer>
    </main>
  );
}
