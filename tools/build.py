"""Turn the raw WordPress mirror into a static HTML5 site.

Usage:
  python -I tools/build.py <cache_dir> <extras_dir> <tours_index.json> <rest_tours_dir> <out_dir>

  cache_dir        output of tools/crawl.py (manifest.json + files)
  extras_dir       hand-fetched templates: search_none.html, notfound.html
  tours_index.json output of tools/harvest_tours.py
  rest_tours_dir   folder with tours_1.json, tours_2.json (wp-json/wp/v2/ht_tour)
  out_dir          the static site (normally ./site)

Re-runnable: it never touches the network. Hand-written files in src/ (JS,
PHP mailer, .htaccess) are copied over the generated output last.
"""
import html, json, os, re, shutil, sys, urllib.parse
from datetime import datetime, timezone

CACHE, EXTRAS, TOURS_JSON, REST_DIR, OUT = sys.argv[1:6]
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "src")
DOMAIN = "https://tourope.co.uk"

manifest = json.load(open(os.path.join(CACHE, "manifest.json")))

# Pages we drop (empty WooCommerce leftovers) -> redirected to home.
DROPPED = ("magaza", "sepet", "odeme", "hesabim")


def is_dropped(path):
    p = path.strip("/").split("/")
    return (p[0] == "index.php" and len(p) > 1 and p[1] in DROPPED) or p[0] in DROPPED or "/author/" in path


# --------------------------------------------------------------------------- pages
PAGES = {}
for u, r in manifest.items():
    if r["status"] != 200 or "html" not in r["ctype"] or r["final"].rstrip("/") != u.rstrip("/"):
        continue
    path = urllib.parse.urlsplit(u).path
    if is_dropped(path):
        continue
    PAGES[u] = r

ASSETS = {
    u: r for u, r in manifest.items()
    if r["status"] == 200 and re.search(r"^https://tourope\.co\.uk/(wp-content|wp-includes)/", u) and "html" not in r["ctype"]
}


def clean_page_path(path):
    """/index.php/tour/x/ -> /tour/x/"""
    if path.startswith("/index.php"):
        path = path[len("/index.php"):] or "/"
    return path


def map_path(path, query="", frag=""):
    """Map a path on the old site to the path on the static site."""
    if path.startswith("/wp-content/"):
        return "/assets/" + path[len("/wp-content/"):]
    if path.startswith("/wp-includes/"):
        return "/assets/wp-includes/" + path[len("/wp-includes/"):]
    if path.startswith("/wp-admin/admin-ajax.php"):
        return "/__static/ajax"
    if is_dropped(path):
        return "/"
    p = clean_page_path(path)
    if p in ("", "/") and query.startswith("s="):
        return "/search/?" + query + frag
    return p + (("?" + query) if query else "") + frag


URL_RE = re.compile(
    r"""(?P<scheme>(?:https?:)?)(?P<sl>\\?/\\?/)(?:www\.)?tourope\.co\.uk(?P<rest>(?:\\?/[^"'\s<>()]*)?)"""
)


def rewrite(text, absolute=False):
    def sub(m):
        escaped = "\\/" in m.group("sl")
        rest = m.group("rest") or "/"
        tail = ""
        while rest.endswith("\\"):  # \" inside JS strings
            rest, tail = rest[:-1], "\\" + tail
        raw = rest.replace("\\/", "/")
        frag = ""
        if "#" in raw:
            raw, frag = raw.split("#", 1)
            frag = "#" + frag
        q = ""
        if "?" in raw:
            raw, q = raw.split("?", 1)
        q = q.replace("&#038;", "&").replace("&amp;", "&")
        if raw.startswith(("/wp-content/", "/wp-includes/")):
            q = ""  # drop ?ver= cache busters
        new = map_path(urllib.parse.unquote(raw) if raw.startswith(("/wp-content/", "/wp-includes/")) else raw, q, frag)
        if raw.startswith(("/wp-content/", "/wp-includes/")):
            new = urllib.parse.quote(new, safe="/%-._~!$&'()*+,;=:@")
        if absolute:
            new = DOMAIN + new
        if escaped:
            new = new.replace("/", "\\/")
        return new + tail

    text = URL_RE.sub(sub, text)
    # root-relative references without the domain
    text = re.sub(r"""(["'(=])/index\.php/""", r"\1/", text)
    text = re.sub(r"""(["'(])/wp-content/""", r"\1/assets/", text)
    text = re.sub(r"""(["'(])/wp-includes/""", r"\1/assets/wp-includes/", text)
    return text


