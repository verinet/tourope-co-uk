# Tourope UK — static HTML5 site

A static copy of https://tourope.co.uk (previously WordPress + GoTo theme +
Elementor + Slider Revolution + Contact Form 7). It keeps the same pages, look and
behaviour, and needs no WordPress. Enquiries use private SQLite storage.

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

Use PHP 8.2+ with openssl, mbstring and pdo_sqlite for the central contact form.
If the service is unavailable the contact page still shows the email address.
The form is an enquiry service. It never reserves inventory or takes payment.

1. On the host, provision mail/config.php from mail/config.example.php after deployment.
   Never put real credentials in source, ZIPs or logs. Confirm PHP runs and deny HTTP
   access to all files in mail except send.php (configure separately on IIS).
   Set allowed_hosts, authenticated SMTP with TLS or SSL, sender and recipient.
   Use info@tourope.co.uk as the recipient. Set enquiry_key to a private random value
   generated once with PHP bin2hex(random_bytes(32)). Set private_dir to an existing
   absolute directory outside all web roots and releases with service-only permissions.
   Use a single server with local disk. Check REMOTE_ADDR represents the visitor behind
   any proxy. Never trust unsigned forwarded headers.
2. Schedule php mail/retry.php every five minutes as the service account. Monitor
   nonzero exits. Review flagged enquiries daily using php mail/review.php list,
   php mail/review.php show REF and php mail/review.php release REF. Use a private
   terminal. Release queues a request for the next retry. Do not log message bodies.
   Unsent and held messages expire after 30 days during scheduled cleanup. Sent
   message bodies are cleared on SMTP acceptance. Inbox retention is separate.
   References and deduplication hashes expire after 30 days. Rate records last one hour.
3. Run node tools/test-enquiries.cjs offline and node tools/install-enquiries.cjs
   after rebuilding static pages. The latter regenerates the contact form and tour links.
   Test with a controlled mailbox before enabling production. Verify delivery, reply-to,
   duplicate submission, queue retry, review and failure fallback on the actual host.
   Check the privacy notice covers enquiry processing and retention before launch.
4. Submit https://tourope.co.uk/sitemap.xml in Google Search Console.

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
