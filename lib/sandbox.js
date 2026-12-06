/**
 * Runs the AI-written analysis script in a fresh Daytona sandbox: a throwaway
 * computer with the internet switched off, deleted as soon as the run ends.
 * The user's files only ever exist inside that sandbox.
 *
 * For local testing (LOCAL_SANDBOX=1, never on Vercel) it runs Python locally instead.
 */

import { execFile } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const DIR = "/tmp/wrapsody";
const TIMEOUT_SECONDS = 40;

export async function runAnalysis(files, code) {
  if (process.env.LOCAL_SANDBOX === "1" && !process.env.VERCEL) return runLocally(files, code);
  return runInDaytona(files, code);
}

async function runInDaytona(files, code) {
  const { Daytona } = await import("@daytona/sdk");
  const root = new Daytona({ apiKey: process.env.DAYTONA_API_KEY });
  // SDK 2.x keeps the classic sandbox API under the v0 namespace; older SDKs expose it directly.
  const daytona = root.v0 ?? root;
  const started = Date.now();
  const base = {
    language: "python",
    autoStopInterval: 5, // a backstop: stop after 5 idle minutes even if cleanup fails
    autoDeleteInterval: 0, // and delete as soon as it stops
  };
  let sandbox;
  try {
    // Block all outbound traffic: AI-written code can't send anything anywhere.
    sandbox = await daytona.create({ ...base, networkBlockAll: true });
  } catch (e) {
    // Newer accounts (lower tiers) can't set their own firewall rules, but their
    // sandboxes already run behind Daytona's restricted default network.
    if (!/network|tier|firewall|400/i.test(String(e?.message ?? e))) throw e;
    console.warn("[sandbox] networkBlockAll not available on this tier; using Daytona's default restricted network");
    sandbox = await daytona.create(base);
  }
  try {
    await sandbox.fs.createFolder(DIR, "755");
    await sandbox.fs.createFolder(`${DIR}/data`, "755");
    for (const f of files) await sandbox.fs.uploadFile(f.data, `${DIR}/data/${f.name}`);
    await sandbox.fs.uploadFile(Buffer.from(code, "utf8"), `${DIR}/analyze.py`);
    const response = await sandbox.process.executeCommand(`python3 ${DIR}/analyze.py`, DIR, undefined, TIMEOUT_SECONDS);
    return { exitCode: response.exitCode, output: String(response.result ?? ""), ms: Date.now() - started, where: "daytona" };
  } finally {
    // Always delete, so nobody's data outlives their story.
    await sandbox.delete().catch(() => daytona.delete?.(sandbox).catch(() => {}));
  }
}

async function runLocally(files, code) {
  const started = Date.now();
  const tmp = await mkdtemp(path.join(os.tmpdir(), "wrapsody-"));
  // The script expects /tmp/wrapsody; point it at this temp folder instead.
  const localCode = code.replaceAll(DIR, tmp);
  try {
    await mkdir(path.join(tmp, "data"), { recursive: true });
    for (const f of files) await writeFile(path.join(tmp, "data", f.name), f.data);
    await writeFile(path.join(tmp, "analyze.py"), localCode);
    return await new Promise((resolve) => {
      execFile("python3", [path.join(tmp, "analyze.py")], { cwd: tmp, timeout: TIMEOUT_SECONDS * 1000, maxBuffer: 4_000_000 }, (err, stdout, stderr) => {
        resolve({ exitCode: err ? (err.code ?? 1) : 0, output: err ? `${stdout}\n${stderr}` : stdout, ms: Date.now() - started, where: "local" });
      });
    });
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}
