import "server-only";
import { Worker } from "node:worker_threads";
import path from "node:path";
import { LANGUAGE_BY_ID } from "@/lib/exec/languages";

export type RunStatus = "ok" | "compile_error" | "runtime_error" | "time_limit" | "unavailable";
export type RunResult = {
  ok: boolean; status: RunStatus; stdout: string; stderr: string;
  compileOutput: string; exitCode: number | null; ms: number;
};
export type JudgeCase = { stdout: string; stderr: string; exitCode: number; ms: number; status: RunStatus };
export type JudgeResult =
  | { kind: "compile_error"; compileOutput: string }
  | { kind: "unavailable"; message: string }
  | { kind: "ran"; cases: JudgeCase[]; compileOutput: string };

export const JUDGE_LANGUAGES = Object.keys(LANGUAGE_BY_ID);
const LOCAL = new Set(["python", "javascript", "typescript"]);
const clip = (s: string) => s.slice(0, 64_000);

/** Run the local interpreters in a disposable worker with bounded memory and time. */
function localJudge(language: string, code: string, inputs: string[], seconds: number): Promise<JudgeResult> {
  return new Promise((resolve) => {
    let worker: Worker;
    try {
      worker = new Worker(path.join(process.cwd(), "scripts", "arena-worker.cjs"), {
        workerData: { language, code, inputs, seconds },
        env: {},
        resourceLimits: { maxOldGenerationSizeMb: 128, stackSizeMb: 4 },
      });
    } catch {
      resolve({ kind: "unavailable", message: "The local code runner could not start." });
      return;
    }
    let done = false;
    const finish = (result: JudgeResult) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      void worker.terminate();
      resolve(result);
    };
    const timer = setTimeout(() => finish({ kind: "unavailable", message: "The code runner exceeded its overall time limit." }),
      Math.min(90_000, 5_000 + seconds * 1000 * inputs.length));
    worker.once("message", (message: { cases?: JudgeCase[]; error?: string }) => {
      if (!message.cases || message.cases.length !== inputs.length) {
        finish({ kind: "unavailable", message: "The local code runner could not complete the request." });
      } else if (message.cases[0]?.status === "compile_error") {
        finish({ kind: "compile_error", compileOutput: message.cases[0].stderr });
      } else {
        finish({ kind: "ran", cases: message.cases, compileOutput: "" });
      }
    });
    worker.once("error", () => finish({ kind: "unavailable", message: "The local code runner failed to start." }));
    worker.once("exit", () => finish({ kind: "unavailable", message: "The local code runner stopped unexpectedly." }));
  });
}

type WandboxReply = {
  status?: string; signal?: string; compiler_error?: string; compiler_output?: string;
  program_output?: string; program_error?: string;
};

/** Use the runner's documented compiler API for languages without a local interpreter. */
async function remoteCase(language: string, code: string, stdin: string): Promise<{ result: JudgeCase; compileOutput: string } | null> {
  const lang = LANGUAGE_BY_ID[language];
  if (!lang) return null;
  const started = Date.now();
  try {
    const response = await fetch("https://wandbox.org/api/compile.json", {
      method: "POST",
      headers: { "Content-Type": "application/json", "User-Agent": "CampusBuddy/1.0" },
      body: JSON.stringify({ compiler: lang.compiler, code, stdin, options: lang.options ?? "",
        "compiler-option-raw": lang.compilerOptionRaw ?? "", save: false }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) return null;
    const reply = await response.json() as WandboxReply;
    const compileOutput = clip([reply.compiler_output, reply.compiler_error].filter(Boolean).join("\n"));
    const exitCode = Number(reply.status ?? 0);
    const stderr = clip(reply.program_error ?? "");
    const timed = /time limit|SIGXCPU|SIGKILL/i.test(`${reply.signal ?? ""} ${stderr}`);
    const failedCompile = Boolean(reply.compiler_error) && exitCode !== 0 && !reply.program_output && !reply.program_error;
    return { compileOutput, result: {
      stdout: clip(reply.program_output ?? ""), stderr: failedCompile ? compileOutput : stderr,
      exitCode, ms: Date.now() - started,
      status: failedCompile ? "compile_error" : timed ? "time_limit" : exitCode !== 0 ? "runtime_error" : "ok",
    } };
  } catch {
    return null;
  }
}

export async function judge(language: string, code: string, inputs: string[], perTestSeconds = 4): Promise<JudgeResult> {
  if (!LANGUAGE_BY_ID[language]) return { kind: "unavailable", message: "This language is not supported." };
  if (!inputs.length || inputs.length > 20 || code.length > 100_000 || inputs.some((s) => s.length > 50_000)) {
    return { kind: "unavailable", message: "The code or test inputs exceed the runner limits." };
  }
  const seconds = Math.max(1, Math.min(perTestSeconds, 10));
  if (LOCAL.has(language)) return localJudge(language, code, inputs, seconds);
  // Bound concurrency to avoid flooding the external runner.
  const cases: JudgeCase[] = [];
  let compileOutput = "";
  for (let i = 0; i < inputs.length; i += 3) {
    const batch = await Promise.all(inputs.slice(i, i + 3).map((input) => remoteCase(language, code, input)));
    if (batch.some((r) => !r)) return { kind: "unavailable", message: "The external runner is unavailable for this language. Try Python, JavaScript or TypeScript." };
    for (const item of batch) {
      if (!item) continue;
      if (item.result.status === "compile_error") return { kind: "compile_error", compileOutput: item.compileOutput || item.result.stderr };
      compileOutput ||= item.compileOutput;
      cases.push(item.result);
    }
  }
  return { kind: "ran", cases, compileOutput };
}

export async function runCode(language: string, code: string, stdin: string): Promise<RunResult> {
  const started = Date.now();
  const r = await judge(language, code, [stdin], 10);
  const ms = Date.now() - started;
  if (r.kind === "unavailable") return { ok: false, status: "unavailable", stdout: "", stderr: r.message, compileOutput: "", exitCode: null, ms };
  if (r.kind === "compile_error") return { ok: false, status: "compile_error", stdout: "", stderr: "", compileOutput: r.compileOutput, exitCode: 1, ms };
  const c = r.cases[0];
  return { ok: c.status === "ok", status: c.status, stdout: c.stdout, stderr: c.stderr, compileOutput: r.compileOutput, exitCode: c.exitCode, ms: c.ms };
}

export function sameOutput(actual: string, expected: string) {
  const normalize = (s: string) => s.replace(/\r\n?/g, "\n").split("\n").map((l) => l.replace(/\s+$/, "")).join("\n").replace(/\n+$/, "");
  return normalize(actual) === normalize(expected);
}
