//! HATTR: Yayla — groups above spaces ("Project 1", "Personal", "Local").
//!
//! A yayla decides which spaces and machines this screen shows. It is app
//! state, never core state (core is a runtime, not a multiplexer).
//!
//! - The yayla list lives in the app home (`yayla.json`), per Mac.
//! - A space's yayla is its document field `rest.yayla`, so every screen and
//!   Herdr itself (which keeps unknown fields) agree on it.
//! - The "Herdr" yayla is always there (it can't be removed or renamed) and
//!   shows every space no other yayla shows, so nothing ever disappears from
//!   view. It raises no badge: it is where leftovers live.
//! - Machines stay connected whatever the yayla: the core owns connections,
//!   and background yaylas keep reporting agents.

use crate::model::Space;
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;
use std::hash::{BuildHasher, Hasher};
use std::path::{Path, PathBuf};

/// The space document field that names its yayla.
pub const SPACE_FIELD: &str = "yayla";
const VERSION: u32 = 1;
pub const MAX_YAYLAS: usize = 10;
pub const MAX_LABEL_CHARS: usize = 10;
const MAX_SHORT_CHARS: usize = 3;
/// The yayla that is always there: it shows what no other yayla shows.
pub const HERDR_ID: &str = "herdr";
const HERDR_LABEL: &str = "Herdr";
const HERDR_COLOR: &str = "#6b7280";
/// Strong colors that read under white letters in light and dark themes. A new
/// yayla takes the first one no other yayla uses, so switching changes color.
pub const PALETTE: &[&str] = &[
    "#3f74d9", "#c8653a", "#2f8f55", "#7461e0", "#c24f84", "#1b8a7e", "#b8902a", "#d9493f", "#4f8fa8", "#8a6d5a",
];

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Yayla {
    pub id: String,
    pub label: String,
    /// Up to three characters for the rail.
    pub short: String,
    /// Accent `#rrggbb`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    /// `lucide:<name>` (an icon shipped in mods/yayla/icons) or an emoji.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub icon: Option<String>,
    /// Whether spaces on this Mac show.
    #[serde(default = "yes")]
    pub local: bool,
    /// Machines (`hc machine ls` names) whose spaces show.
    #[serde(default)]
    pub machines: BTreeSet<String>,
    /// Spaces picked one by one (ids), from any machine: they show here and
    /// only here. Kept on this Mac, nothing is written to the machine.
    #[serde(default, skip_serializing_if = "BTreeSet::is_empty")]
    pub picked: BTreeSet<String>,
}

fn yes() -> bool {
    true
}

impl Yayla {
    fn new(label: &str) -> Yayla {
        Yayla {
            id: fresh_id(),
            label: label.trim().to_owned(),
            short: short_from_label(label),
            color: None,
            icon: None,
            // Starts empty: its spaces stay in Herdr until it turns some on.
            local: false,
            machines: BTreeSet::new(),
            picked: BTreeSet::new(),
        }
    }

    fn herdr() -> Yayla {
        Yayla {
            id: HERDR_ID.into(),
            label: HERDR_LABEL.into(),
            short: "H".into(),
            color: Some(HERDR_COLOR.into()),
            local: true,
            ..Yayla::new(HERDR_LABEL)
        }
    }

    pub fn is_herdr(&self) -> bool {
        self.id == HERDR_ID
    }

    pub fn shows_machine(&self, machine: Option<&str>) -> bool {
        match machine {
            None => self.local,
            Some(name) => self.machines.contains(name),
        }
    }

