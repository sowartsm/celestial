import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Celestial",
  description: "Traveler UID lookup and encounter registry",
  applicationName: "Celestial",
  icons: { icon: [{ url: "/pwa/icon-192.png", sizes: "192x192", type: "image/png" }], apple: [{ url: "/pwa/icon-180.png", sizes: "180x180", type: "image/png" }] },
  appleWebApp: { capable: true, title: "Celestial", statusBarStyle: "default" },
};

export const viewport: Viewport = { themeColor: "#12131b" };

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="relative z-10">{children}</body>
    </html>
  );
}
