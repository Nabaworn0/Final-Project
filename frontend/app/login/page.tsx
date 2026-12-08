import Image from "next/image";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function LoginPage() {
  return (
    <main className="flex flex-1 items-center justify-center bg-gradient-to-br from-[var(--brand-sky-light)] to-[var(--brand-sky)] px-4 py-12">
      <Card className="w-full max-w-md">
        <CardHeader className="items-center text-center">
          <Image src="/ced-logo-mark.png" width={72} height={72} alt="ตราภาควิชาคอมพิวเตอร์ศึกษา" priority className="mx-auto" />
          <CardTitle className="text-2xl">เข้าสู่ระบบ</CardTitle>
          <CardDescription>ระบบสนับสนุนการวัดประเมินผลในรายวิชาฝึกปฏิบัติการสอน</CardDescription>
        </CardHeader>
        <CardContent>
          <form className="grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor="email">อีเมลมหาวิทยาลัย</Label>
              <Input id="email" name="email" type="email" placeholder="s68xxxxxxxxxx@email.kmutnb.ac.th" autoComplete="username" disabled />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="password">รหัสผ่าน</Label>
              <Input id="password" name="password" type="password" autoComplete="current-password" disabled />
            </div>
            <Button type="submit" disabled>เข้าสู่ระบบ</Button>
          </form>
          <div className="mt-6 flex items-start gap-2 text-sm text-muted-foreground">
            <Badge variant="secondary">กำลังพัฒนา</Badge>
            <span>หน้าจอใหม่ (Next.js + shadcn/ui) — การเข้าสู่ระบบจะเชื่อมกับ FastAPI และ KMUTNB SSO ในรอบ 50%</span>
          </div>
        </CardContent>
      </Card>
    </main>
  );
}
