import type { NextConfig } from "next";

// The browser only talks to this origin; /api/v1 is forwarded to FastAPI so the
// session cookie stays first-party.
const apiUrl = process.env.API_URL ?? "http://localhost:8000";

const nextConfig: NextConfig = {
  // Dev only: open each role on its own address (localhost / 127.0.0.1) so their
  // session cookies don't replace each other in one browser.
  allowedDevOrigins: ["127.0.0.1"],
  async rewrites() {
    return [{ source: "/api/v1/:path*", destination: `${apiUrl}/api/v1/:path*` }];
  },
};

export default nextConfig;
