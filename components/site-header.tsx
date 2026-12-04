import Image from "next/image";
import type { ReactNode } from "react";

/** Top bar with the MIU and CAR logos. Anything passed as children sits on the right (e.g. Sign out). */
export function SiteHeader({ children }: { children?: ReactNode }) {
  return (
    <header className="border-b bg-background">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
        {/* white pill keeps the logos readable in dark mode too */}
        <div className="flex items-center gap-3 rounded-md bg-white px-3 py-1.5">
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
        </div>

        <div className="flex items-center gap-2">
          <span className="hidden text-sm font-semibold lg:inline">Research Wing Tracker</span>
          {children}
        </div>
      </div>
    </header>
  );
}