    fn check(&self) -> Result<(), String> {
        let label = self.label.trim();
        if label.is_empty()
            || label.chars().count() > MAX_LABEL_CHARS
            || label.chars().any(char::is_control)
        {
            return Err(format!(
                "a yayla name is 1 to {MAX_LABEL_CHARS} printable characters"
            ));
        }
        let short = self.short.chars().count();
        if short == 0 || short > MAX_SHORT_CHARS || self.short.chars().any(char::is_control) {
            return Err(format!(
                "a yayla short name is 1 to {MAX_SHORT_CHARS} printable characters"
            ));
        }
        if let Some(color) = &self.color {
            parse_color(color)?;
        }
        if let Some(icon) = &self.icon {
            check_icon(icon)?;
        }
        Ok(())
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Book {
    version: u32,
    current: String,
    default: String,
    yaylas: Vec<Yayla>,
    /// Machines this Mac has met. A new one joins the current yayla once;
    /// one someone took out of every yayla stays out.
    #[serde(default)]
    seen: BTreeSet<String>,
}

impl Book {
    /// First run: only the Herdr yayla, which shows everything, so the app
    /// looks exactly like Herdr until someone adds a second.
    pub fn initial<'a>(machines: impl IntoIterator<Item = &'a str>) -> Book {
        Book {
            version: VERSION,
            current: HERDR_ID.into(),
            default: HERDR_ID.into(),
            seen: machines.into_iter().map(str::to_owned).collect(),
            yaylas: vec![Yayla::herdr()],
        }
    }

    /// Books from before the Herdr yayla get it first. True if changed.
    pub fn ensure_herdr(&mut self) -> bool {
        let changed = self.get(HERDR_ID).is_none();
        if changed {
            self.yaylas.insert(0, Yayla::herdr());
        }
        if self.default != HERDR_ID {
            self.default = HERDR_ID.into();
            return true;
        }
        changed
    }

    /// Another yayla already has this name (any case).
    fn name_taken(&self, label: &str, except: Option<&str>) -> bool {
        let label = label.trim().to_lowercase();
        self.yaylas.iter().any(|y| Some(y.id.as_str()) != except && y.label.to_lowercase() == label)
    }

    pub fn yaylas(&self) -> &[Yayla] {
        &self.yaylas
    }

    pub fn current(&self) -> &Yayla {
        self.get(&self.current).unwrap_or(&self.yaylas[0])
    }

    pub fn current_index(&self) -> usize {
        self.index(&self.current).unwrap_or(0)
    }

    pub fn is_default(&self, id: &str) -> bool {
        self.default == id
    }

    pub fn get(&self, id: &str) -> Option<&Yayla> {
        self.yaylas.iter().find(|y| y.id == id)
    }

    fn get_mut(&mut self, id: &str) -> Result<&mut Yayla, String> {
        self.yaylas
            .iter_mut()
            .find(|y| y.id == id)
            .ok_or_else(|| format!("no yayla {id}"))
    }

    fn index(&self, id: &str) -> Option<usize> {
        self.yaylas.iter().position(|y| y.id == id)
    }

    // ---- switching ----

    pub fn select(&mut self, id: &str) -> bool {
        if self.get(id).is_none() || self.current == id {
            return false;
        }
        self.current = id.to_owned();
        true
    }

    /// 0-based (`yayla.select:1` is index 0).
    pub fn select_index(&mut self, index: usize) -> bool {
        match self.yaylas.get(index).map(|y| y.id.clone()) {
            Some(id) => self.select(&id),
            None => false,
        }
    }

    pub fn step(&mut self, delta: isize) -> bool {
        let n = self.yaylas.len() as isize;
        if n < 2 {
            return false;
        }
        self.select_index((self.current_index() as isize + delta).rem_euclid(n) as usize)
    }

    // ---- editing ----

    pub fn add(&mut self, label: &str) -> Result<String, String> {
        if self.yaylas.len() >= MAX_YAYLAS {
            return Err(format!("at most {MAX_YAYLAS} yaylas"));
        }
        if self.name_taken(label, None) {
            return Err(format!("there is already a yayla called {}", label.trim()));
        }
        let mut yayla = Yayla::new(label);
        yayla.color = Some(self.free_color());
        yayla.check()?;
        let id = yayla.id.clone();
        self.yaylas.push(yayla);
        Ok(id)
    }

    /// Spaces of a removed yayla fall back to the default one (their stale
    /// `rest.yayla` reads as unknown).
    /// The first palette color no yayla uses (cycling when all are taken).
    fn free_color(&self) -> String {
        let used: BTreeSet<&str> = self.yaylas.iter().filter_map(|y| y.color.as_deref()).collect();
        PALETTE.iter().find(|c| !used.contains(*c)).unwrap_or(&PALETTE[self.yaylas.len() % PALETTE.len()]).to_string()
    }

    /// Gives every yayla without a color one (books from before colors).
    pub fn fill_colors(&mut self) -> bool {
        let mut changed = false;
        for i in 0..self.yaylas.len() {
            if self.yaylas[i].color.is_none() {
                self.yaylas[i].color = Some(self.free_color());
                changed = true;
            }
        }
        changed
    }

    pub fn remove(&mut self, id: &str) -> Result<(), String> {
        let i = self.index(id).ok_or_else(|| format!("no yayla {id}"))?;
        // Never none: Herdr stays, and takes whatever the removed one showed.
        if id == HERDR_ID {
            return Err("the Herdr yayla can't be removed".into());
        }
        self.yaylas.remove(i);
        if self.current == id {
            self.current = self.default.clone();
        }
        Ok(())
    }

    pub fn edit(&mut self, id: &str, change: impl FnOnce(&mut Yayla)) -> Result<(), String> {
        let mut next = self.get(id).ok_or_else(|| format!("no yayla {id}"))?.clone();
        change(&mut next);
        let yayla = self.get(id).expect("checked above");
        if yayla.is_herdr() {
            // Only its look changes: it shows the leftovers, whatever it says.
            (next.label, next.short, next.local, next.machines) =
                (yayla.label.clone(), yayla.short.clone(), yayla.local, yayla.machines.clone());
        } else if self.name_taken(&next.label, Some(id)) {
            return Err(format!("there is already a yayla called {}", next.label.trim()));
        }
        let yayla = self.get_mut(id)?;
        next.id = yayla.id.clone();
        if let Some(c) = &mut next.color {
            *c = c.to_ascii_lowercase();
        }
        next.label = next.label.trim().to_owned();
        next.short = next.short.trim().to_owned();
        next.check()?;
        *yayla = next;
        Ok(())
    }

    pub fn set_machine(&mut self, id: &str, machine: &str, shown: bool) -> Result<(), String> {
        // Placed by hand: it isn't new any more, so connecting later doesn't
        // add it to the shown yayla again.
        if !machine.is_empty() {
            self.seen.insert(machine.to_owned());
        }
        self.edit(id, |y| {
            if shown {
                y.machines.insert(machine.to_owned());
            } else {
                y.machines.remove(machine);
            }
        })
    }

    /// A machine just added to the core shows in the current yayla.
    pub fn adopt_machine(&mut self, machine: &str) {
        let current = self.current.clone();
        self.seen.insert(machine.to_owned());
        let _ = self.set_machine(&current, machine, true);
    }

    /// The core's machines, as listed now: ones never met before join the
    /// current yayla. True if the book changed.
    pub fn observe_machines<'a>(&mut self, listed: impl IntoIterator<Item = &'a str>) -> bool {
        let fresh: Vec<String> = listed.into_iter().filter(|m| !m.is_empty() && !self.seen.contains(*m)).map(str::to_owned).collect();
        for machine in &fresh {
            self.adopt_machine(machine);
        }
        !fresh.is_empty()
    }

