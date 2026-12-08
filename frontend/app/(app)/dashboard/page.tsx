"use client";

import Link from "next/link";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useUser } from "@/components/session";
import { roleLabel } from "@/lib/api";

export default function DashboardPage() {
  const user = useUser();
  return (
    <div className="grid gap-6">
      <div>
        <h1 className="text-2xl font-semibold">สวัสดี {user.full_name}</h1>
        <p className="text-muted-foreground">เข้าใช้งานในฐานะ{roleLabel[user.role]}</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Link href="/courses">
          <Card className="h-full hover:ring-2 hover:ring-ring">
            <CardHeader>
              <CardTitle>รายวิชา</CardTitle>
              <CardDescription>
                {user.role === "student" ? "รายวิชาที่ลงทะเบียน" : "รายชื่อนักศึกษา กลุ่ม ห้อง และนำเข้าไฟล์ Excel"}
              </CardDescription>
            </CardHeader>
          </Card>
        </Link>
        {user.role === "admin" && (
          <Link href="/admin/instructors">
            <Card className="h-full hover:ring-2 hover:ring-ring">
              <CardHeader>
                <CardTitle>บัญชีอาจารย์</CardTitle>
                <CardDescription>สร้างบัญชีให้อาจารย์นิเทศก์</CardDescription>
              </CardHeader>
            </Card>
          </Link>
        )}
      </div>
    </div>
  );
}
