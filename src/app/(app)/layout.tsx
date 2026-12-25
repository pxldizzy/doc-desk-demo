import Link from "next/link";
import { Suspense } from "react";
import { Nav } from "@/components/nav";
import { Button } from "@/components/ui/button";
import { signOut } from "@/app/login/actions";
import { requireRole } from "@/lib/auth";
import { getSettings } from "@/lib/data";
import { moment } from "@/lib/format";

async function SampleNotice() {
  const settings = await getSettings();
  return <>{settings.ok && ` · Clock stopped at ${moment(settings.data.sample_now, settings.data.timezone)}`}</>;
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const role = await requireRole();
  return (
    <>
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-10 focus:bg-background focus:p-3">Skip to content</a>
      <header className="border-b">
        <div className="mx-auto flex h-13 max-w-7xl items-center gap-2 px-4 sm:gap-6">
          <Link href="/overview" className="font-semibold tracking-tight whitespace-nowrap">Doc Desk</Link>
          <Nav />
          <form action={signOut} className="ml-auto">
            <Button variant="ghost" size="sm" type="submit" className="min-h-9">Sign out</Button>
          </form>
        </div>
      </header>
      <p className="bg-muted text-xs">
        <span className="mx-auto block max-w-7xl px-4 py-1.5">
          <strong className="font-semibold">Sample data.</strong> Fictional company and documents
          <Suspense><SampleNotice /></Suspense>
        </span>
      </p>
      <main id="main" className="mx-auto max-w-7xl px-4 py-5">
        {role ? children : <p>Your account has no access yet. Ask the owner to add you.</p>}
      </main>
    </>
  );
}
