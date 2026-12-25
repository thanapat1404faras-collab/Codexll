import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AETHERFORGE",
  description:
    "แดชบอร์ดหลายเอเจนต์สำหรับออกแบบแมพ โมเดล VFX และสคริปต์ Luau ใน Roblox Studio",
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
    <html lang="th">
      <head>
        <meta property="og:title" content="AETHERFORGE" />
        <meta property="og:image" content="/og.jpg" />
        <meta property="og:image:type" content="image/jpeg" />
        <meta property="og:image:width" content="1200" />
        <meta property="og:image:height" content="630" />
        <meta name="twitter:card" content="summary_large_image" />
      </head>
      <body>{children}</body>
    </html>
  );
}