ABS_BLOCKS = [
    re.compile(r"<link[^>]+rel=[\"'](?:canonical|shortlink|next|prev)[\"'][^>]*>"),
    re.compile(r"<meta[^>]+(?:property|name)=[\"'](?:og:|twitter:|article:)[^>]*>"),
    re.compile(r"<script type=\"application/ld\+json\"[^>]*>.*?</script>", re.S),
]

# ------------------------------------------------------------- html clean-up
HEAD_JUNK = [
    r"<link rel=\"alternate\" type=\"application/rss\+xml\"[^>]*>\s*",
    r"<link rel=\"alternate\" title=\"oEmbed[^>]*>\s*",
    r"<link rel=\"alternate\" title=\"JSON\"[^>]*>\s*",
    r"<link rel=\"https://api\.w\.org/\"[^>]*>\s*",
    r"<link rel=\"EditURI\"[^>]*>\s*",
    r"<link rel='shortlink'[^>]*>\s*",
    r"<meta name=\"generator\"[^>]*>\s*",
    r"<link rel='dns-prefetch' href='//s\.w\.org'[^>]*>\s*",
    r"<link rel=\"profile\" href=\"https://gmpg\.org/xfn/11\">\s*",
    r"<script id=\"wp-emoji-settings\" type=\"application/json\">.*?</script>\s*",
    r"<script type=\"module\">\s*/\*! This file is auto-generated \*/.*?</script>\s*",
    r"<script type=\"speculationrules\">.*?</script>\s*",
    r"<script id=\"wp-hooks-js\"[^>]*></script>\s*",
    r"<script id=\"wp-i18n-js\"[^>]*></script>\s*",
    r"<script id=\"wp-i18n-js-after\">.*?</script>\s*",
    r"<script id=\"swv-js\"[^>]*></script>\s*",
    r"<script id=\"contact-form-7-js-translations\">.*?</script>\s*",
    r"<script id=\"contact-form-7-js-before\">.*?</script>\s*",
    r"<script id=\"contact-form-7-js\"[^>]*></script>\s*",
    r"<link rel='stylesheet' id='wc-[^>]*>\s*",
]
HEAD_JUNK = [re.compile(p, re.S) for p in HEAD_JUNK]

FORMS_TAG = '<script id="static-forms-js" src="/assets/js/static-forms.js" defer></script>\n'
FILTER_TAG = '<script id="static-tour-filter-js" src="/assets/js/static-tour-filter.js"></script>\n'


PHP_NOTICE = re.compile(
    r"(?:<br />\s*)?<b>(?:Warning|Notice|Deprecated|Fatal error)</b>:[^<]*in <b>[^<]+</b> on line <b>\d+</b><br />\s*")
# Comment box that only offered "log in to comment" (there is no login on a static site)
COMMENTS = re.compile(
    r'<div id="comments" class="comments-area[^"]*">\s*<div id="respond" class="comment-respond">.*?<!-- #respond -->\s*</div>', re.S)


def clean_html(s, out_path):
    for rx in HEAD_JUNK:
        s = rx.sub("", s)
    # PHP warnings the live theme printed into the page (they also leaked server paths)
    s = PHP_NOTICE.sub("", s)
    s = COMMENTS.sub("", s)
    s = re.sub(r"<script[^>]*id=\"comment-reply-js\"[^>]*></script>\s*", "", s)
    # broken links in page content: href="http://&quot;mailto:x@y?subject=..."
    s = re.sub(r'href="https?://(?:&quot;)+(mailto:[^"&]*?)(?:&quot;)*"', r'href="\1"', s)
    # theme search forms -> static search page
    s = re.sub(
        r'(<form\b[^>]*(?:id="theme-search-form"|class="search-form")[^>]*action=)"https://tourope\.co\.uk/"',
        r'\1"/search/"', s)
    # theme tour-filter endpoint -> handled in the browser by static-tour-filter.js
    s = s.replace('var goto_ajax = {"url":"https://tourope.co.uk/wp-admin/admin-ajax.php"};',
                  'var goto_ajax = {"url":"/__static/ajax"};')
    if 'id="goto-tour-list-js"' in s:
        s = s.replace('<script id="goto-tour-list-js"', FILTER_TAG + '<script id="goto-tour-list-js"', 1)
    if "wpcf7" in s:
        s = s.replace("</body>", FORMS_TAG + "</body>", 1)
    # absolute URLs for SEO tags, root-relative everywhere else
    for rx in ABS_BLOCKS:
        s = rx.sub(lambda m: rewrite(m.group(0), absolute=True), s)
    s = rewrite(s)
    s = s.replace("/assets/themes/goto/js/slim-menu-modified.js", "/assets/js/mobile.js")
    s = s.replace("</head>", '<link rel="stylesheet" href="/assets/js/mobile.css"></head>', 1)
    s = LINK_FIX_RE.sub(lambda m: m.group(1) + LINK_FIX[m.group(2)] + m.group(3), s)
    return s


