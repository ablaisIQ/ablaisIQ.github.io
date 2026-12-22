#!/usr/bin/env python3
"""The TheSQuaD web site: content/ + theme/  ->  public/

    python squad.py serve                 preview at http://localhost:8000, rebuilt as you edit
    python squad.py build                 write the finished site to public/
    python squad.py add <DOI or arXiv>    add a paper, or turn a preprint into its published version
    python squad.py new news "Title"      start a news item
    python squad.py new person "Name"     start a page for a new member
    python squad.py check                 list missing translations, photos and published preprints
"""
import argparse, datetime, difflib, functools, hashlib, html, http.server, json, os, re, shutil
import sys, threading, time, unicodedata, urllib.error, urllib.parse, urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

try:
    import jinja2, yaml
    from markdown_it import MarkdownIt
    from PIL import Image, ImageOps
except ImportError as e:
    sys.exit(f"Missing package: {e.name}. Run:  python -m pip install -r requirements.txt")

ROOT = Path(__file__).resolve().parent
CONTENT, THEME, OUT = ROOT / "content", ROOT / "theme", ROOT / "public"
BIB = CONTENT / "publications.bib"
LANGS = ("fr", "en")
MONTHS = {
    "fr": "janvier février mars avril mai juin juillet août septembre octobre novembre décembre".split(),
    "en": "January February March April May June July August September October November December".split(),
}


class Problem(Exception):
    """A mistake in a content file, reported in plain words."""


# ---------------------------------------------------------------- text helpers

def plain(s):
    """Lower-case letters without accents, to compare names and titles."""
    s = s.replace("ø", "o").replace("Ø", "O").replace("ł", "l").replace("ß", "ss")
    s = "".join(c for c in unicodedata.normalize("NFKD", s) if not unicodedata.combining(c))
    return " ".join(re.sub(r"[^a-z0-9]+", " ", s.lower()).split())


def slugify(s):
    return plain(s).replace(" ", "-")


def french_spaces(s):
    """Non-breaking spaces where French typography wants them."""
    s = re.sub(r"(?<=\S) (?=[:»%])", "\u00a0", s)
    return re.sub(r"« ", "«\u00a0", s)


# ---------------------------------------------------------------- content files

def load_yaml(text, name):
    # A colon inside a title ("Rejoignez-nous : trois postes") is legal here: quote it for YAML.
    # So are commas and question marks inside {fr: …, en: …}.
    def quote(s):
        return s if s[:1] in "\"'[{" else json.dumps(s, ensure_ascii=False)
    pair = re.compile(r"\{\s*fr:\s*(.+?),\s*en:\s*(.+?)\s*(\}|,\s*\w+:\s)")
    fixed = []
    for line in text.split("\n"):
        line = pair.sub(lambda m: f"{{fr: {quote(m[1])}, en: {quote(m[2])}{m[3]}", line)
        m = re.match(r"^(\s*(?:- )?[\w-]+: +)([^\s\"'\[{|>&*#].*)$", line)
        if m and (re.search(r":\s", m[2]) or m[2].endswith(":")):
            line = m[1] + json.dumps(m[2].rstrip(), ensure_ascii=False)
        fixed.append(line)
    try:
        return yaml.safe_load("\n".join(fixed)) or {}
    except yaml.YAMLError as e:
        mark = getattr(e, "problem_mark", None)
        where = f", line {mark.line + 1}" if mark else ""
        raise Problem(f"{name}{where}: {getattr(e, 'problem', e)}")


def read_yaml(name):
    return load_yaml((CONTENT / name).read_text("utf-8"), f"content/{name}")


