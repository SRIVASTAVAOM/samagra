import type { NextConfig } from "next";

const backendApiOrigin = (
  process.env.BACKEND_API_ORIGIN || "https://api.samagraerp.in"
).replace(/\/+$/, "");

const nextConfig: NextConfig = {
  async rewrites() {
    return [
      {
        source: "/api/v1/:path*",
        destination: `${backendApiOrigin}/api/v1/:path*`,
      },
    ];
  },
};

export default nextConfig;