# Links that redirected on the live site, and links that were already dead there
LINK_FIX = {
    "/tour-list/": "/find-a-tour/", "/tour-list": "/find-a-tour/",
    "/destination-cities/": "/london-to-tours-destination/",
    "/london-tours/": "/find-a-tour/",
    "/tour/chelsea-football-club-stamford-bridge-stadium-tour/": "/find-a-tour/",
}
for _u, _r in manifest.items():
    if _r["status"] == 200 and "html" in _r["ctype"] and _r["final"].rstrip("/") != _u.rstrip("/") and _r["final"] in PAGES:
        _from = clean_page_path(urllib.parse.urlsplit(_u).path)
        if "/page/" in _from:
            LINK_FIX[_from] = clean_page_path(urllib.parse.urlsplit(_r["final"]).path)
LINK_FIX_RE = re.compile(r'(href=["\'])(' + "|".join(re.escape(k) for k in sorted(LINK_FIX, key=len, reverse=True)) + r')([?#"\'])')


def out_file_for(url):
    p = clean_page_path(urllib.parse.urlsplit(url).path)
    p = urllib.parse.unquote(p).strip("/")
    return os.path.join(OUT, *p.split("/"), "index.html") if p else os.path.join(OUT, "index.html")


def read_cache(rec, binary=False):
    fp = os.path.join(CACHE, rec["file"])
    return open(fp, "rb").read() if binary else open(fp, encoding="utf-8", errors="surrogateescape").read()


