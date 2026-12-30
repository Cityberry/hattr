import { appHome, notify, readTextFile, writeTextFile } from "herdr";

const path = () => `${appHome()}/settings.json`;

async function readSettings(file = path()) {
  const raw = await readTextFile(file);
  try {
    const person = raw ? JSON.parse(raw) : {};
    if (person && typeof person === "object" && !Array.isArray(person)) return { raw, person, broken: false };
  } catch {}
  return { raw, person: {}, broken: true };
}

// HATTR: with a yayla's scope (frame/settings/hattr.js), the file is that
// yayla's own settings (yaylas/<id>.json), laid over settings.json key by key.
async function readScoped(view) {
  const file = view.file?.() ?? path();
  if (file === path()) return { ...(await readSettings()), base: null };
  const [base, own] = await Promise.all([readSettings(), readSettings(file)]);
  return {
    raw: own.raw,
    own: own.person,
    base: base.person,
    person: { ...base.person, ...own.person },
    broken: base.broken || own.broken,
    file,
  };
}

export const store = {
  async load() {
    const revision = this.settingsRevision = (this.settingsRevision ?? 0) + 1;
    try {
      const { person, broken, base, own } = await readScoped(this);
      if (this.settingsRevision === revision) {
        Object.assign(this, { person: broken ? {} : person, broken, readError: null });
        this.base = base ?? {};
        this.own = base ? own ?? {} : {};
      }
    } catch (error) {
      if (this.settingsRevision === revision) this.readError = `Cannot read settings.json. ${error.message}`;
    }
  },

  change(edit, cx, control) {
    if (control) delete (this.settingsErrors ??= {})[control];
    cx.spawn(async (cx) => {
      const pending = (this.pendingSave ?? Promise.resolve()).then(() => this.save(edit));
      this.pendingSave = pending;
      const failed = await pending;
      if (this.pendingSave === pending) this.pendingSave = null;
      if (failed && control) this.settingsErrors[control] = [failed.title, failed.body].filter(Boolean).join(". ");
      else if (failed) notify({ ...failed, level: "error" });
      cx.notify();
    });
  },

  // Reapply the change to the latest text if another writer wins.
  async save(edit) {
    let error;
    for (let attempt = 0; attempt < 3; attempt++) {
      let raw, next, base, file;
      try {
        const state = await readScoped(this);
        if (state.broken) {
          await this.load();
          return { title: "settings.json has errors: fix it first" };
        }
        ({ raw, person: next, base, file } = state);
        edit(next);
      } catch (e) {
        return { title: "Cannot read settings.json", body: String(e?.message ?? e) };
      }
      // HATTR: a yayla keeps only what differs from All yaylas.
      const out = !base ? next : Object.fromEntries(Object.keys(next)
        .filter((k) => JSON.stringify(next[k]) !== JSON.stringify(base[k])).map((k) => [k, next[k]]));
      try {
        await writeTextFile(file ?? path(), JSON.stringify(out, null, 2) + "\n", raw);
        this.settingsRevision = (this.settingsRevision ?? 0) + 1;
        Object.assign(this, { person: next, broken: false, readError: null });
        if (base) Object.assign(this, { base, own: out });
        return null;
      } catch (e) {
        error = e;
      }
    }
    return { title: "Not saved to settings.json", body: String(error?.message ?? error) };
  },
};
