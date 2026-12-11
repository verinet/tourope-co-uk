"""Harvest the 'Find a Tour' data from the live WordPress tl_filter endpoint.

Usage: python -I tools/harvest_tours.py <find-a-tour.html> <out.json>

Records, for every tour: its list-view and grid-view card markup exactly as the
theme renders it, its newest-first order, price, duration and which
category / destination filters it matches. The static site's
assets/js/static-tour-filter.js answers the filter from this file.
"""
import json, os, re, sys, time, urllib.parse, urllib.request

AJAX = "https://tourope.co.uk/wp-admin/admin-ajax.php"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120"
page = open(sys.argv[1], encoding="utf-8").read()
nonce = re.search(r'"tour_nonce":"([a-f0-9]+)"', page).group(1)

cats = re.findall(r'<input type="radio" data-id="(\d+)" id="cat-id-\d+" name="tour-list-cat" data-name="([^"]+)"', page)
dests = re.findall(r'<input type="radio" data-id="(\d+)" id="dest-id-\d+" name="tour-list-dest" data-name="([^"]+)"', page)
print("categories", len(cats), "destinations", len(dests))


def call(extra, view="list", paged=1, sort="newest-to-oldest"):
    fv = [
        {"name": "keywords", "value": ""}, {"name": "date", "value": ""},
        {"name": "min_days", "value": "0"}, {"name": "max_days", "value": "8"},
        {"name": "min_price", "value": "0"}, {"name": "max_price", "value": "1600"},
        {"name": "avaibility", "value": "0"}, {"name": "short_by", "value": sort},
        {"name": "view_type", "value": view}, {"name": "paged", "value": str(paged)},
    ] + extra
    body = urllib.parse.urlencode({"action": "tl_filter", "tour_nonce": nonce, "formvalue": json.dumps(fv)}).encode()
    for a in range(4):
        try:
            req = urllib.request.Request(AJAX, data=body, headers={"User-Agent": UA, "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8"})
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.loads(r.read().decode("utf-8"))
        except Exception as e:
            print("retry", e); time.sleep(3)
    raise SystemExit("ajax failed")


def items(content):
    content = content.split('<ul class="ht-pagination')[0]
    parts = re.split(r'(?=<div class="tl-item">)', content)
    return [p.strip() for p in parts if p.strip().startswith('<div class="tl-item">')]


def url_of(item):
    return re.search(r'class="tlc-title"><a href="([^"]+)"', item).group(1)


def all_pages(extra, view="list"):
    out, p = [], 1
    while True:
        d = call(extra, view, p)
        if d.get("status") != 200:
            return out, d
        its = items(d["content"])
        out += its
        if not its or len(out) >= int(d.get("found", 0)):
            return out, d
        p += 1


tours = {}
lst, first = all_pages([], "list")
print("list items", len(lst), "found", first.get("found"))
grid, _ = all_pages([], "grid")
for i, it in enumerate(lst):
    u = url_of(it)
    price = re.findall(r'&#036;([\d.,]+)', it.split('</span>\n')[0] if False else it[: it.find('</a>')])
    sale = re.search(r'tli-sale-price">&#036;([\d.,]+)', it)
    reg = re.search(r'tli-price">\s*<span>&#036;([\d.,]+)', it)
    days = re.search(r'goto-icon-clock"></span>\s*<strong>\s*([\d.]+)\s*day', it)
    avail = re.search(r'Availability:\s*(\d+)', it)
    title = re.sub(r"<[^>]+>", "", re.search(r'class="tlc-title">(.*?)</h3>', it, re.S).group(1)).strip()
    summ = re.search(r'class="tlc-summary">(.*?)</div>', it, re.S)
    tours[u] = {
        "url": u, "title": title, "order": i,
        "price": float((sale or reg).group(1).replace(",", "")) if (sale or reg) else 0,
        "days": float(days.group(1)) if days else 0,
        "avail": int(avail.group(1)) if avail else 0,
        "summary": re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", summ.group(1))).strip() if summ else "",
        "cats": [], "dests": [], "list": it, "grid": "",
    }
for it in grid:
    u = url_of(it)
    if u in tours:
        tours[u]["grid"] = it

for cid, name in cats:
    its, _ = all_pages([{"name": "tour-list-cat", "value": "on", "id": cid, "type": "cat"}])
    for it in its:
        tours.get(url_of(it), {}).setdefault("cats", []).append(cid)
    print("cat", name, len(its))
for did, name in dests:
    its, _ = all_pages([{"name": "tour-list-dest", "value": "on", "id": did, "type": "dest"}])
    for it in its:
        tours.get(url_of(it), {}).setdefault("dests", []).append(did)
    print("dest", name, len(its))

# Does the departure-date filter change anything? Record it so the JS can mirror it.
d = call([{"name": "date", "value": "2027-03-15"}])
date_found = d.get("found")
print("date filter found", date_found)

# Exact live order for every "Sort by" option, so the static filter breaks ties identically
sort_orders = {}
for key in ["newest-to-oldest", "tour-name-ascending", "tour-name-descending", "price-high-to-low", "price-low-to-high"]:
    urls, p = [], 1
    while len(urls) < len(tours):
        its = items(call([], "list", p, key)["content"])
        if not its:
            break
        urls += [url_of(i) for i in its]
        p += 1
    sort_orders[key] = urls
json.dump(sort_orders, open(os.path.join(os.path.dirname(sys.argv[2]), "sort_orders.json"), "w"), indent=0)

out = {
    "found_all": first.get("found"),
    "date_filter_found": date_found,
    "pagination_sample": first["content"][first["content"].find('<ul class="ht-pagination'):],
    "categories": [{"id": c, "name": n} for c, n in cats],
    "destinations": [{"id": c, "name": n} for c, n in dests],
    "tours": sorted(tours.values(), key=lambda t: t["order"]),
}
json.dump(out, open(sys.argv[2], "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print("wrote", len(out["tours"]), "tours")