def read_page(path):
    """A .md file: settings between --- lines, then '=== fr ===' and '=== en ===' halves."""
    text, name = path.read_text("utf-8"), path.relative_to(ROOT)
    m = re.match(r"---\n(.*?)\n---\n?(.*)$", text, re.S)
    if not m:
        raise Problem(f"{name}: the file must start with settings between two lines of ---")
    page, body = load_yaml(m[1], name), {}
    parts = re.split(r"^=== *(\w+) *===\s*$", m[2], flags=re.M)
    for lang, chunk in zip(parts[1::2], parts[2::2]):
        if lang not in LANGS:
            raise Problem(f"{name}: unknown language '=== {lang} ==='")
        body[lang] = chunk.strip()
    page.update(body={l: body.get(l, "") for l in LANGS}, id=path.stem, source=str(name), path=path)
    return page


def beside(path):
    """The picture that has the same name as a content file."""
    return next((path.with_suffix(x) for x in (".jpg", ".jpeg", ".png", ".webp") if path.with_suffix(x).exists()), None)


# ---------------------------------------------------------------- bibliography

ACCENTS = {"'": "\u0301", "`": "\u0300", "^": "\u0302", '"': "\u0308", "~": "\u0303", "c": "\u0327",
           "v": "\u030c", "=": "\u0304", ".": "\u0307", "u": "\u0306", "H": "\u030b", "k": "\u0328", "r": "\u030a"}
LETTERS = {r"\o": "ø", r"\O": "Ø", r"\ss": "ß", r"\l": "ł", r"\L": "Ł", r"\ae": "æ", r"\AE": "Æ",
           r"\aa": "å", r"\AA": "Å", r"\i": "i", r"\j": "j", r"\&": "&", r"\%": "%", r"\_": "_"}


def untex(s):
    s = re.sub(r"\\([`'^\"~=.]|[cvuHkr](?=[\s{]))\s*\{?\s*(\\?[A-Za-z])\}?",
               lambda m: unicodedata.normalize("NFC", m[2].strip("\\") + ACCENTS[m[1]]), s)
    s = re.sub(r"\\(?:o|O|ss|l|L|ae|AE|aa|AA|i|j)(?![A-Za-z])|\\[&%_]", lambda m: LETTERS[m[0]], s)
    s = re.sub(r"[{}]", "", s).replace("---", "—").replace("--", "–").replace("~", "\u00a0")
    return re.sub(r"\s+", " ", s).strip()


def split_bib(text):
    """[(entry type, key, raw text)] for every entry, whatever program wrote the file."""
    out = []
    for m in re.finditer(r"^[ \t]*@(\w+)\s*\{\s*([^,\s]+)\s*,", text, re.M):
        if m[1].lower() in ("comment", "string", "preamble"):
            continue
        depth, i = 1, text.index("{", m.start()) + 1
        while depth and i < len(text):
            depth += {"{": 1, "}": -1}.get(text[i], 0) if text[i - 1] != "\\" else 0
            i += 1
        if depth:
            raise Problem(f"publications.bib: the entry {m[2]} has an opening brace that is never closed")
        out.append((m[1].lower(), m[2], text[m.start():i].strip()))
    return out


def bib_fields(raw):
    fields, i = {}, raw.index(",") + 1
    while True:
        m = re.compile(r"[\s,]*([\w-]+)\s*=\s*").match(raw, i)
        if not m:
            return fields
        i = m.end()
        if raw[i] == "{":
            depth, j = 1, i + 1
            while depth:
                depth += {"{": 1, "}": -1}.get(raw[j], 0) if raw[j - 1] != "\\" else 0
                j += 1
            value = raw[i + 1:j - 1]
        elif raw[i] == '"':
            j = raw.index('"', i + 1) + 1
            value = raw[i + 1:j - 1]
        else:
            j = re.compile(r"[^,}\s]+").match(raw, i).end()
            value = raw[i:j]
        fields[m[1].lower()], i = value, j


