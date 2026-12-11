"""Mirror tourope.co.uk (WordPress) into a raw on-disk cache.

Usage:  python -I tools/crawl.py <cache_dir>

Re-runnable: anything already in the cache is not fetched again.
Pages are discovered from the WP sitemaps plus every internal link found,
assets from src/href/srcset/data-*/inline styles/CSS url()/JSON-escaped URLs.
"""
import hashlib, json, os, re, sys, threading, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor

HOST = "tourope.co.uk"
BASE = "https://" + HOST
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36"
CACHE = sys.argv[1]
os.makedirs(CACHE, exist_ok=True)
MANIFEST = os.path.join(CACHE, "manifest.json")

SKIP_PAGE = re.compile(
    r"/(wp-json|wp-admin|xmlrpc\.php|wp-login\.php|feed|comments/feed|embed|trackback|wp-sitemap|"
    r"[a-z_]+-sitemap\.xml|sitemap_index\.xml|hesabim/.+|sepet/.+|odeme/.+)(/|$)|/author/|\?|#|\.xml$|/amp/?$"
)
ASSET_RE = re.compile(r"/(wp-content|wp-includes)/")
URL_IN_TEXT = re.compile(r"""(?:https?:)?\\?/\\?/(?:www\.)?tourope\.co\.uk((?:\\?/[^"'\s()<>\\,]*)*)""")
ATTR_RE = re.compile(r"""(?:src|href|data-src|data-lazyload|data-bg|poster|data-thumb|data-image|content)\s*=\s*["']([^"']+)["']""", re.I)
SRCSET_RE = re.compile(r"""(?:srcset|data-srcset)\s*=\s*["']([^"']+)["']""", re.I)
CSS_URL_RE = re.compile(r"""url\(\s*['"]?([^'")]+)['"]?\s*\)""", re.I)
CSS_IMPORT_RE = re.compile(r"""@import\s+['"]([^'"]+)['"]""", re.I)

lock = threading.Lock()
manifest = json.load(open(MANIFEST)) if os.path.exists(MANIFEST) else {}
seen = set(manifest.keys())
queue = []


def norm(u, base=BASE + "/"):
    u = u.strip().replace("\\/", "/").replace("&amp;", "&")
    if not u or u.startswith(("data:", "mailto:", "tel:", "javascript:", "#")):
        return None
    u = urllib.parse.urljoin(base, u)
    p = urllib.parse.urlsplit(u)
    if p.netloc.lower() not in (HOST, "www." + HOST):
        return None
    path = urllib.parse.unquote(p.path) or "/"
    if ASSET_RE.search(path):
        return BASE + path  # drop ?ver= etc.
    if SKIP_PAGE.search(path) or p.query:
        return None
    if not path.endswith("/") and "." not in path.rsplit("/", 1)[-1]:
        path += "/"
    return BASE + path


def add(u):
    if u and u not in seen:
        seen.add(u)
        queue.append(u)


def cache_name(u):
    h = hashlib.sha1(u.encode()).hexdigest()[:16]
    ext = os.path.splitext(urllib.parse.urlsplit(u).path)[1][:6] or ".html"
    return h + ext


def extract(u, text, ctype):
    found = []
    if "css" in ctype or u.endswith(".css"):
        for m in CSS_URL_RE.findall(text) + CSS_IMPORT_RE.findall(text):
            found.append(norm(m, u))
    else:
        for m in ATTR_RE.findall(text):
            found.append(norm(m, u))
        for ss in SRCSET_RE.findall(text):
            for part in ss.split(","):
                found.append(norm(part.strip().split(" ")[0], u))
        for m in CSS_URL_RE.findall(text):
            found.append(norm(m, u))
    for m in URL_IN_TEXT.finditer(text):
        found.append(norm(BASE + m.group(1).replace("\\/", "/"), u))
    return [f for f in found if f]


def fetch(u):
    fn = cache_name(u)
    path = os.path.join(CACHE, fn)
    for attempt in range(3):
        try:
            req = urllib.request.Request(u.replace(" ", "%20"), headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=40) as r:
                data = r.read()
                ctype = r.headers.get("Content-Type", "")
                final = r.geturl()
            with open(path, "wb") as f:
                f.write(data)
            return {"file": fn, "status": 200, "ctype": ctype, "final": final}
        except urllib.error.HTTPError as e:
            return {"file": None, "status": e.code, "ctype": "", "final": u}
        except Exception as e:  # network hiccup
            err = str(e)
            time.sleep(2 * (attempt + 1))
    return {"file": None, "status": -1, "ctype": "", "final": u, "err": err}


def process(u):
    rec = manifest.get(u)
    if not rec or (rec.get("status") == -1):
        rec = fetch(u)
        with lock:
            manifest[u] = rec
    if rec.get("file") and (("html" in rec["ctype"]) or ("css" in rec["ctype"]) or rec["file"].endswith((".html", ".css", ".js", ".json"))):
        try:
            text = open(os.path.join(CACHE, rec["file"]), encoding="utf-8", errors="ignore").read()
        except OSError:
            return
        links = extract(rec.get("final") or u, text, rec["ctype"])
        # JS files: only harvest asset URLs (chunks), not pages
        if rec["file"].endswith(".js"):
            links = [l for l in links if ASSET_RE.search(l)]
            # webpack runtimes (Elementor) name lazy-loaded chunks that never appear in HTML
            if "__webpack_require__" in text:
                base = (rec.get("final") or u).rsplit("/", 1)[0] + "/"
                for chunk in set(re.findall(r'"([\w.-]+\.bundle(?:\.min)?\.(?:js|css))"', text)):
                    links.append(norm(chunk, base))
                links = [l for l in links if l]
        with lock:
            for l in links:
                add(l)


def main():
    seeds = [BASE + "/"] + [l.strip() for l in open(sys.argv[2])] if len(sys.argv) > 2 else [BASE + "/"]
    for s in seeds:
        add(norm(s))
    for u in list(manifest):  # re-scan cached entries for new links
        if u not in queue:
            queue.append(u)
    done = 0
    with ThreadPoolExecutor(max_workers=6) as ex:
        while queue:
            batch, queue[:] = queue[:], []
            list(ex.map(process, batch))
            done += len(batch)
            with lock:
                json.dump(manifest, open(MANIFEST, "w"), indent=0)
            print(f"processed {done}, known {len(seen)}, pending {len(queue)}", flush=True)
    bad = {u: r for u, r in manifest.items() if r.get("status") != 200}
    print("DONE. total", len(manifest), "failed", len(bad))
    for u, r in list(bad.items())[:60]:
        print("  ", r.get("status"), u)


if __name__ == "__main__":
    main()
