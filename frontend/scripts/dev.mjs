// `npm run dev`: the web app for this computer only.
//
// In dev mode anyone who can open the site may sign in as a test account, so it must not answer the
// Wi-Fi. `next dev` listens on every network by default; here it listens on 127.0.0.1, and two small
// forwarders add the other addresses of this same computer: 127.0.0.2 (the instructor's own login
// address, see app/login) and ::1 (what "localhost" means to some browsers).
import { spawn } from "node:child_process";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const flag = args.findIndex((a) => a === "-p" || a === "--port");
const port = Number(flag >= 0 ? args[flag + 1] : process.env.PORT) || 3000;

const next = spawn(
  process.execPath,
  [path.join(root, "node_modules", "next", "dist", "bin", "next"), "dev", "--webpack", "-H", "127.0.0.1",
    ...(flag >= 0 ? [] : ["-p", String(port)]), ...args],
  { cwd: root, stdio: "inherit" },
);

for (const host of ["127.0.0.2", "::1"]) {
  const server = net.createServer((client) => {
    const upstream = net.connect(port, "127.0.0.1");
    client.on("error", () => upstream.destroy());
    upstream.on("error", () => client.destroy());
    client.pipe(upstream).pipe(client);
  });
  server.on("error", (error) => console.warn(`dev: ${host}:${port} is not available (${error.code})`));
  server.listen(port, host);
}

for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => next.kill(signal));
next.on("exit", (code) => process.exit(code ?? 0));