def read_bib():
    papers, seen = [], {}
    for kind, key, raw in split_bib(BIB.read_text("utf-8")):
        f = bib_fields(raw)
        if key in seen:
            raise Problem(f"publications.bib: the key {key} is used twice")
        for need in ("title", "author", "year"):
            if not f.get(need):
                raise Problem(f"publications.bib: {key} has no {need}")
        seen[key] = p = {k: untex(v) for k, v in f.items() if k not in ("author", "doi", "url", "eprint")}
        authors = []
        for a in re.split(r"\s+and\s+", f["author"].strip()):
            a = untex(a)
            family, _, given = a.partition(",") if "," in a else (a.split(" ")[-1], "", " ".join(a.split(" ")[:-1]))
            given = given.strip()
            initials = re.sub(r"([^\W\d_])[^\W\d_]+\.?", r"\1.", given)
            initials = re.sub(r"\.(?=[^\W\d_])", ". ", re.sub(r"(?<![.\w])([^\W\d_])(?=\s|$)", r"\1.", initials))
            authors.append({"family": family.strip(), "given": given, "initials": initials, "person": None})
        doi = re.sub(r"^https?://(dx\.)?doi\.org/", "", f.get("doi", "").strip())
        eprint = re.sub(r"^(arxiv:)|v\d+$", "", f.get("eprint", "").strip(), flags=re.I)
        p.update(key=key, kind=kind, raw=raw, authors=authors, doi=doi, eprint=eprint, year=int(p["year"][:4]),
                 url=f.get("url") or (f"https://doi.org/{doi}" if doi else f"https://arxiv.org/abs/{eprint}" if eprint else ""),
                 preprint=not (p.get("journal") or p.get("booktitle")))
        papers.append(p)
    papers.sort(key=lambda p: -p["year"])  # stable: within a year, the order of the file
    return papers


def fetch(url, accept="application/json"):
    req = urllib.request.Request(url, headers={"User-Agent": "squad-site/1.0", "Accept": accept})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read().decode("utf-8")


ATOM = {"a": "http://www.w3.org/2005/Atom", "x": "http://arxiv.org/schemas/atom"}


def arxiv(**query):
    root = ET.fromstring(fetch("https://export.arxiv.org/api/query?" + urllib.parse.urlencode(query), "*/*"))
    out = []
    for e in root.findall("a:entry", ATOM):
        get = lambda t: re.sub(r"\s+", " ", (e.findtext(t, "", ATOM) or "")).strip()
        out.append({"title": get("a:title"), "year": get("a:published")[:4], "doi": get("x:doi"),
                    "eprint": re.sub(r"v\d+$", "", get("a:id").split("/abs/")[-1]),
                    "authors": [a.findtext("a:name", "", ATOM) for a in e.findall("a:author", ATOM)]})
    return out


def same_title(a, b):
    return difflib.SequenceMatcher(None, plain(a), plain(b)).ratio() > 0.9


