// HATTR: the Cloudflare login of the welcome and machine-add (one block, in
// both files). Its shell lines run for real here, with a stand-in wrangler
// that prints what wrangler 4.170 prints and then waits.
import { afterAll, expect, setDefaultTimeout, test } from "bun:test";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const setupSource = await readFile(new URL("../defaults/frame/welcome/setup.js", import.meta.url), "utf8");
const cloudSource = await readFile(new URL("../defaults/mods/machine-add/cloud.js", import.meta.url), "utf8");
const block = (s: string) => s.slice(s.indexOf("// HATTR: wrangler login, the same in"), s.indexOf("// HATTR: end of wrangler login"));

const DEVICE = `Attempting to login via OAuth Device Authorization Grant...
To authorize Wrangler, please visit:

  https://dash.cloudflare.com/oauth2/device/verify

and enter the code:

  H6NHcsCQ

You have 5 minutes to approve this request.
`;
const LINK = "Attempting to login via OAuth...\nVisit this link to authenticate: https://dash.cloudflare.com/oauth2/auth?response_type=code&client_id=x&redirect_uri=http%3A%2F%2Flocalhost%3A8976%2Foauth%2Fcallback&state=s\n";

setDefaultTimeout(20000);
const root = await mkdtemp(join(tmpdir(), "hattr-login-"));
afterAll(() => rm(root, { recursive: true, force: true }));

// The block with a stand-in wrangler (a script called wrangler) and its own TMPDIR.
let n = 0;
async function load(behavior: string, limit?: number) {
  const dir = await mkdtemp(join(root, "w-"));
  const nap = `sleep ${7000 + process.pid % 1000 * 10 + ++n}`; // this test's own wait, to find it in ps
  behavior = behavior.replace("sleep 600", nap);
  const fake = join(dir, "wrangler");
  await writeFile(fake, `#!/bin/sh\nprintf '%s\\n' "$*" > "${dir}/args"\n${behavior}\n`);
  await chmod(fake, 0o755);
  let source = block(setupSource);
  if (limit) source = source.replace("const LOGIN_LIMIT = 300000;", `const LOGIN_LIMIT = ${limit};`);
  const ui = () => new Proxy({}, { get: () => () => ui() });
  const { Login, loginShown } = new Function("WRANGLER", "v_flex", "h_flex", "div", "svg", `${source}; return { Login, loginShown };`)(
    `"${fake}"`, ui, ui, ui, ui);
  const lines: string[] = [];
  const run = async (line: string) => {
    lines.push(line);
    const p = Bun.spawn(["sh", "-c", line], { env: { ...process.env, TMPDIR: dir }, stdout: "pipe", stderr: "pipe", stdin: "ignore" });
    const [stdout, stderr] = [await new Response(p.stdout).text(), await new Response(p.stderr).text()];
    return { code: await p.exited, stdout, stderr };
  };
  const outcomes: string[] = [];
  const login = new Login(() => {}, run, (o: string) => { outcomes.push(o); });
  const cx = { sleep: (ms: number) => Bun.sleep(Math.min(ms, 50)) };
  const alive = () => Bun.spawnSync(["sh", "-c", `ps -A -o command= | grep -e "${dir}" -e "^${nap}" | grep -v grep || true`]).stdout.toString().trim();
  return { dir, login, loginShown, cx, outcomes, lines, alive, nap };
}

async function until(f: () => unknown, ms = 5000) {
  const end = Date.now() + ms;
  while (!f() && Date.now() < end) await Bun.sleep(20);
  expect(f()).toBeTruthy();
}

test("the welcome and machine-add log in with the same code", () => {
  expect(block(setupSource).length).toBeGreaterThan(1000);
  expect(block(cloudSource)).toBe(block(setupSource));
  // A code by default; the old `wrangler login` (localhost callback, auto-open) is gone.
  expect(setupSource).not.toContain("${WRANGLER} login`");
  expect(cloudSource).not.toContain("${WRANGLER} login`");
});

