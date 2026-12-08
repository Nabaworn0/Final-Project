"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useUser } from "@/components/session";
import { api, type CourseSummary } from "@/lib/api";

export default function CoursesPage() {
  const user = useUser();
  const [courses, setCourses] = useState<CourseSummary[] | null>(null);
  const [error, setError] = useState("");

  const load = () => api<CourseSummary[]>("/courses").then(setCourses).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  async function onCreate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formEl = event.currentTarget;
    const f = new FormData(formEl);
    setError("");
    try {
      await api("/courses", {
        method: "POST",
        json: { code: f.get("code"), name: f.get("name"), academic_year: Number(f.get("academic_year")), semester: Number(f.get("semester")) },
      });
      formEl.reset();
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
      <section>
        <h1 className="mb-4 text-2xl font-semibold">รายวิชา</h1>
        {courses === null ? <p className="text-muted-foreground">กำลังโหลด…</p> : (
          <div className="grid gap-3">
            {courses.map((c) => {
              const card = (
                <Card className={user.role !== "student" ? "hover:ring-2 hover:ring-ring" : ""}>
                  <CardHeader>
                    <CardTitle>{c.code} {c.name}</CardTitle>
                    <CardDescription>ภาคเรียนที่ {c.semester}/{c.academic_year} · นักศึกษา {c.student_count} คน</CardDescription>
                  </CardHeader>
                </Card>
              );
              return user.role === "student" ? <div key={c.id}>{card}</div> : <Link key={c.id} href={`/courses/${c.id}`}>{card}</Link>;
            })}
            {courses.length === 0 && <p className="text-muted-foreground">ยังไม่มีรายวิชา{user.role === "admin" ? " — สร้างได้ที่แบบฟอร์มด้านข้าง" : ""}</p>}
          </div>
        )}
        {error && user.role !== "admin" && <p className="text-sm text-destructive">{error}</p>}
      </section>
      {user.role === "admin" && (
        <Card>
          <CardHeader><CardTitle>สร้างรายวิชา</CardTitle></CardHeader>
          <CardContent>
            <form className="grid gap-3" onSubmit={onCreate}>
              <div className="grid gap-1.5"><Label htmlFor="code">รหัสวิชา</Label><Input id="code" name="code" required /></div>
              <div className="grid gap-1.5"><Label htmlFor="name">ชื่อวิชา</Label><Input id="name" name="name" required defaultValue="ฝึกปฏิบัติการสอน 1" /></div>
              <div className="grid grid-cols-2 gap-3">
                <div className="grid gap-1.5"><Label htmlFor="academic_year">ปีการศึกษา</Label><Input id="academic_year" name="academic_year" type="number" required defaultValue={2568} /></div>
                <div className="grid gap-1.5"><Label htmlFor="semester">ภาคเรียน</Label><Input id="semester" name="semester" type="number" min={1} max={3} required defaultValue={2} /></div>
              </div>
              {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
              <Button type="submit">สร้างรายวิชา</Button>
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