def add_paper(ref):
    ref = urllib.parse.unquote(ref.strip())
    ax = re.search(r"(?:arxiv\.org/(?:abs|pdf)/|arxiv[:.]\s*|^)(\d{4}\.\d{4,5}|[a-z-]+/\d{7})(?:v\d+)?", ref, re.I)
    doi = re.search(r"10\.\d{4,9}/\S+", ref)
    entry = {}
    if ax:
        found = arxiv(id_list=ax[1])
        if not found or not found[0]["title"]:
            raise Problem(f"arXiv does not know {ax[1]}")
        a = found[0]
        if a["doi"]:
            print(f"This preprint is published: using {a['doi']}")
            doi, entry["eprint"] = re.match(r".*", a["doi"]), a["eprint"]
        else:
            names = [n.rsplit(" ", 1) for n in a["authors"]]
            entry = {"title": a["title"], "author": " and ".join(f"{n[-1]}, {n[0]}" if len(n) > 1 else n[0] for n in names),
                     "year": a["year"], "eprint": a["eprint"]}
    elif not doi:
        raise Problem(f"'{ref}' is neither a DOI (10.…) nor an arXiv number (2401.01234)")
    if doi:
        try:
            m = json.loads(fetch("https://api.crossref.org/works/" + urllib.parse.quote(doi[0], safe="")))["message"]
        except urllib.error.HTTPError as e:
            raise Problem(f"Crossref does not know the DOI {doi[0]} (error {e.code})")
        clean = lambda s: re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", s))).strip()
        full, short = (clean((m.get(k) or [""])[0]) for k in ("container-title", "short-container-title"))
        date = next((m[k]["date-parts"][0] for k in ("published", "published-print", "issued") if m.get(k)), [""])
        entry.update(title=clean((m.get("title") or [""])[0]),
                     author=" and ".join(f"{a['family']}, {a.get('given', '')}".rstrip(", ") for a in m.get("author", []) if a.get("family")),
                     journal=short if "." in short else full, volume=m.get("volume", ""),
                     pages=(m.get("article-number") or m.get("page") or "").replace("-", "--"), year=str(date[0]), doi=doi[0])
        if "<" in (m.get("title") or [""])[0]:
            print("Note: the title contains formulas; please check it in the file.")

    text = BIB.read_text("utf-8")
    old = None
    for p in read_bib():
        if (entry.get("doi") and p["doi"].lower() == entry["doi"].lower()) or \
           (not p["preprint"] and entry.get("eprint") and p["eprint"] == entry["eprint"]):
            print(f"Already in the bibliography: {p['key']}")
            return
        if p["preprint"] and (same_title(p["title"], entry["title"]) or p["eprint"] == entry.get("eprint", "-")):
            if not entry.get("doi"):
                print(f"Already in the bibliography: {p['key']}")
                return
            old = p
    if entry.get("doi") and not entry.get("eprint"):
        if old:
            entry["eprint"] = old["eprint"]
        else:
            try:
                hits = arxiv(search_query=f'ti:"{plain(entry["title"])}"', max_results=3)
                entry["eprint"] = next((h["eprint"] for h in hits if same_title(h["title"], entry["title"])), "")
            except OSError:
                pass
    if old:
        key = old["key"]  # keep the key, so links to the preprint still work
    else:
        words = [w for w in plain(entry["title"]).split() if w not in "a an the of in on for with and to from by using via".split()]
        family = re.sub(r"[^A-Za-z]", "", "".join(w.capitalize() if w.islower() else w for w in
                        unicodedata.normalize("NFKD", entry["author"].split(",")[0].replace("ø", "o")).encode("ascii", "ignore").decode().split()))
        key, taken = f"{family}{entry['year']}{words[0] if words else ''}", {k for _, k, _ in split_bib(text)}
        while key in taken:
            key += "b"
    lines = [f"  {k:<8} = {{{entry[k]}}}," for k in ("title", "author", "journal", "volume", "pages", "year", "doi", "eprint") if entry.get(k)]
    raw = f"@{'article' if entry.get('journal') else 'misc'}{{{key},\n" + "\n".join(lines) + "\n}"
    if old:
        text = text.replace(old["raw"] + "\n\n", "", 1).replace(old["raw"], "", 1)
    first = re.search(r"^@", text, re.M)
    at = first.start() if first else len(text)
    BIB.write_text(text[:at] + raw + "\n\n" + text[at:], "utf-8")
    print(("Updated preprint" if old else "Added") + f" {key}\n\n{raw}")


# ---------------------------------------------------------------- the site

