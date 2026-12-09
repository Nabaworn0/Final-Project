import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

// Optimistic check only: pages without a session cookie go to /login.
// The API still checks every request.
export function proxy(request: NextRequest) {
  if (!request.cookies.has("ced_session")) {
    return NextResponse.redirect(new URL("/login", request.url));
  }
}

export const config = {
  matcher: ["/admin/:path*", "/instructor/:path*", "/student/:path*", "/change-password"],
};
