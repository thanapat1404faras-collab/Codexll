import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["rbx-dom", "@electric-sql/pglite", "pg"],
};

export default nextConfig;
