import { NextResponse } from "next/server";
import { DEMO_COOKIE } from "@/lib/server/auth";

export async function POST(request: Request) {
  const response = NextResponse.redirect(new URL("/login", request.url), 303);
  response.cookies.set({ name: DEMO_COOKIE, value: "", path: "/", maxAge: 0 });
  return response;
}
