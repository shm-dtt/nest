"use client";

import dynamic from "next/dynamic";
import Header from "@/components/Layout/Header";
import Footer from "@/components/Layout/Footer";

// Konva needs the browser, so the planner is client-only.
const Planner = dynamic(() => import("@/components/Planner"), {
  ssr: false,
  loading: () => (
    <div className="mx-auto w-full max-w-[1480px] px-3 py-4 sm:px-6">
      <div className="h-14 animate-pulse rounded-xl bg-neutral-100" />
      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(320px,380px)_minmax(0,1fr)]">
        <div className="h-96 animate-pulse rounded-xl bg-neutral-100" />
        <div className="aspect-[5/3] animate-pulse rounded-xl bg-neutral-100" />
      </div>
    </div>
  ),
});

export default function Home() {
  return (
    <>
      <Header />
      <div className="flex-1">
        <Planner />
      </div>
      <Footer />
    </>
  );
}
