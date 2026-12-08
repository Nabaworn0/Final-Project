"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";

export default function ChangePasswordPage() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (form.get("new_password") !== form.get("confirm")) {
      setError("รหัสผ่านใหม่ทั้งสองช่องไม่ตรงกัน");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api("/auth/change-password", {
        method: "POST",
        json: { current_password: form.get("current_password"), new_password: form.get("new_password") },
      });
      router.replace("/dashboard");
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="flex flex-1 items-center justify-center px-4 py-12">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle className="text-xl">ตั้งรหัสผ่านใหม่</CardTitle>
          <CardDescription>รหัสผ่านใหม่อย่างน้อย 8 ตัวอักษร และต้องไม่ใช่รหัสนักศึกษา</CardDescription>
        </CardHeader>
        <CardContent>
          <form className="grid gap-4" onSubmit={onSubmit}>
            <div className="grid gap-2">
              <Label htmlFor="current_password">รหัสผ่านปัจจุบัน</Label>
              <Input id="current_password" name="current_password" type="password" required autoComplete="current-password" />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="new_password">รหัสผ่านใหม่</Label>
              <Input id="new_password" name="new_password" type="password" minLength={8} required autoComplete="new-password" />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="confirm">ยืนยันรหัสผ่านใหม่</Label>
              <Input id="confirm" name="confirm" type="password" minLength={8} required autoComplete="new-password" />
            </div>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <Button type="submit" disabled={busy}>บันทึก</Button>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
