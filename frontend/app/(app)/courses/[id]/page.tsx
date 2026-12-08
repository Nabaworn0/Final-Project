"use client";

import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { api, type CourseDetail, type Group, type ImportReport, type User } from "@/lib/api";
import { cn } from "@/lib/utils";

export default function CourseDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [course, setCourse] = useState<CourseDetail | null>(null);
  const [instructors, setInstructors] = useState<User[]>([]);
  const [tab, setTab] = useState(0);
  const [error, setError] = useState("");

  const load = useCallback(() => api<CourseDetail>(`/courses/${id}`).then(setCourse).catch((e) => setError(e.message)), [id]);
  useEffect(() => {
    load();
    api<User[]>("/users?role=instructor").then(setInstructors).catch(() => {});
  }, [load]);

  if (!course) return <p className="text-muted-foreground">{error || "กำลังโหลด…"}</p>;
  const cohort = course.cohorts[tab];

  return (
    <div className="grid gap-6">
      <div>
        <h1 className="text-2xl font-semibold">{course.code} {course.name}</h1>
        <p className="text-muted-foreground">ภาคเรียนที่ {course.semester}/{course.academic_year} · นักศึกษา {course.student_count} คน</p>
      </div>

      <RosterImport courseId={course.id} onImported={load} />

      {course.cohorts.length > 0 && (
        <>
          <div className="flex flex-wrap gap-2">
            {course.cohorts.map((c, i) => (
              <Button key={c.id} variant={i === tab ? "default" : "outline"} onClick={() => setTab(i)}>
                {c.name} ({c.students.length})
              </Button>
            ))}
          </div>

          <section className="grid gap-3">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-lg font-semibold">กลุ่มและห้องฝึกสอน ({cohort.groups.length} กลุ่ม)</h2>
              <Button variant="outline" size="sm" onClick={() => api(`/cohorts/${cohort.id}/groups`, { method: "POST", json: {} }).then(load).catch((e) => setError(e.message))}>
                + เพิ่มกลุ่ม
              </Button>
            </div>
            {error && <p className="text-sm text-destructive">{error}</p>}
            <div className="grid gap-3 md:grid-cols-2">
              {cohort.groups.map((g) => <GroupCard key={g.id} group={g} instructors={instructors} onSaved={load} />)}
              {cohort.groups.length === 0 && <p className="text-muted-foreground">ยังไม่มีการแบ่งกลุ่ม</p>}
            </div>
          </section>

          <section className="grid gap-3">
            <h2 className="text-lg font-semibold">รายชื่อนักศึกษา</h2>
            <div className="overflow-x-auto rounded-lg border bg-card">
              <table className="w-full text-sm">
                <thead className="bg-muted text-left">
                  <tr><th className="p-2">ลำดับ</th><th className="p-2">รหัสนักศึกษา</th><th className="p-2">ชื่อ-สกุล</th><th className="p-2">กลุ่ม</th><th className="p-2">บัญชี</th></tr>
                </thead>
                <tbody>
                  {cohort.students.map((e) => (
                    <tr key={e.student.id} className="border-t">
                      <td className="p-2">{e.seq}</td>
                      <td className="p-2 font-mono">{e.student.student_number}</td>
                      <td className="p-2">{e.student.full_name}</td>
                      <td className="p-2">
                        <div className="flex items-center gap-2">
                          <select aria-label={`กลุ่มของ ${e.student.full_name}`} className="h-7 rounded-md border bg-transparent px-1"
                            value={cohort.groups.find((g) => g.number === e.group_number)?.id ?? ""}
                            onChange={(ev) => api(`/cohorts/${cohort.id}/students/${e.student.id}`, { method: "PATCH", json: { group_id: ev.target.value || null } }).then(load).catch((err) => setError(err.message))}>
                            <option value="">—</option>
                            {cohort.groups.map((g) => <option key={g.id} value={g.id}>กลุ่ม {g.number}</option>)}
                          </select>
                          {e.group_number === null && <Badge variant="destructive">ยังไม่มีกลุ่ม</Badge>}
                        </div>
                      </td>
                      <td className="p-2 text-muted-foreground">{e.student.must_change_password ? "ยังไม่เข้าระบบ" : "ใช้งานแล้ว"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}

function GroupCard({ group, instructors, onSaved }: { group: Group; instructors: User[]; onSaved: () => void }) {
  const [room, setRoom] = useState(group.room ?? "");
  const [schedule, setSchedule] = useState(group.schedule ?? "");
  const [instructorId, setInstructorId] = useState(group.instructor?.id ?? "");
  const [status, setStatus] = useState("");
  const dirty = room !== (group.room ?? "") || schedule !== (group.schedule ?? "") || instructorId !== (group.instructor?.id ?? "");

  async function save() {
    setStatus("");
    try {
      await api(`/groups/${group.id}`, { method: "PATCH", json: { room: room || null, schedule: schedule || null, instructor_id: instructorId || null } });
      setStatus("บันทึกแล้ว");
      onSaved();
    } catch (e) {
      setStatus((e as Error).message);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>กลุ่มที่ {group.number}</CardTitle>
        <CardDescription>นักศึกษา {group.student_count} คน</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-2 text-sm">
        <label className="grid gap-1">ห้อง
          <Input value={room} onChange={(e) => setRoom(e.target.value)} placeholder="เช่น WWS-52-701" />
        </label>
        <label className="grid gap-1">วันและเวลาฝึกสอน
          <Input value={schedule} onChange={(e) => setSchedule(e.target.value)} placeholder="เช่น จันทร์ 09:00-12:00" />
        </label>
        <label className="grid gap-1">อาจารย์ประจำห้อง
          <select className="h-8 rounded-lg border bg-transparent px-2" value={instructorId} onChange={(e) => setInstructorId(e.target.value)}>
            <option value="">— ยังไม่กำหนด —</option>
            {instructors.map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}
          </select>
        </label>
        <div className="flex items-center gap-3">
          <Button size="sm" disabled={!dirty} onClick={save}>บันทึก</Button>
          {group.student_count === 0 && (
            <Button size="sm" variant="ghost" className="text-destructive" onClick={() => api(`/groups/${group.id}`, { method: "DELETE" }).then(onSaved).catch((e) => setStatus(e.message))}>
              ลบกลุ่ม
            </Button>
          )}
          {status && <span className="text-muted-foreground">{status}</span>}
        </div>
      </CardContent>
    </Card>
  );
}

function RosterImport({ courseId, onImported }: { courseId: string; onImported: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportReport | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function send(dryRun: boolean) {
    if (!file) return;
    setBusy(true);
    setMessage("");
    const body = new FormData();
    body.append("file", file);
    try {
      const report = await api<ImportReport>(`/courses/${courseId}/import?dry_run=${dryRun}`, { method: "POST", body });
      if (dryRun) setPreview(report);
      else {
        setPreview(null);
        setFile(null);
        setMessage(`นำเข้าแล้ว: บัญชีใหม่ ${report.new_accounts} บัญชี, บัญชีเดิม ${report.existing_accounts} บัญชี`);
        onImported();
      }
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>นำเข้ารายชื่อจาก Excel</CardTitle>
        <CardDescription>
          ไฟล์ .xlsx ของภาควิชา: แผ่นงานรายชื่อ (เช่น CED-2DERA) และแผ่นงาน “แบ่งกลุ่ม …” — นักศึกษาใหม่ได้บัญชี s&lt;รหัส&gt;@email.kmutnb.ac.th
          รหัสผ่านเริ่มต้นคือรหัสนักศึกษา 13 หลัก นำเข้าซ้ำได้ ระบบจะอัปเดตโดยไม่สร้างบัญชีซ้ำ
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <Input type="file" accept=".xlsx" className="max-w-sm" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setPreview(null); }} />
          <Button variant="outline" disabled={!file || busy} onClick={() => send(true)}>ตรวจสอบไฟล์</Button>
          <Button disabled={!preview || busy} onClick={() => send(false)}>ยืนยันนำเข้า</Button>
        </div>
        {preview && (
          <div className="rounded-lg bg-muted p-3 text-sm">
            <p className="font-medium">ผลตรวจสอบ (ยังไม่บันทึก): บัญชีใหม่ {preview.new_accounts}, บัญชีเดิม {preview.existing_accounts}</p>
            <ul className="mt-1 list-disc pl-5">
              {preview.cohorts.map((c) => (
                <li key={c.name} className={cn(c.ungrouped > 0 && "text-destructive")}>
                  {c.name}: นักศึกษา {c.students} คน, {c.groups} กลุ่ม{c.ungrouped > 0 && `, ไม่มีกลุ่ม ${c.ungrouped} คน`}
                </li>
              ))}
              {preview.warnings.map((w) => <li key={w} className="text-destructive">{w}</li>)}
            </ul>
          </div>
        )}
        {message && <p className="text-sm">{message}</p>}
      </CardContent>
    </Card>
  );
}