class Site:
    def __init__(self):
        self.warnings, self.pages = [], []
        self.cfg, self.words = read_yaml("site.yml"), read_yaml("words.yml")
        self.figures, self.papers = read_yaml("figures.yml"), read_bib()
        self.bib = {p["key"]: p for p in self.papers}
        self.load_people()
        self.research = [read_page(f) for f in sorted((CONTENT / "research").glob("*.md"))]
        self.news = sorted((read_page(f) for f in (CONTENT / "news").glob("*.md")), key=lambda n: (str(n.get("date")), n["id"]), reverse=True)
        for n in self.news:
            if not isinstance(n.get("date"), datetime.date):
                raise Problem(f"{n['source']}: write the date as 2026-01-31")
            n["image"] = beside(n["path"])
            n["slug"] = {l: (n.get("slug") or {}).get(l) or slugify(self.pick(n["title"], l, n["source"])) for l in LANGS}
        self.text = {f.stem: read_page(f) for f in (CONTENT / "pages").glob("*.md")}
        self.env = jinja2.Environment(loader=jinja2.FileSystemLoader(THEME / "templates"), autoescape=True,
                                      trim_blocks=True, lstrip_blocks=True, undefined=jinja2.StrictUndefined)
        self.md = MarkdownIt("commonmark", {"html": True, "typographer": False})
        self.stamp = hashlib.md5(b"".join(f.read_bytes() for f in sorted((THEME / "static").rglob("*")) if f.is_file())).hexdigest()[:8]

    def warn(self, msg):
        if msg not in self.warnings:
            self.warnings.append(msg)

    def pick(self, value, lang, where=""):
        """The text in this language, or in the other one (with a warning) if it is not translated yet."""
        if not isinstance(value, dict):
            return value
        if value.get(lang):
            return value[lang]
        other = value.get("en" if lang == "fr" else "fr")
        if other:
            self.warn(f"not translated to {'French' if lang == 'fr' else 'English'}: {where or str(other)[:60]}")
        return other or ""

    # people ------------------------------------------------------------
    def load_people(self):
        self.people, self.alumni = [], {g: [] for g in self.cfg["alumni_groups"]}
        order = list(self.cfg["roles"])
        for f in sorted((CONTENT / "people").glob("*.md")):
            if f.stem.startswith("_"):
                continue
            p = read_page(f)
            if p.get("role") not in order:
                raise Problem(f"{p['source']}: role must be one of {', '.join(order)}")
            p.update(photo=beside(f), papers=[], page=True, alumni=p.get("alumni"), links=p.get("links") or {})
            if p["alumni"]:
                if p["alumni"] not in self.alumni:
                    raise Problem(f"{p['source']}: alumni must be one of {', '.join(self.alumni)}")
                self.alumni[p["alumni"]].append(p)
            else:
                self.people.append(p)
        self.people.sort(key=lambda p: (order.index(p["role"]), plain(p["name"].split()[-1])))
        for group, members in read_yaml("alumni.yml").items():
            if group not in self.alumni:
                raise Problem(f"alumni.yml: unknown group '{group}'")
            for p in members or []:
                self.alumni[group].append({**p, "id": slugify(p["name"]), "papers": [], "page": False, "source": f"alumni.yml, {p['name']}"})
        everyone = self.people + [p for g in self.alumni.values() for p in g]
        lookup = {}
        for p in everyone:
            words = plain(p["name"]).split()
            names = [plain(p["author"])] if p.get("author") else [" ".join(words[i:]) for i in range(1, len(words))]
            for n in names:
                lookup.setdefault((n, words[0][0]), p)
        for paper in self.papers:
            for a in paper["authors"]:
                who = lookup.get((plain(a["family"]), plain(a["given"])[:1]))
                if who and paper not in who["papers"]:
                    a["person"] = who
                    who["papers"].append(paper)

    # pictures ----------------------------------------------------------
    @functools.lru_cache(None)
    def picture(self, path, width, square=False):
        """A copy resized for the web. Any photo straight from a camera or a phone will do."""
        path = Path(path)
        if not path.is_absolute():
            path = CONTENT / "images" / path
        if not path.exists():
            raise Problem(f"picture not found: {path.relative_to(ROOT)}")
        name = f"{path.stem}-{hashlib.md5(path.read_bytes()).hexdigest()[:6]}-{width}{'s' if square else ''}.webp"
        dest = OUT / "img" / name
        if not dest.exists():
            dest.parent.mkdir(parents=True, exist_ok=True)
            im = ImageOps.exif_transpose(Image.open(path))
            im = im.convert("RGBA" if im.mode in ("RGBA", "LA", "P") else "RGB")
            if square:
                im = ImageOps.fit(im, (width, width), Image.LANCZOS, centering=(0.5, 0.35))
            elif im.width > width:
                im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
            im.save(dest, quality=84, method=4)
        with Image.open(dest) as im:
            size = im.size
        self.used.add(name)
        return {"src": "img/" + name, "w": size[0], "h": size[1]}

    # pages -------------------------------------------------------------
    def path_of(self, page, lang):
        if page == "home":
            return f"{lang}/"
        if page in self.cfg["menu"]:
            return f"{lang}/{self.cfg['menu'][page]['slug'][lang]}/"
        kind, _, id_ = page.partition(":")
        if kind == "person":
            return f"{self.path_of('group', lang)}{id_}/"
        if kind == "news":
            n = next(n for n in self.news if n["id"] == id_)
            return f"{lang}/{n['date']:%Y/%m/%d}/{n['slug'][lang]}/"
        raise KeyError(page)

    def markdown(self, text, lang, up, where=""):
        def link(href):
            if href.startswith("@"):
                if href[1:] not in self.bib:
                    raise Problem(f"{where}: no paper called {href[1:]} in publications.bib")
                return up + self.path_of("publications", lang) + "#" + href[1:]
            if href.startswith("#"):
                if href[1:] in self.cfg["menu"]:
                    return up + self.path_of(href[1:], lang)
                if any(p["id"] == href[1:] and p["page"] for p in self.people + sum(self.alumni.values(), [])):
                    return up + self.path_of("person:" + href[1:], lang)
                self.warn(f"{where}: the link {href} leads nowhere")
            return href
        tokens = self.md.parse(french_spaces(text) if lang == "fr" else text)
        for t in tokens:
            for c in t.children or []:
                if c.type == "link_open":
                    paper = self.bib.get(c.attrGet("href")[1:])
                    if paper and c.attrGet("href")[0] == "@":
                        c.attrSet("title", f"{paper['title']} ({paper['year']})")
                        c.attrSet("class", "cite")
                    c.attrSet("href", link(c.attrGet("href")))
        return jinja2.utils.markupsafe.Markup(self.md.renderer.render(tokens, self.md.options, {}))

    def render(self, page, template, title=None, **data):
        """Write one page in both languages."""
        for lang in LANGS:
            path = self.path_of(page, lang)
            up = "../" * path.count("/")
            tr = lambda v, where="": (lambda s: french_spaces(s) if lang == "fr" and isinstance(s, str) else s)(self.pick(v, lang, where))
            ctx = dict(
                site=self, cfg=self.cfg, lang=lang, other="en" if lang == "fr" else "fr", up=up, page=page, path=path, stamp=self.stamp,
                tr=tr, title=tr(title) if title else None, today=datetime.date.today(),
                w=lambda key: jinja2.utils.markupsafe.Markup(tr(self.words[key], f"words.yml, {key}")),
                url=lambda p, l=lang: up + self.path_of(p, l),
                md=lambda text, where="": self.markdown(text, lang, up, where),
                body=lambda doc: self.markdown(self.pick(doc["body"], lang, doc["source"]), lang, up, doc["source"]),
                pic=lambda p, width, square=False: (lambda d: {**d, "src": up + d["src"]})(self.picture(str(p), width, square)),
                role=lambda p: self.role(p, lang),
                date=lambda d: f"{'1er' if d.day == 1 and lang == 'fr' else d.day} {MONTHS[lang][d.month - 1]} {d.year}",
                figure=self.figures.get, **data)
            self.write(path + "index.html", self.env.get_template(template).render(ctx))
            self.pages.append((page, lang, path))

    def role(self, p, lang):
        r = self.cfg["roles"][p["role"]]
        return r["fr"][1 if p.get("feminine") else 0] if lang == "fr" else r["en"]

    def write(self, path, text):
        f = OUT / path
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_text(text, "utf-8")

    def build(self):
        self.used = set()
        OUT.mkdir(exist_ok=True)
        for old in OUT.iterdir():
            if old.name != "img":
                shutil.rmtree(old) if old.is_dir() else old.unlink()
        shutil.copytree(THEME / "static", OUT / "static", ignore=shutil.ignore_patterns(".*"))
        shutil.copy(BIB, OUT / "publications.bib")

        menu = self.cfg["menu"]
        self.render("home", "home.html")
        self.render("research", "research.html", menu["research"])
        counts = {y: 0 for y in range(self.papers[-1]["year"], self.papers[0]["year"] + 1)}
        for p in self.papers:
            counts[p["year"]] += 1
        self.render("publications", "publications.html", menu["publications"], counts=counts)
        self.render("group", "group.html", menu["group"])
        self.render("news", "news.html", menu["news"])
        self.render("join", "join.html", menu["join"])
        for p in self.people + [p for g in self.alumni.values() for p in g if p["page"]]:
            self.render("person:" + p["id"], "person.html", p["name"], person=p)
        for i, n in enumerate(self.news):
            self.render("news:" + n["id"], "post.html", n["title"], post=n,
                        newer=self.news[i - 1] if i else None, older=self.news[i + 1] if i + 1 < len(self.news) else None)

        go = '<!doctype html><meta charset="utf-8"><title>{0}</title><link rel="canonical" href="{1}"><meta http-equiv="refresh" content="0; url={1}"><a href="{1}">{0}</a>\n'
        for old, page in self.cfg["redirects"].items():
            self.write(f"{old}/index.html", go.format(self.cfg["short_name"], "../" * (old.count("/") + 1) + self.path_of(page, old[:2])))
        self.write("index.html", '<!doctype html><meta charset="utf-8"><title>TheSQuaD</title>'
                   "<script>location.replace(/^fr|^(?!en)/i.test(navigator.language||'fr')?'fr/':'en/')</script>"
                   '<noscript><meta http-equiv="refresh" content="0; url=fr/"></noscript><a href="fr/">Français</a> <a href="en/">English</a>\n')
        base = self.cfg["url"].rstrip("/") + "/"
        self.write("sitemap.xml", '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
                   + "".join(f"<url><loc>{base}{path}</loc></url>\n" for _, _, path in self.pages) + "</urlset>\n")
        for lang in LANGS:
            items = "".join(
                f"<entry><title>{html.escape(self.pick(n['title'], lang))}</title><id>{base}{self.path_of('news:' + n['id'], lang)}</id>"
                f"<link href=\"{base}{self.path_of('news:' + n['id'], lang)}\"/><updated>{n['date']}T12:00:00Z</updated>"
                f"<content type=\"html\">{html.escape(self.markdown(self.pick(n['body'], lang), lang, base, n['source']))}</content></entry>\n" for n in self.news[:20])
            self.write(f"{lang}/feed.xml", f'<?xml version="1.0" encoding="utf-8"?>\n<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="{lang}">'
                       f"<title>TheSQuaD</title><id>{base}{lang}/</id><link href=\"{base}{lang}/\"/><author><name>TheSQuaD</name></author>"
                       f"<updated>{self.news[0]['date']}T12:00:00Z</updated>\n{items}</feed>\n")
        for f in (OUT / "img").glob("*"):
            if f.name not in self.used:
                f.unlink()
        return self


