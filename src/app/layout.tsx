import type { Metadata, Viewport } from "next";
import { UI_THEME_BOOT_SCRIPT } from "@/lib/uiTheme";
import "./globals.css";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#05070C",
  interactiveWidget: "resizes-content",
};

export const metadata: Metadata = {
  title: "AETHERFORGE",
  description:
    "บริษัท AI สำหรับสร้างเกม Roblox คุยกับ NOVA ค้นหาข้อมูล เชื่อมคอมพิวเตอร์ และชีตสรุปเรียลไทม์",
  applicationName: "AETHERFORGE",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "AETHERFORGE",
    statusBarStyle: "black-translucent",
  },
  icons: {
    icon: [
      { url: "/favicon.svg", type: "image/svg+xml" },
      { url: "/icon.svg", type: "image/svg+xml" },
    ],
    shortcut: "/favicon.svg",
    apple: "/icon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="th" data-theme="obsidian" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: UI_THEME_BOOT_SCRIPT }} />
        <meta property="og:title" content="AETHERFORGE" />
        <meta property="og:image" content="/og.jpg" />
        <meta property="og:image:type" content="image/jpeg" />
        <meta property="og:image:width" content="1200" />
        <meta property="og:image:height" content="630" />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="theme-color" content="#05070C" />
      </head>
      <body>{children}</body>
    </html>
  );
}
