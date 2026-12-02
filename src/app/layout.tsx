import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Shortcuts } from "@/components/shortcuts";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { ThemeProvider } from "@/components/theme-provider";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  metadataBase: new URL("https://bigtuna.dev"),
  title: { default: "bigtuna", template: "%s · bigtuna" },
  description: "Sam's corner of the internet: projects, ideas, and whatever else is on my mind.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" suppressHydrationWarning className={`${geistSans.variable} ${geistMono.variable}`}>
      <body className="min-h-dvh">
        <ThemeProvider>
          <div className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col px-6">
            <SiteHeader />
            <main className="flex-1">{children}</main>
            <SiteFooter />
          </div>
          <Shortcuts />
        </ThemeProvider>
      </body>
    </html>
  );
}