test("wrangler's code, its page and the link are read from what it prints", async () => {
  const { loginShown } = await load("true");
  expect(loginShown(DEVICE, "code")).toEqual({
    url: "https://dash.cloudflare.com/oauth2/device/verify", code: "H6NHcsCQ",
    link: "https://dash.cloudflare.com/oauth2/device/verify?user_code=H6NHcsCQ",
  });
  expect(loginShown("Attempting to login via OAuth Device Authorization Grant...\n", "code")).toBeNull();
  expect(loginShown(LINK, "link")?.link).toBe(LINK.split(": ")[1].trim());
});

test("a code is shown while waiting; Cancel stops wrangler and its children", async () => {
  const w = await load(`printf '%s' '${DEVICE}'; sleep 600`);
  const started = w.login.start(w.cx);
  await until(() => w.login.shown);
  expect(w.login.shown.code).toBe("H6NHcsCQ");
  expect(w.login.waiting()).toBe(true);
  expect(await readFile(join(w.dir, "args"), "utf8")).toBe("login --device --browser=false\n");
  expect(w.alive()).toContain(w.nap);
  await w.login.cancel();
  await started;
  expect(w.outcomes).toEqual(["cancelled"]);
  expect(w.login.state).toBeNull();
  await until(() => w.alive() === "");
});

test("after 5 minutes the login stops and says so; Try again starts a fresh one", async () => {
  const w = await load(`printf '%s' '${DEVICE}'; sleep 600`, 400);
  await w.login.start(w.cx);
  expect(w.outcomes).toEqual(["failed"]);
  expect(w.login.failed()).toBe(true);
  expect(w.login.state).toBe("The login didn't finish in 5 minutes.");
  await until(() => w.alive() === "");
  // A second attempt kills nothing of its own and shows its code again.
  const again = w.login.start(w.cx);
  await until(() => w.login.shown);
  await w.login.cancel();
  await again;
  await until(() => w.alive() === "");
});

test("the browser link: --browser=false, the localhost link, and a stray login is killed first", async () => {
  const w = await load(`printf '%s' '${LINK}'; sleep 600`);
  const first = w.login.start(w.cx, "link");
  await until(() => w.login.shown);
  expect(await readFile(join(w.dir, "args"), "utf8")).toBe("login --browser=false\n");
  expect(w.login.shown.link).toContain("localhost%3A8976");
  // Switching to a code replaces it: the old wrangler is gone before the new one starts.
  const second = w.login.start(w.cx, "code");
  await first;
  await until(() => !/login --browser=false/.test(w.alive()) && w.alive().split("\n").filter((l) => l.startsWith(w.nap)).length === 1);
  await w.login.cancel();
  await second;
  expect(w.outcomes).toEqual(["cancelled"]);
  await until(() => w.alive() === "");
});

test("success and failure end the wait", async () => {
  const ok = await load(`printf '%s' '${DEVICE}'; echo Successfully logged in.`);
  await ok.login.start(ok.cx);
  expect(ok.outcomes).toEqual(["done"]);
  expect(ok.login.state).toBe("done");
  const bad = await load(`echo "✘ [ERROR] Timed out waiting for approval" >&2; exit 1`);
  await bad.login.start(bad.cx);
  expect(bad.outcomes).toEqual(["failed"]);
  expect(bad.login.state).toBe("The login didn't work: ✘ [ERROR] Timed out waiting for approval");
});

