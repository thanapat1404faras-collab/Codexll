import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Roblox AI Studio Flow",
  description:
    "แดชบอร์ดหลายเอเจนต์สำหรับออกแบบแมพ โมเดล VFX และสคริปต์ Luau ใน Roblox Studio",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="th">
      <head>
        <meta property="og:title" content="Roblox AI Studio Flow" />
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
