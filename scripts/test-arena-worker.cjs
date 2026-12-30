/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS test entry point */
const test = require("node:test");
const assert = require("node:assert/strict");
const { Worker } = require("node:worker_threads");
const path = require("node:path");

function run(language, code, inputs = [""]) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(path.join(__dirname, "arena-worker.cjs"), {
      workerData: { language, code, inputs, seconds: 1 }, env: {},
      resourceLimits: { maxOldGenerationSizeMb: 128, stackSizeMb: 4 },
    });
    const timer = setTimeout(() => { void worker.terminate(); reject(Error("Worker timed out")); }, 15000);
    worker.once("message", (result) => {
      clearTimeout(timer);
      void worker.terminate();
      if (result.error) reject(Error(result.error)); else resolve(result.cases);
    });
    worker.once("error", (error) => { clearTimeout(timer); reject(error); });
    worker.once("exit", (code) => { if (code) { clearTimeout(timer); reject(Error("Worker exited " + code)); } });
  });
}

test("Python handles independent stdin cases", async () => {
  const cases = await run("python", "import sys\na,b=map(int,sys.stdin.read().split())\nprint(a+b)", ["2 3\n", "7 8\n"]);
  assert.deepEqual(cases.map((c) => [c.status, c.stdout]), [["ok", "5\n"], ["ok", "15\n"]]);
});
test("Python input and byte input work", async () => {
  const [a] = await run("python", "print(int(input()) * 2)", ["4\n"]);
  const [b] = await run("python", "import sys\nprint(sys.stdin.buffer.read().decode().strip())", ["abc\n"]);
  assert.equal(a.stdout, "8\n");
  assert.equal(b.stdout, "abc\n");
});
test("Python blocks host JavaScript evaluation", async () => {
  const [c] = await run("python", "print(jseval('1+1'))");
  assert.equal(c.status, "runtime_error");
  assert.match(c.stderr, /NameError/);
});
test("Python syntax errors and infinite loops are reported", async () => {
  const [a] = await run("python", "def broken(:");
  const [b] = await run("python", "while True:\n    pass");
  assert.equal(a.status, "compile_error");
  assert.equal(b.status, "time_limit");
});
test("JavaScript and TypeScript run with standard input", async () => {
  const [a] = await run("javascript", "console.log(require('fs').readFileSync(0,'utf8').trim())", ["hello\n"]);
  const [b] = await run("typescript", "const x: number = 2; console.log(x+3)");
  assert.equal(a.stdout, "hello\n");
  assert.equal(b.stdout, "5\n");
});
test("JavaScript infinite loops stop", async () => {
  const [c] = await run("javascript", "while(true){}");
  assert.equal(c.status, "time_limit");
});