def report(site):
    if site.warnings:
        print(f"\n{len(site.warnings)} thing(s) to look at:")
        for w in site.warnings:
            print("  -", w)


def build():
    t = time.time()
    site = Site().build()
    print(f"Built {len(site.pages)} pages in {time.time() - t:.1f} s -> public/")
    return site


def serve(port):
    state = {"version": 0, "error": ""}

    def snapshot():
        return {f: f.stat().st_mtime_ns for d in (CONTENT, THEME) for f in d.rglob("*") if f.is_file() and not f.name.startswith(".")}

    def rebuild():
        try:
            report(build())
            state["error"] = ""
        except Exception as e:
            if not isinstance(e, (Problem, jinja2.TemplateError)):
                import traceback
                traceback.print_exc()
            state["error"] = str(e)
            print("\nNOT BUILT:", e)
        state["version"] += 1

    def watch():
        last = snapshot()
        while True:
            time.sleep(0.7)
            now = snapshot()
            if now != last:
                last = now
                rebuild()

    class Handler(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *a, **k):
            super().__init__(*a, directory=str(OUT), **k)

        def do_GET(self):
            if self.path == "/__state":
                data, kind = json.dumps(state).encode(), "application/json"
            else:
                f = Path(self.translate_path(self.path))
                f = f / "index.html" if f.is_dir() and self.path.split("?")[0].endswith("/") else f
                if f.suffix != ".html" or not f.exists():
                    return super().do_GET()
                live = ("<script>(()=>{let v;setInterval(async()=>{try{const s=await(await fetch('/__state')).json();v??=s.version;"
                        "if(s.version!==v&&!s.error)location.reload();let b=document.getElementById('__err');if(s.error){if(!b){b=document.createElement('pre');b.id='__err';"
                        "b.style='position:fixed;inset:auto 0 0 0;margin:0;padding:16px;background:#67001F;color:#fff;z-index:99;white-space:pre-wrap';document.body.append(b)}"
                        "b.textContent=s.error}else b?.remove()}catch{}},900)})()</script>")
                data, kind = (f.read_text("utf-8") + live).encode(), "text/html; charset=utf-8"
            self.send_response(200)
            self.send_header("Content-Type", kind)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def end_headers(self):
            self.send_header("Cache-Control", "no-store")
            super().end_headers()

        def log_message(self, *a):
            pass

    rebuild()
    threading.Thread(target=watch, daemon=True).start()
    print(f"\nPreview: http://localhost:{port}   (Ctrl+C to stop)")
    http.server.ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()


