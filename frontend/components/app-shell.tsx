"use client";

import { Suspense } from "react";
import { usePathname } from "next/navigation";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<PublicFrame path="">{children}</PublicFrame>}>
      <PathFrame>{children}</PathFrame>
    </Suspense>
  );
}

function PathFrame({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  if (path === "/login" || path === "/register" || path === "/app" || path.startsWith("/app/")) {
    return children;
  }

  return <PublicFrame path={path}>{children}</PublicFrame>;
}

function PublicFrame({ children, path }: { children: React.ReactNode; path: string }) {
  return (
    <div className="relative flex min-h-full flex-1 flex-col">
      <SiteHeader path={path} />
      <main className="flex-1">{children}</main>
      <SiteFooter />
    </div>
  );
}
