// TEMPORARY mock auth: role is kept in a cookie. Replaced by FastAPI login / KMUTNB SSO in the 50% round.
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

export type UserRole = "student" | "instructor";
export type AuthUser = { id: string; email: string; fullName: string; role: UserRole };

export const DEMO_COOKIE = "ced_demo_role";

export const DEMO_USERS: Record<UserRole, AuthUser> = {
  student: { id: "student-demo", email: "student@email.kmutnb.ac.th", fullName: "นักศึกษา ทดลองระบบ", role: "student" },
  instructor: { id: "instructor-demo", email: "instructor@email.kmutnb.ac.th", fullName: "อาจารย์ ทดลองระบบ", role: "instructor" },
};

export async function getCurrentUser(): Promise<AuthUser | null> {
  const role = (await cookies()).get(DEMO_COOKIE)?.value;
  return role === "student" || role === "instructor" ? DEMO_USERS[role] : null;
}

export async function requireRole(role: UserRole): Promise<AuthUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== role) redirect(user.role === "student" ? "/student/dashboard" : "/instructor/students");
  return user;
}
