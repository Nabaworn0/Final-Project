"use client";

import { createContext, useContext } from "react";
import type { User } from "@/lib/api";

export const SessionContext = createContext<User | null>(null);

export function useUser(): User {
  const user = useContext(SessionContext);
  if (!user) throw new Error("useUser must be used inside a workspace shell");
  return user;
}

export function homeFor(user: Pick<User, "role" | "must_change_password">): string {
  if (user.must_change_password) return "/change-password";
  if (user.role === "admin") return "/admin";
  return user.role === "student" ? "/student/dashboard" : "/instructor/courses";
}
