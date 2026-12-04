// HATTR: Windows without WSL: the setup and machine-add run in Git for Windows'
// bash. The shell lines run for real here (sh), with stand-ins for uname,
// cygpath and hattr-link.exe; macOS keeps plain sh and its own lines.
import { afterAll, expect, test } from "bun:test";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const cloudSource = await readFile(new URL("../defaults/mods/machine-add/cloud.js", import.meta.url), "utf8");
const setupSource = await readFile(new URL("../defaults/frame/welcome/setup.js", import.meta.url), "utf8");
const GIT_PATH = cloudSource.match(/const GIT_PATH = '(.*)';/)![1];
const BASH = "C:\\Program Files\\Git\\bin\\bash.exe";

const root = await mkdtemp(join(tmpdir(), "hattr win "));
afterAll(() => rm(root, { recursive: true, force: true }));

// A Hattr files folder with both links, and the Git tools that differ from macOS.
async function world(platform: "windows" | "macos") {
  const dir = await mkdtemp(join(root, `${platform}-`));
  const repo = join(dir, "hattr-files");
  const bin = join(dir, "bin");
  await mkdir(join(repo, "target", "release"), { recursive: true });
  await mkdir(bin);
  const script = async (path: string, body: string) => { await writeFile(path, `#!/bin/sh\n${body}\n`); await chmod(path, 0o755); };
  const link = `printf '%s\\n' "$(basename "$0") $*|$HATTR_PASSPHRASE" >> "${dir}/link.log"; [ "$1" = test ] && echo "ok: server" ; exit 0`;
  await script(join(repo, "target", "release", "hattr-link"), link);
  await script(join(repo, "target", "release", "hattr-link.exe"), link);
  if (platform === "windows") {
    await script(join(bin, "uname"), "echo MINGW64_NT-10.0-19045");
    // -w: C:\ style; -m: C:/ style (here: the path as it is).
    await script(join(bin, "cygpath"), `case "$1" in -w) printf '%s\\n' "$2" | tr / '\\\\' ;; *) printf '%s\\n' "$2" ;; esac`);
  }
  const calls: { bin: string; args: string[] }[] = [];
  const hcCalls: string[][] = [];
  const exec = async (program: string, args: string[] = []) => {
    calls.push({ bin: program, args });
    if (platform === "windows" && program === "sh") throw new Error("cannot run sh: not found");
    if (program === "where") return { code: 0, stdout: "C:\\Program Files\\Git\\cmd\\git.exe\r\n", stderr: "" };
    if (program === BASH && args[1] === "uname -s") return { code: 0, stdout: "MINGW64_NT-10.0-19045\n", stderr: "" };
    if (program !== "sh" && program !== BASH) throw new Error(`cannot run ${program}`);
    let line = args[1];
    if (program === BASH) {
      expect(line.startsWith(GIT_PATH)).toBe(true);
      line = line.slice(GIT_PATH.length);
    }
    const p = Bun.spawnSync(["sh", "-c", line, ...args.slice(2)], { env: { ...process.env, PATH: `${bin}:/usr/bin:/bin`, HATTR_LINK_HOME: join(dir, "link-home") } });
    return { code: p.exitCode, stdout: p.stdout.toString(), stderr: p.stderr.toString() };
  };
  const hc = async (args: string[]) => {
    hcCalls.push(args);
    return args[1] === "ls" ? { code: 0, stdout: JSON.stringify({ machines: [] }) } : { code: 0, stdout: "{}" };
  };
  const log = () => readFile(join(dir, "link.log"), "utf8").catch(() => "");
  return { dir, repo, calls, hcCalls, exec, hc, log };
}

function loadCloud(w: Awaited<ReturnType<typeof world>>, platform: string) {
  const input = () => { let v = ""; return { set_masked() {}, on() {}, focus() {}, value: () => v, set_value: (x: string) => { v = x; } }; };
  const values: Record<string, unknown> = {
    div() {}, svg() {}, v_flex() {}, h_flex() {}, Input: {}, TextView: {}, InputState: { new: input },
    exec: w.exec, hc: w.hc, home: () => "C:\\Users\\a", toast() {}, pickFiles: async () => null, pickFolder: async () => null,
    readTextFile: async () => null, shared: () => null, updates: () => ({ hattr: { files: w.repo } }),
    window: () => ({ platform }),
  };
  const body = cloudSource.replace(/^import .*;\r?\n/gm, "").replace("export class Cloud", "class Cloud");
  const Cloud = new Function(...Object.keys(values), `${body}; return Cloud;`)(...Object.values(values));
  return new Cloud(() => {}, () => [], { close() {}, hold() {} });
}

async function addFromFile(platform: "windows" | "macos", file: string) {
  const w = await world(platform);
  const cloud = loadCloud(w, platform);
  cloud.file = file;
  cloud.nameInput.set_value("vps");
  cloud.passInput.set_value("AAAA-BBBB");
  await cloud.addFromFile();
  return { w, cloud };
}

