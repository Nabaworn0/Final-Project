import path from "node:path";
import type { NextConfig } from "next";

// The browser only talks to this origin; /api/v1 is forwarded to FastAPI so the
// session cookie stays first-party.
const apiUrl = process.env.API_URL ?? "http://localhost:8000";

const nextConfig: NextConfig = {
  // The app lives in frontend/; the repo root only has a small package.json with helper
  // scripts, so its lockfile must not be taken for the workspace root.
  turbopack: { root: path.resolve(__dirname) },
  // Dev only: open each role on its own address (localhost / 127.0.0.1 / 127.0.0.2) so
  // their session cookies don't replace each other in one browser.
  allowedDevOrigins: ["127.0.0.1", "127.0.0.2"],
  async rewrites() {
    return [{ source: "/api/v1/:path*", destination: `${apiUrl}/api/v1/:path*` }];
  },
};

export default nextConfig;
