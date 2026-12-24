import type { Metadata } from "next";
import { IBM_Plex_Sans_Thai, Manrope } from "next/font/google";
import { ConfirmHost } from "@/components/confirm-dialog";
import "./globals.css";
import "./prototype.css";

const plexThai = IBM_Plex_Sans_Thai({
  variable: "--font-plex-thai",
  subsets: ["thai", "latin"],
  weight: ["300", "400", "500", "600", "700"],
});

const manrope = Manrope({
  variable: "--font-manrope",
  subsets: ["latin"],
  weight: ["500", "600", "700", "800"],
});

export const metadata: Metadata = {
  title: "CED Teaching Assessment | FTE KMUTNB",
  description: "ระบบสนับสนุนการวัดประเมินผลในรายวิชาฝึกปฏิบัติการสอน ภาควิชาคอมพิวเตอร์ศึกษา มจพ.",
  icons: { icon: "/favicon.svg" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="th" className={`${plexThai.variable} ${manrope.variable}`}>
      <body>{children}<ConfirmHost /></body>
    </html>
  );
}
