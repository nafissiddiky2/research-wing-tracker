import type { Metadata } from "next";
import { Toaster } from "sonner";
import { SiteFooter } from "@/components/site-footer";
import "./globals.css";

export const metadata: Metadata = {
  title: "Research Wing Work Tracker",
  description: "Track research hours, GitHub Proof-of-Work reports, and executive approvals.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="flex min-h-screen flex-col">
        <div className="flex-1">{children}</div>
        <SiteFooter />
        <Toaster richColors position="top-right" />
      </body>
    </html>
  );
}
