"use client";

import { LoadError } from "@/components/retry";

export default function ErrorPage() {
  return <main className="mx-auto max-w-7xl px-4 py-10"><LoadError what="this page" /></main>;
}
