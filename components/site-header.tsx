import Image from "next/image";
import type { ReactNode } from "react";

export function SiteHeader({ children }: { children?: ReactNode }) {
  return (
    <header className="border-b bg-background">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-4">
          <Image
            src="/miu-logo.png"
            alt="Manarat International University"
            width={240}
            height={80}
            priority
            className="h-10 w-auto sm:h-12"
          />
          <span className="hidden h-8 w-px bg-border sm:block" />
          <Image
            src="/car-logo.png"
            alt="Center for Advanced Research, Manarat International University"
            width={240}
            height={80}
            priority
            className="h-10 w-auto sm:h-12"
          />
        </div>

        <div className="flex items-center gap-3">
          <span className="hidden text-sm font-semibold md:inline">Research Wing Tracker</span>
          {children}
        </div>
      </div>
    </header>
  );
}