def write(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    if isinstance(data, str):
        with open(path, "w", encoding="utf-8", errors="surrogateescape", newline="") as f:
            f.write(data)
    else:
        with open(path, "wb") as f:
            f.write(data)


def text_of(h):
    h = re.sub(r"<(script|style)\b.*?</\1>", " ", h, flags=re.S)
    h = re.sub(r"<[^>]+>", " ", h)
    return re.sub(r"\s+", " ", html.unescape(h)).strip()


def main():
    os.makedirs(OUT, exist_ok=True)
    for entry in os.listdir(OUT):  # empty it (keep the folder itself; it may be open elsewhere)
        p = os.path.join(OUT, entry)
        shutil.rmtree(p) if os.path.isdir(p) else os.remove(p)

    # ---- assets
    n_assets = 0
    for u, r in ASSETS.items():
        local = map_path(urllib.parse.unquote(urllib.parse.urlsplit(u).path))
        dest = os.path.join(OUT, *local.strip("/").split("/"))
        if re.search(r"\.(css|js|json|svg|map)$", u):
            write(dest, rewrite(read_cache(r)))
        else:
            write(dest, read_cache(r, binary=True))
        n_assets += 1

    # ---- pages
    search_docs = []
    for u, r in sorted(PAGES.items()):
        s = clean_html(read_cache(r), u)
        write(out_file_for(u), s)
        # search index (WordPress search covers posts, pages and tours; not archives)
        path = clean_page_path(urllib.parse.urlsplit(u).path)
        kind = ("tour" if path.startswith("/tour/") and path != "/tour/" else
                "destination" if path.startswith("/destination/") and path != "/destination/" else
                "post" if re.match(r"^/\d{4}/\d\d/\d\d/", path) else
                "page" if path.count("/") == 2 and path not in ("/blog/", "/tour/", "/destination/", "/home-2-2/") and "/page/" not in path else None)
        if kind and "/page/" not in path:
            raw = read_cache(r)
            title = html.unescape(re.search(r"<title>(.*?)</title>", raw, re.S).group(1)).rsplit(" - Tourope", 1)[0].strip()
            img = re.search(r'<meta property="og:image" content="([^"]+)"', raw)
            date = re.search(r'"datePublished":"([^"]+)"', raw)
            main = re.search(r"<main\b.*?</main>", raw, re.S) or re.search(r'<div[^>]+class="[^"]*elementor[^"]*".*', raw, re.S)
            search_docs.append({
                "url": path, "type": kind, "title": title,
                "img": rewrite(img.group(1)) if img else "",
                "date": date.group(1) if date else "",
                "text": text_of(main.group(0) if main else raw)[:6000],
            })

    # ---- tour filter data
    tidx = json.load(open(TOURS_JSON, encoding="utf-8"))
    rest = []
    for fn in sorted(os.listdir(REST_DIR)):
        if re.match(r"tours_\d+\.json$", fn):
            rest += json.load(open(os.path.join(REST_DIR, fn), encoding="utf-8"))
    # Exact order the live site returned for each "Sort by" option (ties included)
    so_path = os.path.join(REST_DIR, "sort_orders.json")
    sort_orders = json.load(open(so_path)) if os.path.exists(so_path) else {}
    tours = []
    for t in tidx["tours"]:
        tours.append({
            "url": rewrite(t["url"]), "title": html.unescape(t["title"]), "order": t["order"],
            "price": t["price"], "days": t["days"], "avail": t["avail"], "cats": t["cats"], "dests": t["dests"],
            "rank": {k: v.index(t["url"]) for k, v in sort_orders.items() if t["url"] in v},
            "list": rewrite(t["list"]), "grid": rewrite(t["grid"]),
        })
    write(os.path.join(OUT, "assets", "data", "tours.json"),
          json.dumps({"date_filter_matches": tidx["date_filter_found"],
                      "destinations": {d["id"]: html.unescape(d["name"]) for d in tidx["destinations"]},
                      "tours": tours}, ensure_ascii=False))
    search_docs.sort(key=lambda d: d["date"], reverse=True)
    write(os.path.join(OUT, "assets", "data", "search-index.json"), json.dumps(search_docs, ensure_ascii=False))

    # ---- search page + 404 page from the theme's own templates
    sp = read_extra("search_none.html")
    sp = re.sub(r"<title>.*?</title>", "<title>Search results - Tourope</title>", sp, flags=re.S)
    sp = re.sub(r'(<main id="main"[^>]*>).*?(</main>)',
                r'\1<div id="static-search-results" aria-live="polite"></div>\2', sp, flags=re.S)
    sp = sp.replace("Searching for: zzqqxx", "Searching for: ")
    # drop SEO tags that described the sample query the template was captured with
    sp = re.sub(r'<script type="application/ld\+json"[^>]*>.*?</script>\s*', "", sp, flags=re.S)
    sp = re.sub(r"<meta (?:property=\"og:|name=\"twitter:)[^>]*>\s*|<link rel=\"canonical\"[^>]*>\s*", "", sp)
    sp = sp.replace('value="zzqqxx"', 'value=""')
    sp = re.sub(r"<meta name='robots'[^>]*>", "<meta name='robots' content='noindex, follow' />", sp)
    sp = clean_html(sp, "/search/")
    assert "zzqqxx" not in sp, "search template still mentions the sample query"
    sp = sp.replace("</body>", '<script src="/assets/js/static-search.js" defer></script>\n</body>', 1)
    write(os.path.join(OUT, "search", "index.html"), sp)

    nf = clean_html(read_extra("notfound.html"), "/404.html")
    write(os.path.join(OUT, "404.html"), nf)

    # ---- sitemap + robots
    now = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    urls = sorted({clean_page_path(urllib.parse.urlsplit(u).path) for u in PAGES if "/page/" not in u})
    sm = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
    sm += [f"  <url><loc>{DOMAIN}{html.escape(p)}</loc><lastmod>{now}</lastmod></url>" for p in urls]
    sm.append("</urlset>")
    write(os.path.join(OUT, "sitemap.xml"), "\n".join(sm) + "\n")
    write(os.path.join(OUT, "robots.txt"), f"User-agent: *\nDisallow: /search/\nDisallow: /mail/\n\nSitemap: {DOMAIN}/sitemap.xml\n")

    # ---- hand-written files win
    if os.path.isdir(SRC):
        for base, _, files in os.walk(SRC):
            for f in files:
                rel = os.path.relpath(os.path.join(base, f), SRC)
                dest = os.path.join(OUT, rel)
                os.makedirs(os.path.dirname(dest), exist_ok=True)
                shutil.copy2(os.path.join(base, f), dest)

    print(f"pages {len(PAGES)}, assets {n_assets}, tours {len(tours)}, search docs {len(search_docs)}")


def read_extra(name):
    return open(os.path.join(EXTRAS, name), encoding="utf-8", errors="surrogateescape").read()


if __name__ == "__main__":
    main()
