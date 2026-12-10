// Runs before `npm run dev`: stops PostCSS worker processes that an earlier `next dev` left behind.
//
// Turbopack starts node workers (.next/dev/build/postcss.js) to build the Tailwind CSS. When the dev
// server is closed without Ctrl+C (terminal or editor closed), Windows does not stop them with it; they
// pile up (hundreds were found) and take the memory Docker needs for the analysis models.
//
// Only this project's workers whose parent process is gone are stopped; a dev server that is still
// running keeps its workers. Never fails the dev command.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const worker = path.join(root, ".next", "dev", "build", "postcss.js").toLowerCase();

function processes() {
  if (process.platform === "win32") {
    const out = execFileSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | " +
          "Select-Object ProcessId, ParentProcessId, CommandLine | ConvertTo-Json -Compress",
      ],
      { encoding: "utf8", windowsHide: true },
    ).trim();
    const list = out ? JSON.parse(out) : [];
    return (Array.isArray(list) ? list : [list]).map((p) => ({
      pid: p.ProcessId,
      ppid: p.ParentProcessId,
      command: p.CommandLine ?? "",
    }));
  }
  return execFileSync("ps", ["-eo", "pid=,ppid=,args="], { encoding: "utf8" })
    .split("\n")
    .map((line) => line.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/))
    .filter(Boolean)
    .map(([, pid, ppid, command]) => ({ pid: Number(pid), ppid: Number(ppid), command }));
}

try {
  const all = processes();
  const alive = new Set(all.map((p) => p.pid));
  const orphaned = (p) => (process.platform === "win32" ? !isRunning(p.ppid) : p.ppid === 1);
  const stale = all.filter((p) => p.command.toLowerCase().includes(worker) && orphaned(p));
  for (const p of stale) {
    try {
      process.kill(p.pid);
    } catch {
      // already gone
    }
  }
  if (stale.length) console.log(`Stopped ${stale.length} leftover PostCSS worker(s) from an earlier dev server.`);

  function isRunning(pid) {
    if (alive.has(pid)) return true; // its parent is another node process that is still running
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  }
} catch (error) {
  console.warn(`clean-stale-workers: skipped (${error.message})`);
}
