import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "AETHERFORGE",
    short_name: "AETHERFORGE",
    description: "บริษัท AI: สร้างเกม คุยกับ NOVA ค้นหาข้อมูล เชื่อมคอมพิวเตอร์ และชีตสรุปเรียลไทม์",
    start_url: "/",
    display: "standalone",
    background_color: "#05070C",
    theme_color: "#05070C",
    lang: "th",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: "/favicon.svg", sizes: "any", type: "image/svg+xml" },
    ],
  };
}
