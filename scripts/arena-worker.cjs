/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS worker entry point */
// Runs inside a disposable worker thread.
const { parentPort, workerData } = require("node:worker_threads");
const { createRequire } = require("node:module");
const path = require("node:path");
const req = createRequire(path.join(process.cwd(), "package.json"));
const MAX_OUTPUT = 64000;
const clip = (s) => String(s ?? "").slice(0, MAX_OUTPUT);

function pythonPrelude(input) {
  return `import sys
class _ArenaInput:
    def __init__(self, data):
        self.data = data
        self.pos = 0
    def read(self, n=-1):
        end = len(self.data) if n < 0 else min(len(self.data), self.pos + n)
        value = self.data[self.pos:end]
        self.pos = end
        return value
    def readline(self, n=-1):
        end = self.data.find("\\n", self.pos)
        end = len(self.data) if end < 0 else end + 1
        if n >= 0:
            end = min(end, self.pos + n)
        return self.read(end - self.pos)
    def readlines(self):
        return self.data[self.pos:].splitlines(True)
    def __iter__(self):
        return self
    def __next__(self):
        line = self.readline()
        if not line:
            raise StopIteration
        return line
sys.stdin = _ArenaInput(${JSON.stringify(input)})
sys.stdin.buffer = _ArenaInput(sys.stdin.data.encode("utf-8"))
def input(prompt=""):
    line = sys.stdin.readline()
    if not line:
        raise EOFError
    return line.rstrip("\\n")
`;
}

async function runPython(code, input, seconds) {
  const Sk = req("skulpt");
  // Skulpt includes a host-JavaScript escape for browser integrations.
  // Never expose it to submitted programs.
  delete Sk.builtins.jseval;
  let stdout = "", pos = 0;
  const started = Date.now();
  Sk.configure({
    __future__: Sk.python3,
    output: (s) => { stdout = clip(stdout + s); },
    read: (name) => {
      const file = Sk.builtinFiles.files[name];
      if (typeof file !== "string") throw new Error("Module not available: " + name);
      return file;
    },
    inputfun: () => {
      if (pos >= input.length) return "";
      const end = input.indexOf("\n", pos);
      const line = input.slice(pos, end < 0 ? input.length : end);
      pos = end < 0 ? input.length : end + 1;
      return line;
    },
    inputfunTakesPrompt: true,
    execLimit: seconds * 1000,
  });
  try {
    await Sk.misceval.asyncToPromise(() => Sk.importMainWithBody("<stdin>", false, pythonPrelude(input) + code, true));
    return { stdout, stderr: "", exitCode: 0, ms: Date.now() - started, status: "ok" };
  } catch (e) {
    const stderr = clip(String(e));
    const timed = /TimeLimitError|time limit|execution limit/i.test(stderr);
    const syntax = /SyntaxError|IndentationError|TabError/.test(stderr);
    return { stdout, stderr, exitCode: timed ? 124 : 1, ms: Date.now() - started,
      status: timed ? "time_limit" : syntax ? "compile_error" : "runtime_error" };
  }
}

async function runJavaScript(code, input, seconds, typescript) {
  if (typescript) {
    const ts = req("typescript");
    const result = ts.transpileModule(code, { reportDiagnostics: true, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } });
    const errors = (result.diagnostics || []).filter((d) => d.category === ts.DiagnosticCategory.Error);
    if (errors.length) return { stdout: "", stderr: ts.flattenDiagnosticMessageText(errors[0].messageText, "\n"), exitCode: 1, ms: 0, status: "compile_error" };
    code = result.outputText;
  }
  const { getQuickJS, shouldInterruptAfterDeadline } = req("quickjs-emscripten");
  const qjs = await getQuickJS();
  const runtime = qjs.newRuntime();
  runtime.setMemoryLimit(64 * 1024 * 1024);
  runtime.setMaxStackSize(1024 * 1024);
  runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + seconds * 1000));
  const vm = runtime.newContext();
  let stdout = "";
  const started = Date.now();
  const log = vm.newFunction("write", (...args) => {
    stdout = clip(stdout + args.map((v) => {
      const x = vm.dump(v);
      return typeof x === "string" ? x : typeof x === "object" ? JSON.stringify(x) : String(x);
    }).join(" ") + "\n");
  });
  vm.setProp(vm.global, "__write", log);
  log.dispose();
  const prelude = `
    const __input = ${JSON.stringify(input)};
    const console = { log: __write, error: __write, warn: __write };
    const process = { stdin: { fd: 0 }, stdout: { write: (s) => __write(String(s)) }, argv: [] };
    function require(name) {
      if (name === "fs" || name === "node:fs") return { readFileSync: () => __input };
      throw new Error("Module not available: " + name);
    }
  `;
  let result;
  try {
    result = vm.evalCode(prelude + "\n" + code, "main.js");
    if (result.error) {
      const err = vm.dump(result.error);
      const stderr = clip(err?.message || String(err));
      result.error.dispose();
      const timed = /interrupted/i.test(stderr);
      return { stdout, stderr, exitCode: timed ? 124 : 1, ms: Date.now() - started, status: timed ? "time_limit" : "runtime_error" };
    }
    result.value.dispose();
    return { stdout, stderr: "", exitCode: 0, ms: Date.now() - started, status: "ok" };
  } finally {
    vm.dispose();
    runtime.dispose();
  }
}

(async () => {
  const { language, code, inputs, seconds } = workerData;
  const cases = [];
  for (const input of inputs) {
    const result = language === "python"
      ? await runPython(code, input, seconds)
      : await runJavaScript(code, input, seconds, language === "typescript");
    cases.push(result);
  }
  parentPort.postMessage({ cases });
})().catch((e) => parentPort.postMessage({ error: clip(e?.message || e) }));
