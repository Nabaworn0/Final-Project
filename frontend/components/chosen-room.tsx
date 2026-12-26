"use client";

import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { DoorOpen } from "lucide-react";
import { useUser } from "@/components/session";
import { api, type CourseDetail } from "@/lib/api";

export type ChosenRoom = { courseId: string; id: string; name: string };

const keyFor = (userId: string) => `ced-room:${userId}`;

function read(userId: string): ChosenRoom | null {
  try { return JSON.parse(localStorage.getItem(keyFor(userId)) ?? "null"); } catch { return null; }
}

/** Signing out forgets the room. */
export function forgetRoom(userId: string) {
  localStorage.removeItem(keyFor(userId));
}

const RoomContext = createContext<{
  room: ChosenRoom | null;
  choose: (room: ChosenRoom | null) => void;
}>({ room: null, choose: () => {} });

export const useRoom = () => useContext(RoomContext);

/**
 * The classroom an instructor works in: picked in the รายชื่อ menu, used by every other menu, kept until
 * the reader goes back to the list of rooms or signs out. Another open tab keeps its own room until it is reloaded, so nothing changes under the reader.
 * Lives inside the session, which only renders in the browser.
 */
export function RoomProvider({ children }: { children: ReactNode }) {
  const userId = useUser().id;
  const [room, setRoom] = useState(() => read(userId));

  const choose = useCallback((next: ChosenRoom | null) => {
    if (next) localStorage.setItem(keyFor(userId), JSON.stringify(next));
    else forgetRoom(userId);
    setRoom((now) => (now?.id === next?.id && now?.name === next?.name ? now : next));
  }, [userId]);

  // the room may have been renamed or deleted since it was picked
  useEffect(() => {
    const saved = read(userId);
    if (!saved) return;
    api<CourseDetail>(`/courses/${saved.courseId}`).then((c) => {
      if (read(userId)?.id !== saved.id) return; // another room was picked meanwhile
      const found = c.cohorts.find((x) => x.id === saved.id);
      choose(found ? { ...saved, name: found.name } : null);
    }).catch((e) => { if (e?.status === 404) choose(null); });
  }, [userId, choose]);

  const value = useMemo(() => ({ room, choose }), [room, choose]);
  return <RoomContext.Provider value={value}>{children}</RoomContext.Provider>;
}

/** The room in use, at the top of every instructor page. */
export function RoomLabel() {
  const { room } = useRoom();
  return room && <p className="room-label"><DoorOpen size={20} aria-hidden /> <span>ห้อง</span> <strong>{room.name}</strong></p>;
}

/** A menu that works on the chosen room; without one it points to the รายชื่อ menu. Another room starts it afresh. */
export function WithRoom({ children }: { children: (room: ChosenRoom) => ReactNode }) {
  const { room } = useRoom();
  if (room) return <div key={room.id} className="with-room">{children(room)}</div>;
  return (
    <div className="course-workspace">
      <section className="soft-empty need-room" role="alert">
        <DoorOpen size={40} aria-hidden />
        <h3>ยังไม่ได้เลือกห้องเรียน</h3>
        <p>ไปที่เมนู “รายชื่อ” แล้วกดเลือกห้องก่อน จากนั้นทุกเมนูจะเปิดห้องนั้นให้ทันที</p>
        <Link className="soft-button" href="/instructor/courses">ไปเลือกห้องที่รายชื่อ</Link>
      </section>
    </div>
  );
}
