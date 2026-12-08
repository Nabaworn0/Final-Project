// TEMPORARY: saving is not connected yet (FastAPI in the 50% round).
import { NextResponse } from "next/server";

const notConnected = () => NextResponse.json({ error: "ยังไม่ได้เชื่อมกับระบบหลังบ้าน (FastAPI) — ข้อมูลไม่ถูกบันทึก" }, { status: 501 });

export const GET = notConnected;
export const POST = notConnected;
export const PATCH = notConnected;
export const DELETE = notConnected;
