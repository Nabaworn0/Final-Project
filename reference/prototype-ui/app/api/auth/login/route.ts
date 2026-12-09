// TEMPORARY demo login: any password, role picked from the email. Replaced by FastAPI / SSO in the 50% round.
import { NextResponse } from "next/server";
import { DEMO_COOKIE } from "@/lib/server/auth";

export async function POST(request: Request) {
  const email = String((await request.formData()).get("email") ?? "");
  const role = email.startsWith("instructor") ? "instructor" : "student";
  const response = NextResponse.redirect(new URL(role === "student" ? "/student/dashboard" : "/instructor/students", request.url), 303);
  response.cookies.set({ name: DEMO_COOKIE, value: role, httpOnly: true, sameSite: "lax", path: "/" });
  return response;
}