def new(kind, title):
    if kind == "news":
        today = datetime.date.today()
        f = CONTENT / "news" / f"{today}-{slugify(title)[:50].strip('-')}.md"
        text = f"---\ndate: {today}\ntitle:\n  fr: {title}\n  en: {title}\n---\n=== fr ===\n\nTexte en français.\n\n=== en ===\n\nEnglish text.\n"
    else:
        f = CONTENT / "people" / f"{slugify(title)}.md"
        text = (CONTENT / "people" / "_template.md").read_text("utf-8").replace("NAME", title)
    if f.exists():
        raise Problem(f"{f.relative_to(ROOT)} already exists")
    f.write_text(text, "utf-8")
    print(f"Created {f.relative_to(ROOT)}\nFor a picture, put {f.stem}.jpg in the same folder.")


def check():
    site = build()
    for p in site.people:
        if not p["photo"]:
            site.warn(f"no photo: {p['name']} (add content/people/{p['id']}.jpg)")
        if not any(p["body"].values()):
            site.warn(f"no biography: {p['name']}")
    titles = {}
    for p in site.papers:
        if plain(p["title"]) in titles:
            site.warn(f"publications.bib: same title twice: {titles[plain(p['title'])]} and {p['key']}")
        titles[plain(p["title"])] = p["key"]
    waiting = {p["eprint"]: p for p in site.papers if p["preprint"] and p["eprint"]}
    try:
        for a in arxiv(id_list=",".join(waiting), max_results=len(waiting)) if waiting else []:
            if a["doi"] and a["eprint"] in waiting:
                site.warn(f"published since: {waiting[a['eprint']]['key']}  ->  python squad.py add {a['doi']}")
    except OSError as e:
        print("Could not reach arXiv:", e)
    report(site)
    if not site.warnings:
        print("Everything is in order.")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd")
    sub.add_parser("build")
    sub.add_parser("check")
    sub.add_parser("serve").add_argument("--port", type=int, default=8000)
    sub.add_parser("add").add_argument("refs", nargs="+")
    n = sub.add_parser("new")
    n.add_argument("kind", choices=["news", "person"])
    n.add_argument("title")
    a = ap.parse_args()
    if a.cmd == "build":
        report(build())
    elif a.cmd == "serve":
        serve(a.port)
    elif a.cmd == "check":
        check()
    elif a.cmd == "add":
        for r in a.refs:
            add_paper(r)
    elif a.cmd == "new":
        new(a.kind, a.title)
    else:
        ap.print_help()


if __name__ == "__main__":
    try:
        main()
    except Problem as e:
        sys.exit(f"\nNOT DONE: {e}")
    except KeyboardInterrupt:
        pass
