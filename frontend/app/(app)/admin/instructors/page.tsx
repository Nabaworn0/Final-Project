"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, type User } from "@/lib/api";

export default function InstructorsPage() {
  const [list, setList] = useState<User[]>([]);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  const load = () => api<User[]>("/users?role=instructor").then(setList).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formEl = event.currentTarget;
    const form = new FormData(formEl);
    setError("");
    setDone("");
    try {
      const user = await api<User>("/users/instructors", {
        method: "POST",
        json: Object.fromEntries(form),
      });
      setDone(`สร้างบัญชี ${user.email} แล้ว — แจ้งรหัสผ่านเริ่มต้นให้อาจารย์ ระบบจะให้เปลี่ยนเมื่อเข้าครั้งแรก`);
      formEl.reset();
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
      <section>
        <h1 className="mb-4 text-2xl font-semibold">บัญชีอาจารย์</h1>
        <div className="overflow-x-auto rounded-lg border bg-card">
          <table className="w-full text-sm">
            <thead className="bg-muted text-left"><tr><th className="p-2">ชื่อ</th><th className="p-2">อีเมล</th><th className="p-2">สถานะ</th></tr></thead>
            <tbody>
              {list.map((u) => (
                <tr key={u.id} className="border-t">
                  <td className="p-2">{u.full_name}</td>
                  <td className="p-2">{u.email}</td>
                  <td className="p-2 text-muted-foreground">{u.must_change_password ? "ยังไม่เปลี่ยนรหัสผ่าน" : "ใช้งานแล้ว"}</td>
                </tr>
              ))}
              {list.length === 0 && <tr><td colSpan={3} className="p-4 text-center text-muted-foreground">ยังไม่มีบัญชีอาจารย์</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
      <Card>
        <CardHeader><CardTitle>เพิ่มอาจารย์</CardTitle></CardHeader>
        <CardContent>
          <form className="grid gap-3" onSubmit={onSubmit}>
            <div className="grid gap-1.5"><Label htmlFor="full_name">ชื่อ-สกุล</Label><Input id="full_name" name="full_name" required /></div>
            <div className="grid gap-1.5"><Label htmlFor="email">อีเมล</Label><Input id="email" name="email" type="email" required /></div>
            <div className="grid gap-1.5"><Label htmlFor="initial_password">รหัสผ่านเริ่มต้น (8 ตัวขึ้นไป)</Label><Input id="initial_password" name="initial_password" minLength={8} required /></div>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            {done && <p className="text-sm text-green-700">{done}</p>}
            <Button type="submit">สร้างบัญชี</Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