test("without WSL, a .hattr file is added with Git's bash, hattr-link.exe and a Windows --via line", async () => {
  const { w, cloud } = await addFromFile("windows", "C:\\Users\\a b\\Desktop\\vps.hattr");
  expect(cloud.state).toBe("working"); // finished: the dialog closes
  // Git found from `where git`; every line after the probes runs in its bash.
  const lines = w.calls.filter((c) => c.args[0] === "-c" && c.args[1] !== "uname -s");
  expect(lines.length).toBeGreaterThan(0);
  expect(lines.every((c) => c.bin === BASH)).toBe(true);
  // The picked C:\ path reaches hattr-link.exe as it is (no wslpath there).
  expect(await w.log()).toBe("hattr-link.exe import C:\\Users\\a b\\Desktop\\vps.hattr --name vps|AAAA-BBBB\nhattr-link.exe test vps|\n");
  const add = w.hcCalls.find((a) => a[1] === "add")!;
  const via = add[add.indexOf("--via") + 1];
  const exe = `${w.repo}/target/release/hattr-link.exe`.replace(/\//g, "\\");
  expect(via).toBe(`"${exe}" vps`);
});

test("macOS keeps plain sh, the plain hattr-link and its --via line", async () => {
  const { w, cloud } = await addFromFile("macos", "/Users/a/vps.hattr");
  expect(cloud.state).toBe("working"); // finished: the dialog closes
  expect(w.calls.every((c) => c.bin === "sh")).toBe(true);
  expect(w.calls.some((c) => c.bin === "where")).toBe(false);
  expect(await w.log()).toBe("hattr-link import /Users/a/vps.hattr --name vps|AAAA-BBBB\nhattr-link test vps|\n");
  const add = w.hcCalls.find((a) => a[1] === "add")!;
  expect(add[add.indexOf("--via") + 1]).toBe(`env HATTR_LINK_HOME=${w.dir}/link-home ${w.repo}/target/release/hattr-link vps`);
});

function loadSetup(platform: string, exec: (bin: string, args?: string[], o?: unknown) => Promise<any>) {
  const values: Record<string, unknown> = {
    div() {}, svg() {}, v_flex() {}, h_flex() {}, exec, home: () => "C:\\Users\\a",
    shared: () => null, setShared() {}, updates: () => ({ hattr: { files: "C:\\hattr-files" } }), window: () => ({ platform }),
  };
  const body = setupSource.replace(/^import .*;\r?\n/gm, "").replace(/^export /gm, "");
  return new Function(...Object.keys(values), `${body}; return { Setup, NEEDS };`)(...Object.values(values));
}

test("the welcome on Windows takes Git for Windows and installs Node with winget", async () => {
  const calls: [string, string[]][] = [];
  const exec = async (bin: string, args: string[] = []) => {
    calls.push([bin, args]);
    if (bin === "sh") throw new Error("not found");
    if (bin === "where") return { code: 1, stdout: "", stderr: "" }; // not on Hattr's (older) PATH yet
    if (bin === BASH && args[1] === "uname -s") return { code: 0, stdout: "MINGW64_NT-10.0\n" };
    if (bin === BASH) return { code: 1, stdout: "", stderr: "" }; // no npx yet
    return { code: 0, stdout: "", stderr: "" };
  };
  const { Setup, NEEDS } = loadSetup("windows", exec);
  expect(NEEDS.map((n: any) => n.id)).toEqual(["unix", "node", "build", "cloudflare"]);
  const s = new Setup(() => {});
  await s.checkAll();
  expect(s.status.unix).toBe("ok");
  expect(s.status.node).toBe("missing");
  calls.length = 0;
  await s.fix(NEEDS[1]);
  expect(calls[0]).toEqual(["winget", ["install", "--id", "OpenJS.NodeJS.LTS", "-e", "--source", "winget", "--accept-package-agreements", "--accept-source-agreements"]]);
});

test("the welcome on Windows with WSL keeps sh and nvm", async () => {
  const exec = async (bin: string, args: string[] = []) => {
    if (bin === "sh" && args[1] === "uname -s") return { code: 0, stdout: "Linux\n" };
    if (bin === "sh") return { code: 1, stdout: "", stderr: "" };
    throw new Error(`unexpected ${bin}`);
  };
  const { Setup, NEEDS } = loadSetup("windows", exec);
  const s = new Setup(() => {});
  await s.checkAll();
  expect(s.status.unix).toBe("ok");
  expect(NEEDS[1].fix()).toContain("nvm install 22");
});

test("the welcome on macOS is unchanged: no Unix tools row", () => {
  const { NEEDS } = loadSetup("macos", async () => ({ code: 0, stdout: "" }));
  expect(NEEDS.map((n: any) => n.id)).toEqual(["brew", "node", "build", "cloudflare"]);
  expect(typeof NEEDS[1].fix).toBe("string");
});

// scripts/hattr-server's Windows pieces, in a real bash.
test("hattr-server's helpers take C:/ paths and hattr-link.exe on Git for Windows only", () => {
  const src = Bun.file(new URL("../scripts/hattr-server", import.meta.url));
  return src.text().then(async (text) => {
    const helpers = text.split("\n").filter((l) => /^(exe=""|native\(\)|home_dir=)/.test(l)).join("\n");
    expect(helpers.split("\n").length).toBe(3);
    const w = await world("windows");
    const run = (path: string) => Bun.spawnSync(["bash", "-c", `${helpers}\nprintf '%s|%s|%s' "$exe" "$home_dir" "$(native /c/x)"`], {
      env: { ...process.env, PATH: `${path}:${process.env.PATH}`, USERPROFILE: "C:\\Users\\a" },
    }).stdout.toString();
    expect(run(join(w.dir, "bin"))).toBe(".exe|C:\\Users\\a|/c/x");
    expect(run("/nonexistent")).toBe(`|${process.env.HOME}|/c/x`);
  });
});