    /// Where to go when the shown space isn't in the current yayla: a yayla
    /// that shows it (following a click on an agent elsewhere), else None
    /// (pick a space of the current yayla).
    pub fn home_of(&self, space: &Space) -> Option<String> {
        if self.shows(space) {
            return None;
        }
        let id = self.yayla_of(space);
        (id != self.current && self.shows_in(self.get(id)?, space)).then(|| id.to_owned())
    }

    pub fn current_id(&self) -> &str {
        &self.current
    }

    /// The book for mods and `yayla.list`.
    pub fn to_json<'a>(&self, spaces: impl IntoIterator<Item = &'a Space>) -> serde_json::Value {
        let counts = self.counts(spaces);
        serde_json::Value::Array(
            self.yaylas
                .iter()
                .zip(counts)
                .enumerate()
                .map(|(i, (y, n))| {
                    serde_json::json!({
                        "id": y.id, "index": i + 1, "name": y.label, "short": y.short, "color": y.color, "icon": y.icon,
                        "local": y.local, "machines": y.machines, "picked": y.picked, "spaces": n,
                        "current": y.id == self.current, "default": y.id == self.default, "herdr": y.is_herdr(),
                    })
                })
                .collect(),
        )
    }

    /// Forget machines the core no longer lists. True if anything changed.
    /// (Used by the Herdr import, faz 3.5.)
    #[allow(dead_code)]
    pub fn prune_machines<'a>(&mut self, known: impl IntoIterator<Item = &'a str>) -> bool {
        let known: BTreeSet<&str> = known.into_iter().collect();
        let mut changed = false;
        for y in &mut self.yaylas {
            let before = y.machines.len();
            y.machines.retain(|m| known.contains(m.as_str()));
            changed |= y.machines.len() != before;
        }
        changed
    }

    // ---- spaces ----

    /// The yayla that picked this space, if one did.
    fn picked_by(&self, space: &Space) -> Option<&Yayla> {
        self.yaylas.iter().find(|y| y.picked.contains(&space.id))
    }

    /// Pick a space into a yayla (it leaves any other that picked it), or
    /// unpick it (it goes back to where its machine puts it).
    pub fn pick(&mut self, id: &str, space: &str, on: bool) -> Result<(), String> {
        self.get(id).ok_or_else(|| format!("no yayla {id}"))?;
        for y in &mut self.yaylas {
            if y.id == id && on {
                y.picked.insert(space.to_owned());
            } else {
                y.picked.remove(space);
            }
        }
        Ok(())
    }

    /// The yayla a space is tagged with, if that yayla exists and shows the
    /// space's machine (else the tag is ignored, so nothing disappears).
    fn tagged(&self, space: &Space) -> Option<&Yayla> {
        let id = space.rest.get(SPACE_FIELD)?.as_str()?;
        self.get(id).filter(|y| y.shows_machine(space.machine.as_deref()))
    }

    /// Whether a yayla shows a space. A picked or tagged space lives in its
    /// yayla. An untagged one (every space Herdr made) shows in every yayla
    /// that turns its machine on, and in Herdr when none does; so switching
    /// a machine on or off spreads its spaces without writing to it.
    pub fn shows_in(&self, y: &Yayla, space: &Space) -> bool {
        if let Some(p) = self.picked_by(space) {
            return p.id == y.id;
        }
        if let Some(t) = self.tagged(space) {
            return t.id == y.id;
        }
        let machine = space.machine.as_deref();
        if y.is_herdr() {
            return !self.yaylas.iter().any(|o| !o.is_herdr() && o.shows_machine(machine));
        }
        y.shows_machine(machine)
    }

    /// The yayla a space belongs to (for notifications and following): its
    /// tag, else the first yayla that shows it, else Herdr.
    pub fn yayla_of(&self, space: &Space) -> &str {
        if let Some(p) = self.picked_by(space) {
            return &p.id;
        }
        if let Some(t) = self.tagged(space) {
            return &t.id;
        }
        self.yaylas.iter().find(|y| self.shows_in(y, space)).map_or(&self.default, |y| &y.id)
    }

    /// Whether the current yayla shows this space.
    pub fn shows(&self, space: &Space) -> bool {
        self.get(&self.current).is_some_and(|y| self.shows_in(y, space))
    }

    /// Put a space in a yayla. The default yayla clears the tag, so spaces
    /// made there stay plain Herdr spaces.
    pub fn tag(&self, space: &mut Space, id: &str) {
        if self.is_default(id) || self.get(id).is_none() {
            space.rest.remove(SPACE_FIELD);
        } else {
            space
                .rest
                .insert(SPACE_FIELD.into(), serde_json::Value::String(id.to_owned()));
        }
    }

    /// A space just made on this screen joins the current yayla.
    pub fn adopt(&self, space: &mut Space) {
        self.tag(space, &self.current.clone());
    }

    /// How many spaces each yayla shows, in rail order (for badges/empty hints).
    pub fn counts<'a>(&self, spaces: impl IntoIterator<Item = &'a Space>) -> Vec<usize> {
        let mut counts = vec![0; self.yaylas.len()];
        for space in spaces {
            for (i, y) in self.yaylas.iter().enumerate() {
                counts[i] += usize::from(self.shows_in(y, space));
            }
        }
        counts
    }


    // ---- files ----

    fn check(&self) -> Result<(), String> {
        if self.get(HERDR_ID).is_none() || self.default != HERDR_ID {
            return Err("yayla.json has no Herdr yayla".into());
        }
        if self.version != VERSION {
            return Err(format!(
                "yayla.json version {} (this build reads {VERSION})",
                self.version
            ));
        }
        if self.yaylas.is_empty() || self.yaylas.len() > MAX_YAYLAS + 1 {
            return Err(format!("yayla.json holds 1 to {MAX_YAYLAS} yaylas"));
        }
        let mut ids = BTreeSet::new();
        for y in &self.yaylas {
            y.check()?;
            if !ids.insert(y.id.as_str()) {
                return Err(format!("yayla.json repeats {}", y.id));
            }
        }
        if !ids.contains(self.current.as_str()) || !ids.contains(self.default.as_str()) {
            return Err("yayla.json names a yayla it doesn't hold".into());
        }
        Ok(())
    }

    pub fn load() -> Result<Option<Book>, String> {
        load_from(&path())
    }

    pub fn save(&self) -> Result<(), String> {
        self.save_to(&path())
    }

    fn save_to(&self, path: &Path) -> Result<(), String> {
        self.check()?;
        let body = serde_json::to_vec_pretty(self).map_err(|e| e.to_string())?;
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir)
                .map_err(|e| format!("cannot make {}: {e}", dir.display()))?;
        }
        crate::persist::write_atomic(path, body)
            .map_err(|e| format!("cannot write {}: {e}", path.display()))
    }
}

