"use client";

import Image from "next/image";
import type { ReactNode } from "react";
import { ThemeToggle } from "@/components/theme-toggle";

/**
 * Top bar: MIU + CAR logos (click to refresh the page), the Light/Dark/System toggle,
 * and anything passed as children (e.g. Sign out) on the right.
 */
export function SiteHeader({ children }: { children?: ReactNode }) {
  return (
    <header className="border-b bg-background">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
        {/* white pill keeps the logos readable in dark mode */}
        <button
          type="button"
          onClick={() => window.location.reload()}
          title="Refresh"
          aria-label="Refresh page"
          className="flex cursor-pointer items-center gap-3 rounded-md bg-white px-3 py-1.5 transition hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <Image
            src="/miu-logo.png"
            alt="Manarat International University"
            width={797}
            height={240}
            priority
            className="h-8 w-auto sm:h-10"
          />
          <span className="h-8 w-px bg-border" />
          <Image
            src="/car-logo.png"
            alt="Center for Advanced Research, Manarat International University"
            width={908}
            height={240}
            priority
            className="h-8 w-auto sm:h-10"
          />
        </button>

        <div className="flex items-center gap-2">
          <span className="hidden text-sm font-semibold lg:inline">Research Wing Tracker</span>
          <ThemeToggle />
          {children}
        </div>
      </div>
    </header>
  );
}