// The welcome's Cloudflare row: Cancel goes back to the button, a failure says Try again.
test("the welcome's Cloudflare row follows the login", async () => {
  const values: Record<string, unknown> = {
    div() {}, svg() {}, v_flex() {}, h_flex() {}, home: () => "/home/a",
    exec: async () => ({ code: 1, stdout: "", stderr: "" }),
    shared: () => null, setShared() {}, updates: () => ({}), window: () => ({ platform: "linux" }),
  };
  const body = setupSource.replace(/^import .*;\r?\n/gm, "").replace(/^export /gm, "");
  const { Setup, NEEDS } = new Function(...Object.keys(values), `${body}; return { Setup, NEEDS };`)(...Object.values(values));
  const s = new Setup(() => {});
  const cf = NEEDS.find((n: any) => n.id === "cloudflare");
  const calls: string[] = [];
  let resolve: (o: string) => void = () => {};
  s.login.start = async () => { calls.push("start"); s.login.state = "waiting"; return new Promise<string>((r) => { resolve = r; }); };
  const fixing = s.fix(cf, {});
  expect(calls).toEqual(["start"]);
  expect(s.status.cloudflare).toBe("fixing");
  await s.checkAll(); // a re-check leaves a waiting login alone
  expect(s.status.cloudflare).toBe("fixing");
  s.login.state = null;
  await s.loggedIn("cancelled");
  resolve("");
  await fixing;
  expect(s.status.cloudflare).toBe("missing");
});

// The check: whoami --json, else the text; why not, for Show details.
test("the welcome's Cloudflare check reads whoami's json and its older text", async () => {
  let reply = { code: 1, stdout: '{"loggedIn":false}\n', stderr: "" };
  const values: Record<string, unknown> = {
    div() {}, svg() {}, v_flex() {}, h_flex() {}, home: () => "/home/a", exec: async () => reply,
    shared: () => null, setShared() {}, updates: () => ({}), window: () => ({ platform: "linux" }),
  };
  const body = setupSource.replace(/^import .*;\r?\n/gm, "").replace(/^export /gm, "");
  const { whoami, NEEDS, Setup } = new Function(...Object.keys(values), `${body}; return { whoami, NEEDS, Setup };`)(...Object.values(values));
  const cf = NEEDS.find((n: any) => n.id === "cloudflare");
  expect(cf.check).toContain("whoami --json");
  const json = '{"loggedIn":true,"authType":"OAuth Token","email":"a@b.c","accounts":[{"name":"A\'s Account","id":"0123456789abcdef0123456789abcdef"}]}';
  expect(whoami(`npm warn exec something\n${json}\n`)).toMatchObject({ in: true, accounts: [{ id: "0123456789abcdef0123456789abcdef", name: "A's Account" }] });
  expect(whoami('{"loggedIn":false}\n').in).toBe(false);
  const text = "\x1b[2m ⛅️ wrangler 4.170.0\x1b[0m\nGetting User settings...\n👋 You are logged in with an OAuth Token, associated with the email a@b.c.\n│ Account Name │ Account ID │\n│ Team │ 0123456789abcdef0123456789abcdef │\n";
  expect(whoami(text)).toMatchObject({ in: true, accounts: [{ id: "0123456789abcdef0123456789abcdef", name: "Team" }] });
  const out = whoami(`${Array.from({ length: 20 }, (_, i) => `line ${i}`).join("\n")}\n\x1b[31mnpx: command not found\x1b[0m\n`);
  expect(out.in).toBe(false);
  expect(out.details.split("\n")).toHaveLength(15);
  expect(out.details.endsWith("npx: command not found")).toBe(true);
  expect(whoami("").details).toBe("(no output)");
  // Not logged in: missing, with the details kept, and no login started.
  const s = new Setup(() => {});
  let started = false;
  s.login.start = async () => { started = true; };
  await s.check(cf);
  expect(s.status.cloudflare).toBe("missing");
  expect(s.details).toBe('{"loggedIn":false}');
  expect(started).toBe(false);
  reply = { code: 0, stdout: `${json}\n`, stderr: "" };
  await s.check(cf);
  expect(s.status.cloudflare).toBe("ok");
  expect(s.details).toBeNull();
  expect(s.accounts).toHaveLength(1);
});
