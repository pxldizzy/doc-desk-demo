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
  return <>{settings.ok && `, as of ${moment(settings.data.sample_now, settings.data.timezone)}`}</>;
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const role = await requireRole();
  return (
    <>
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-10 focus:bg-background focus:p-3 focus:text-foreground">Skip to content</a>
      <header className="bg-primary text-primary-foreground [&_:focus-visible]:outline-2 [&_:focus-visible]:outline-offset-2 [&_:focus-visible]:outline-white">
        <div className="mx-auto flex max-w-360 flex-wrap items-center gap-x-0.5 pt-2 pr-2 pl-4 md:gap-x-7 md:px-10 md:py-2.5">
          <Link href="/overview" className="mr-auto flex min-h-11 items-center text-base font-semibold whitespace-nowrap md:mr-0 md:text-lg">Doc Desk</Link>
          <Nav />
          {/* One line of text: inside the bar on wide screens, a strip under it on phones. */}
          <p className="order-last mt-2 -mr-2 -ml-4 basis-[calc(100%+1.5rem)] bg-accent px-4 py-2 text-sm text-soft-foreground md:order-none md:m-0 md:ml-auto md:basis-auto md:bg-transparent md:p-0 md:text-inherit">
            Sample data<Suspense><SampleNotice /></Suspense>
          </p>
          <form action={signOut}>
            <Button variant="ghost" type="submit" className="h-11 px-2 text-[15px] font-normal hover:bg-white/15 hover:text-white">Sign out</Button>
          </form>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-360 px-4 pt-5 pb-8 md:px-10 md:pt-8 md:pb-11">
        {role ? children : <p>Your account has no access yet. Ask the owner to add you.</p>}
      </main>
    </>
  );
}