fn load_from(path: &Path) -> Result<Option<Book>, String> {
    let text = match std::fs::read(path) {
        Ok(t) => t,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(format!("cannot read {}: {e}", path.display())),
    };
    let mut book: Book =
        serde_json::from_slice(&text).map_err(|e| format!("{}: {e}", path.display()))?;
    // Books from before the Herdr yayla: add it (it may make 11).
    let migrated = book.ensure_herdr();
    book.check()?;
    if migrated {
        let _ = book.save_to(path);
    }
    Ok(Some(book))
}

/// The saved book, or a fresh one. A damaged file is kept as
/// `yayla.json.broken` rather than overwritten.
pub fn load_or_new() -> Book {
    // Each yayla's own settings live in yaylas/<id>.json (settings.rs).
    let _ = std::fs::create_dir_all(crate::mods::app_dir().join("yaylas"));
    match Book::load() {
        Ok(Some(mut book)) => {
            if book.fill_colors() {
                let _ = book.save();
            }
            book
        }
        Ok(None) => Book::initial([]),
        Err(e) => {
            tracing::warn!("{e}; starting a fresh yayla.json, the old one is yayla.json.broken");
            let _ = std::fs::rename(path(), path().with_extension("json.broken"));
            Book::initial([])
        }
    }
}

