"use client";

import { LoadError } from "@/components/retry";

export default function ErrorPage() {
  return <main className="mx-auto max-w-360 px-4 md:px-10 py-10"><LoadError what="this page" /></main>;
}
