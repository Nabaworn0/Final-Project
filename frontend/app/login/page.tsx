"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, type User } from "@/lib/api";

export default function LoginPage() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      const user = await api<User>("/auth/login", {
        method: "POST",
        json: { username: form.get("username"), password: form.get("password") },
      });
      router.replace(user.must_change_password ? "/change-password" : "/dashboard");
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="flex flex-1 items-center justify-center bg-gradient-to-br from-[var(--brand-sky-light)] to-[var(--brand-sky)] px-4 py-12">
      <Card className="w-full max-w-md">
        <CardHeader className="items-center text-center">
          <Image src="/ced-logo-mark.png" width={72} height={72} alt="ตราภาควิชาคอมพิวเตอร์ศึกษา" priority className="mx-auto" />
          <CardTitle className="text-2xl">เข้าสู่ระบบ</CardTitle>
          <CardDescription>ระบบสนับสนุนการวัดประเมินผลในรายวิชาฝึกปฏิบัติการสอน</CardDescription>
        </CardHeader>
        <CardContent>
          <form className="grid gap-4" onSubmit={onSubmit}>
            <div className="grid gap-2">
              <Label htmlFor="username">อีเมลมหาวิทยาลัย หรือรหัสนักศึกษา</Label>
              <Input id="username" name="username" required placeholder="s68xxxxxxxxxx@email.kmutnb.ac.th" autoComplete="username" />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="password">รหัสผ่าน</Label>
              <Input id="password" name="password" type="password" required autoComplete="current-password" />
            </div>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <Button type="submit" disabled={busy}>{busy ? "กำลังเข้าสู่ระบบ…" : "เข้าสู่ระบบ"}</Button>
          </form>
          <p className="mt-6 text-sm text-muted-foreground">
            นักศึกษาเข้าครั้งแรกใช้รหัสนักศึกษา 13 หลักเป็นรหัสผ่าน แล้วตั้งรหัสใหม่
          </p>
        </CardContent>
      </Card>
    </main>
  );
}
