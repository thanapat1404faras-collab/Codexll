import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async rewrites() {
    return [{ source: "/world-studio", destination: "/Aetherforge.html" }];
  },
  serverExternalPackages: ["rbx-dom", "@electric-sql/pglite", "pg"],
};

export default nextConfig;