pub fn path() -> PathBuf {
    crate::mods::app_dir().join("yayla.json")
}

fn fresh_id() -> String {
    let random = || {
        std::collections::hash_map::RandomState::new()
            .build_hasher()
            .finish()
    };
    format!("y{:016x}", random() ^ random().rotate_left(17))
}

fn short_from_label(label: &str) -> String {
    let words: Vec<&str> = label.split_whitespace().collect();
    let short: String = if words.len() >= 2 {
        words
            .iter()
            .filter_map(|w| w.chars().next())
            .take(2)
            .collect()
    } else {
        label.trim().chars().take(2).collect()
    };
    let short: String = short.to_uppercase().chars().take(MAX_SHORT_CHARS).collect();
    if short.is_empty() { "?".into() } else { short }
}

/// `lucide:<name>` with a plain file name, or a short emoji/text (1 to 8 chars).
pub fn check_icon(icon: &str) -> Result<(), String> {
    if let Some(name) = icon.strip_prefix("lucide:") {
        let plain = !name.is_empty() && name.len() <= 32 && name.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
        return if plain { Ok(()) } else { Err(format!("no icon {icon:?}")) };
    }
    let n = icon.chars().count();
    if n == 0 || n > 8 || icon.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return Err("a yayla icon is lucide:<name> or one emoji".into());
    }
    Ok(())
}

