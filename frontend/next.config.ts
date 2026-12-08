import type { NextConfig } from "next";

// The browser only talks to this origin; /api/v1 is forwarded to FastAPI so the
// session cookie stays first-party.
const apiUrl = process.env.API_URL ?? "http://localhost:8000";

const nextConfig: NextConfig = {
  async rewrites() {
    return [{ source: "/api/v1/:path*", destination: `${apiUrl}/api/v1/:path*` }];
  },
};

export default nextConfig;
