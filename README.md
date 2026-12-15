# Tourope UK — static HTML5 site

A static copy of https://tourope.co.uk (previously WordPress + GoTo theme +
Elementor + Slider Revolution + Contact Form 7). It keeps the same pages, look and
behaviour, and needs no WordPress or database.

```
site/     the website. Upload the contents of this folder to the web root.
src/      hand-written files copied into site/ on every build (they override generated files)
tools/    the scripts that produced site/ from the live WordPress site
```

## What replaced the WordPress parts

| On WordPress | Static replacement |
|---|---|
| `/index.php/tour/x/` permalinks | `/tour/x/` (folders with `index.html`). Old URLs 301-redirect via `.htaccess` |
| `wp-content/`, `wp-includes/` | `/assets/…` (same structure; old URLs redirect) |
| "Find a Tour" filter (admin-ajax `tl_filter`) | `assets/js/static-tour-filter.js` + `assets/data/tours.json`. The theme's own `tour-list.js` still drives the UI. Results, counts, sort order and pagination match the live site |
| Site search (`/?s=`) | `/search/?s=` page + `assets/js/static-search.js` + `assets/data/search-index.json` |
| Contact Form 7 (Contact page, "Book this tour") | `assets/js/static-forms.js` (same markup, validation messages and states) posting to `mail/send.php` (SMTP) |
| Shop pages (magaza, sepet, odeme, hesabim), author page, feeds, wp-json | Removed; redirected to `/` |
| "Leave a reply" boxes (login required) | Removed (there is no login on a static site) |

Also cleaned up from the live HTML: PHP warning messages the theme printed on
tour pages (they also exposed the server path), WordPress generator / RSD /
oEmbed / emoji tags, and a broken `http://"mailto:…"` link on 28 pages.
Google Analytics (G-V8JJ17LRR4) is kept.

## Deploying

Hosting needs **Apache with PHP 7.4+** (openssl + mbstring), which normal
cPanel/DirectAdmin hosting has. Without PHP the site still works; only the two
forms can't send.

1. Fill in `site/mail/config.php` (and `src/mail/config.php`, so a rebuild keeps it).
   Both are git-ignored so the password never reaches GitHub; on a fresh clone,
   copy `mail/config.example.php` to `mail/config.php` in `src/` and `site/` first:
   SMTP host, port, `tls`/`ssl`, username, password, `from_email`, and `to`
   (who receives enquiries). `mail/.htaccess` blocks web access to this file.
2. Upload everything inside `site/` (including the hidden `.htaccess` files) to the web root.
   Once SSL is active, uncomment the "Force https" rule in `site/.htaccess`.
   Testing on a staging domain first? Add that host to `allowed_hosts` in `mail/config.php`.
3. Test: send the Contact form and one "Book this tour" form. If it fails, set
   `'debug' => true` in `config.php` temporarily to see the SMTP error in the
   browser's network tab, then set it back to `false`.
4. Submit `https://tourope.co.uk/sitemap.xml` in Google Search Console.

On Nginx (no `.htaccess`), recreate the redirects in `site/.htaccess` in the server config.

## Preview locally

```powershell
python -m http.server 8765 --bind 127.0.0.1 --directory site
```

Then open http://127.0.0.1:8765/ (forms will show the "error" message locally because there is no PHP).

## Rebuilding

Edit pages directly in `site/` for small text changes. To regenerate everything:

```powershell
python -I tools/crawl.py <cache-dir> <seeds.txt>            # mirror the live site (resumable)
python -I tools/harvest_tours.py <find-a-tour.html> <dir>/tours_index.json   # tour filter data
python -I tools/build.py <cache-dir> <templates-dir> <dir>/tours_index.json <dir> site
```

`tools/crawl.py` and `tools/harvest_tours.py` read from the live WordPress site,
so run them before WordPress is switched off. `tools/build.py` works offline.
`tools/data/` keeps the small inputs from the original run (URL seed list, tour
filter data, live sort orders, search/404 templates); the raw page cache itself
is not kept, so a full rebuild needs a fresh crawl. After WordPress is gone,
edit `site/` directly.

## Production redirects

Run tools/test-redirects.ps1 from PowerShell for offline checks. The script simulates
the IIS rule subset in tools/production.web.config against the local site tree.
It does not exercise a running server.

Apache uses site/.htaccess. IIS requires URL Rewrite 2.x, an unlocked rewrite
section and a domain-root application. Confirm those prerequisites and preserve
any existing server web.config, including PHP handlers and application settings.
Merge rules manually if a web.config already exists on the host. Do not overwrite it.
For a clean production web root only, set TouropeIisRewriteReady=true on a
prod build to package the IIS configuration. The current YAML trigger remains uat.
The IIS rules target https://tourope.co.uk and must not be enabled on test.
Before release check the artifact includes the intended configuration.
After release verify /index.php/contact/, /blog and /?s=London return a single
301 to HTTPS, the final pages return 200, and /index.php/magaza/ returns 410.
Keep the previous deployment and server configuration for rollback.
