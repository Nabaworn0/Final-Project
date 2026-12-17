// Renders the ER diagram images for the thesis book from the Mermaid block in er-diagram.md.
// usage (from the repo root):  node docs/database/render.mjs
// Uses Mermaid CLI through npx and the Chrome already installed (CHROME=<path> to use another).
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const here = new URL(".", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const md = readFileSync(join(here, "er-diagram.md"), "utf8").replace(/\r\n/g, "\n");
const block = md.match(/```mermaid\n([\s\S]*?)```/);
if (!block) throw new Error("no ```mermaid block in er-diagram.md");

const work = mkdtempSync(join(tmpdir(), "er-"));
const input = join(work, "er.mmd");
writeFileSync(input, block[1]);
const config = join(work, "config.json");
writeFileSync(config, JSON.stringify({
  theme: "neutral",
  themeVariables: { fontFamily: "Tahoma, 'Leelawadee UI', sans-serif", fontSize: "16px" },
  er: { useMaxWidth: false, layoutDirection: "TB" },
}));
const chrome = process.env.CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const puppeteer = join(work, "puppeteer.json");
writeFileSync(puppeteer, JSON.stringify({ executablePath: chrome, args: ["--no-sandbox"] }));

const mmdc = (out, extra = []) => execFileSync("npx", [
  "-y", "@mermaid-js/mermaid-cli@11", "-i", input, "-o", join(here, out), "-c", config, "-p", puppeteer,
  "-b", "white", ...extra,
], { stdio: "inherit", shell: true, env: { ...process.env, PUPPETEER_SKIP_DOWNLOAD: "1" } });

mmdc("er-diagram.svg");
mmdc("er-diagram.png", ["-s", "2"]);
console.log("wrote er-diagram.svg and er-diagram.png");