pub fn parse_color(color: &str) -> Result<(u8, u8, u8), String> {
    let hex = color
        .strip_prefix('#')
        .filter(|h| h.len() == 6 && h.bytes().all(|b| b.is_ascii_hexdigit()))
        .ok_or_else(|| format!("a yayla color looks like #rrggbb, not {color:?}"))?;
    let at = |i: usize| u8::from_str_radix(&hex[i..i + 2], 16).unwrap_or(0);
    Ok((at(0), at(2), at(4)))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn space(id: &str, machine: Option<&str>) -> Space {
        Space {
            id: id.into(),
            name: id.into(),
            folder: "/tmp".into(),
            machine: machine.map(str::to_owned),
            tabs: Vec::new(),
            active: None,
            rest: serde_json::Map::new(),
        }
    }

    #[test]
    fn first_run_looks_like_herdr() {
        let book = Book::initial(["box", "win1"]);
        assert_eq!(book.yaylas().len(), 1);
        assert_eq!(book.current().label, "Herdr");
        assert!(book.current().is_herdr() && book.is_default(HERDR_ID));
        assert!(book.shows(&space("a", None)));
        assert!(book.shows(&space("b", Some("win1"))));
        // Herdr shows every leftover, even from a machine never met.
        assert!(book.shows(&space("c", Some("unknown-machine"))));
    }

    #[test]
    fn spaces_made_in_a_yayla_stay_there() {
        let mut book = Book::initial([]);
        let p1 = book.add("Proje 1").unwrap();
        book.edit(&p1, |y| y.local = true).unwrap();
        book.select(&p1);
        let mut made = space("made", None);
        book.adopt(&mut made);
        let plain = space("plain", None);
        assert!(book.shows(&made) && book.shows(&plain));
        book.select(HERDR_ID);
        // Proje 1 shows this Mac: nothing local is left over for Herdr.
        assert!(!book.shows(&made) && !book.shows(&plain));
        book.edit(&p1, |y| y.local = false).unwrap();
        assert!(book.shows(&made) && book.shows(&plain));
    }

    #[test]
    fn the_default_yayla_leaves_spaces_untagged() {
        let book = Book::initial([]);
        let mut s = space("s", None);
        s.rest.insert(SPACE_FIELD.into(), "old".into());
        book.adopt(&mut s);
        assert!(!s.rest.contains_key(SPACE_FIELD));
    }

    #[test]
    fn removing_a_yayla_sends_its_spaces_home() {
        let mut book = Book::initial([]);
        let p1 = book.add("Proje 1").unwrap();
        let mut s = space("s", None);
        book.tag(&mut s, &p1);
        book.select(&p1);
        book.remove(&p1).unwrap();
        assert!(book.is_default(&book.current().id.clone()));
        assert!(book.shows(&s));
    }

    #[test]
    fn one_machine_in_two_yaylas_shows_each_its_own_spaces() {
        let mut book = Book::initial([]);
        let p1 = book.add("Proje 1").unwrap();
        let p2 = book.add("Proje 2").unwrap();
        book.set_machine(&p1, "win1", true).unwrap();
        book.set_machine(&p2, "win1", true).unwrap();
        let (mut a, mut b) = (space("a", Some("win1")), space("b", Some("win1")));
        book.tag(&mut a, &p1);
        book.tag(&mut b, &p2);
        book.select(&p1);
        assert!(book.shows(&a) && !book.shows(&b));
        book.select(&p2);
        assert!(book.shows(&b) && !book.shows(&a));
        assert_eq!(book.counts([&a, &b]), vec![0, 1, 1]);
    }

    #[test]
    fn machines_switched_on_spread_untagged_spaces() {
        let mut book = Book::initial(["abox", "dbox"]);
        let ana = book.add("Ana").unwrap();
        let a = book.add("abox").unwrap();
        let d = book.add("dbox").unwrap();
        book.edit(&ana, |y| y.local = true).unwrap();
        book.set_machine(&a, "abox", true).unwrap();
        let (local, on_a, on_d) = (space("l", None), space("x", Some("abox")), space("y", Some("dbox")));
        // Nobody shows dbox yet: Herdr keeps it.
        assert_eq!(book.counts([&local, &on_a, &on_d]), vec![1, 1, 1, 0]);
        book.set_machine(&d, "dbox", true).unwrap();
        assert_eq!(book.counts([&local, &on_a, &on_d]), vec![0, 1, 1, 1]);
        assert_eq!(book.yayla_of(&on_d), d.as_str());
        book.select(&d);
        assert!(book.shows(&on_d) && !book.shows(&on_a) && !book.shows(&local));
        assert_eq!(book.home_of(&on_a).as_deref(), Some(a.as_str()));
    }

    #[test]
    fn stepping_wraps_and_index_selects() {
        let mut book = Book::initial([]);
        book.add("B").unwrap();
        book.add("C").unwrap();
        assert!(book.step(-1));
        assert_eq!(book.current().label, "C");
        assert!(book.step(1));
        assert_eq!(book.current().label, "Herdr");
        assert!(book.select_index(1));
        assert_eq!(book.current().label, "B");
        assert!(!book.select_index(9));
    }

    #[test]
    fn edits_are_checked() {
        let mut book = Book::initial([]);
        let id = book.add("Proje").unwrap();
        book.edit(&id, |y| y.color = Some("#1E90FF".into())).unwrap();
        assert_eq!(book.get(&id).unwrap().color.as_deref(), Some("#1e90ff"));
        assert!(book.edit(&id, |y| y.color = Some("blue".into())).is_err());
        assert!(book.edit(&id, |y| y.short = "UZUN".into()).is_err());
        assert!(book.edit(&id, |y| y.label = "  ".into()).is_err());
        assert!(book.edit(&id, |y| y.id = "hijack".into()).is_ok());
        assert!(book.get(&id).is_some());
        assert_eq!(short_from_label("Proje 1"), "P1");
    }

    #[test]
    fn names_are_unique() {
        let mut book = Book::initial([]);
        let id = book.add("Proje").unwrap();
        assert!(book.add("proje ").is_err());
        assert!(book.add("herdr").is_err());
        let other = book.add("Diğer").unwrap();
        assert!(book.edit(&other, |y| y.label = "PROJE".into()).is_err());
        assert!(book.edit(&id, |y| y.label = "Proje".into()).is_ok(), "its own name");
    }

    #[test]
    fn herdr_stays_and_only_its_look_changes() {
        let mut book = Book::initial(["abox"]);
        assert!(book.remove(HERDR_ID).is_err());
        book.edit(HERDR_ID, |y| {
            y.label = "Other".into();
            y.local = false;
            y.icon = Some("🐑".into());
        })
        .unwrap();
        let h = book.get(HERDR_ID).unwrap();
        assert_eq!((h.label.as_str(), h.local, h.icon.as_deref()), ("Herdr", true, Some("🐑")));
        let p = book.add("Proje").unwrap();
        book.remove(&p).unwrap();
        assert_eq!(book.yaylas().len(), 1);
    }

    #[test]
    fn old_books_get_herdr_first() {
        let mut book = Book::initial([]);
        let ana = book.add("Ana").unwrap();
        book.yaylas.retain(|y| !y.is_herdr());
        book.default = ana.clone();
        book.current = ana.clone();
        assert!(book.ensure_herdr());
        assert_eq!(book.yaylas()[0].id, HERDR_ID);
        assert!(book.is_default(HERDR_ID) && book.current_id() == ana);
        assert!(!book.ensure_herdr());
    }

    #[test]
    fn machines_follow_the_core() {
        let mut book = Book::initial(["keep", "gone"]);
        let p = book.add("Proje").unwrap();
        book.select(&p);
        book.adopt_machine("new");
        book.set_machine(&p, "gone", true).unwrap();
        assert!(book.prune_machines(["keep", "new"]));
        assert_eq!(book.current().machines, ["new".to_owned()].into());
    }

    #[test]
    fn new_machines_join_once_and_hidden_ones_stay_hidden() {
        let mut book = Book::initial([]);
        let p = book.add("Proje").unwrap();
        book.select(&p);
        assert!(book.observe_machines(["", "win1"]));
        assert!(book.current().machines.contains("win1"));
        book.set_machine(&p, "win1", false).unwrap();
        assert!(!book.observe_machines(["win1"]));
        assert!(!book.current().machines.contains("win1"));
    }

    #[test]
    fn showing_a_space_elsewhere_follows_it_home() {
        let mut book = Book::initial([]);
        let ana = book.current().id.clone();
        let p1 = book.add("Proje 1").unwrap();
        book.edit(&p1, |y| y.local = true).unwrap();
        let mut s = space("s", None);
        book.tag(&mut s, &p1);
        assert_eq!(book.home_of(&s).as_deref(), Some(p1.as_str()));
        book.edit(&p1, |y| y.local = false).unwrap();
        assert_eq!(book.home_of(&s), None);
        book.select(&p1);
        assert_eq!(book.home_of(&space("plain", None)).as_deref(), Some(ana.as_str()));
        // p1 no longer shows local spaces, so its tag is ignored: s is Herdr's.
        let list = book.to_json([&s]);
        assert_eq!((list[0]["spaces"].clone(), list[1]["spaces"].clone()), (serde_json::json!(1), serde_json::json!(0)));
        assert_eq!(list[1]["name"], "Proje 1");
        assert_eq!(list[1]["current"], true);
    }

    #[test]
    fn every_yayla_gets_its_own_color() {
        let mut book = Book::initial([]);
        let ids: Vec<String> = (0..3).map(|i| book.add(&format!("Y{i}")).unwrap()).collect();
        let colors: BTreeSet<String> = book.yaylas().iter().map(|y| y.color.clone().unwrap()).collect();
        assert_eq!(colors.len(), 4, "Herdr's gray and three of the palette");
        book.edit(&ids[0], |y| y.color = None).unwrap();
        assert!(book.fill_colors());
        assert!(book.yaylas().iter().all(|y| y.color.is_some()));
        while book.yaylas().len() < MAX_YAYLAS {
            book.add(&format!("more{}", book.yaylas().len())).unwrap();
        }
        assert!(book.add("one more").is_err());
        let colors: BTreeSet<String> = book.yaylas().iter().map(|y| y.color.clone().unwrap()).collect();
        assert_eq!(colors.len(), MAX_YAYLAS, "ten yaylas (Herdr's gray and nine), ten colors");
    }

    #[test]
    fn names_and_icons_have_limits() {
        let mut book = Book::initial([]);
        assert!(book.add("Tam10Harf!").is_ok());
        assert!(book.add("OnBirHarfli").is_err());
        let id = book.current().id.clone();
        for ok in ["lucide:rocket", "🚀", "🧑‍💻"] {
            assert!(book.edit(&id, |y| y.icon = Some(ok.into())).is_ok(), "{ok}");
        }
        for bad in ["lucide:../x", "lucide:", "two words", "123456789"] {
            assert!(book.edit(&id, |y| y.icon = Some(bad.into())).is_err(), "{bad}");
        }
    }

    #[test]
    fn file_roundtrips_and_refuses_damage() {
        let dir = std::env::temp_dir().join(format!("hattr-yayla-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let file = dir.join("yayla.json");
        assert_eq!(load_from(&file).unwrap(), None);
        let mut book = Book::initial(["box"]);
        book.add("Kişisel").unwrap();
        book.save_to(&file).unwrap();
        assert_eq!(load_from(&file).unwrap(), Some(book));
        std::fs::write(
            &file,
            br#"{"version":9,"current":"x","default":"x","yaylas":[]}"#,
        )
        .unwrap();
        assert!(load_from(&file).is_err());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn picked_spaces_come_from_any_machine_and_show_only_there() {
        let mut book = Book::initial(["s02"]);
        let ana = book.current().id.clone();
        let p = book.add("Proje").unwrap();
        let (mac, s1, s2) = (space("m", None), space("a", Some("s02")), space("b", Some("s02")));
        book.pick(&p, &mac.id, true).unwrap();
        book.pick(&p, &s1.id, true).unwrap();
        // Proje turns on neither this Mac nor s02, yet shows its picks.
        assert_eq!(book.counts([&mac, &s1, &s2]), vec![1, 2]);
        book.select(&p);
        assert!(book.shows(&mac) && book.shows(&s1) && !book.shows(&s2));
        // Picking elsewhere moves it; unpicking sends it back.
        book.pick(&ana, &s1.id, true).unwrap();
        assert_eq!(book.yayla_of(&s1), ana.as_str());
        book.pick(&ana, &s1.id, false).unwrap();
        assert_eq!(book.counts([&mac, &s1, &s2]), vec![2, 1]);
    }
}
