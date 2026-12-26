import Link from "next/link";

export default function NotFound() {
  return <div className="py-10 text-center"><h1 className="text-2xl font-semibold">Document not found</h1><p className="mt-1 text-muted-foreground">It does not exist or you do not have access to it.</p><Link href="/queue" className="mt-3 inline-flex min-h-11 items-center text-primary underline underline-offset-2">Open the queue</Link></div>;
}
