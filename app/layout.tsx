import "./globals.css";
import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";

const inter = Inter({ subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Nest — find the best spot for your Wi-Fi router",
  description:
    "Upload your floor plan, let Nest trace the walls, and see where your Wi-Fi reaches. Find the best router and extender placement for free.",
};

export const viewport: Viewport = {
  themeColor: "#fafafa",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className={inter.className}>
        <main className="flex min-h-screen flex-col">{children}</main>
      </body>
    </html>
  );
}
