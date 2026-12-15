/*
 * Static replacement for the GoTo theme's "tl_filter" admin-ajax endpoint.
 *
 * The theme's own tour-list.js is kept untouched: it still builds the filter
 * UI, the active-filter chips, the URL and the pagination. It POSTs to
 * goto_ajax.url ("/__static/ajax"); this file intercepts that request and
 * answers it in the browser from /assets/data/tours.json, using the same
 * response shape and markup the WordPress endpoint returned.
 */
(function () {
  "use strict";

  var ENDPOINT = "/__static/ajax";
  var PER_PAGE = 10;
  var NOTHING = '<p class="no-post-founds">No tours match these filters. Try fewer filters or <a href="/contact/">contact us</a>.</p>';
  var dataPromise = null;

  function loadData() {
    if (!dataPromise) {
      dataPromise = fetch("/assets/data/tours.json", { credentials: "same-origin" }).then(function (r) {
        if (!r.ok) throw new Error("tours.json " + r.status);
        return r.json();
      });
    }
    return dataPromise;
  }

  function parseBody(body) {
    var out = {};
    String(body || "").split("&").forEach(function (pair) {
      if (!pair) return;
      var i = pair.indexOf("=");
      var k = decodeURIComponent((i < 0 ? pair : pair.slice(0, i)).replace(/\+/g, " "));
      var v = i < 0 ? "" : pair.slice(i + 1);
      try { v = decodeURIComponent(v.replace(/\+/g, " ")); } catch (e) { /* keep raw */ }
      out[k] = v;
    });
    return out;
  }

  // The catalogue contains tour descriptions, not departure inventory.
  // TinyDatePicker writes M/D/YYYY. Preserve other formats if ambiguous.
  function readableDate(value) {
    var us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
    var iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!us && !iso) return value;
    var parts = us ? [+us[3], +us[1], +us[2]] : [+iso[1], +iso[2], +iso[3]];
    var d = new Date(parts[0], parts[1]-1, parts[2]);
    if (d.getFullYear() !== parts[0] || d.getMonth()+1 !== parts[1] || d.getDate() !== parts[2]) return value;
    return d.toLocaleDateString("en-GB", {day:"numeric", month:"long", year:"numeric"});
  }
  function showPreference(date, keywords, guests) {
    var box = document.getElementById("tour-preference");
    if (!box) {
      box = document.createElement("aside");
      box.id = "tour-preference";
      box.setAttribute("role", "status");
      box.style.cssText = "clear:both;padding:14px 16px;margin:12px 0 20px;border-left:3px solid #153b70;background:#eff5fc;color:#163559;line-height:1.6;overflow-wrap:anywhere";
      var list = document.getElementById("tl-list");
      list.parentNode.insertBefore(box, list);
    }
    box.hidden = !date;
    box.textContent = "";
    if (!date) return;
    date = readableDate(date);
    box.appendChild(document.createTextNode("These results do not show live availability. "));
    var link = document.createElement("a");
    link.style.cssText = "text-decoration:underline;color:inherit";
    link.textContent = "Ask about " + date;
    const params = new URLSearchParams({type:"tour", keywords:keywords});
    const parsed = new Date(date);
    if (!isNaN(parsed)) params.set("date", [parsed.getFullYear(),String(parsed.getMonth()+1).padStart(2,"0"),String(parsed.getDate()).padStart(2,"0")].join("-"));
    if (guests > 0) params.set("guests",guests);
    link.href = "/contact/?" + params.toString() + "#enquiry";
    box.appendChild(link);
  }

  /* WordPress paginate_links(): end_size 1, mid_size 2 */
  function pagination(current, total) {
    if (total < 2) return "";
    var href = function (n) { return n === 1 ? "" : "#page=" + n; };
    var li = [];
    if (current > 1) li.push('<li><a class="prev page-numbers" href="' + href(current - 1) + '"></a></li>');
    var dots = false;
    for (var n = 1; n <= total; n++) {
      if (n === current) {
        li.push('<li><span aria-current="page" class="page-numbers current">' + n + "</span></li>");
        dots = true;
      } else if (n <= 1 || (n >= current - 2 && n <= current + 2) || n > total - 1) {
        li.push('<li><a class="page-numbers" href="' + href(n) + '">' + n + "</a></li>");
        dots = true;
      } else if (dots) {
        li.push('<li><span class="page-numbers dots">&hellip;</span></li>');
        dots = false;
      }
    }
    if (current < total) li.push('<li><a class="next page-numbers" href="' + href(current + 1) + '"></a></li>');
    return '<ul class="ht-pagination tour-list-pagi">' + li.join("") + "</ul>";
  }

  function countText(found, page) {
    if (found <= PER_PAGE) return found === 1 ? "Showing the single result" : "Showing all " + found + " results";
    var from = (page - 1) * PER_PAGE + 1;
    var to = Math.min(found, page * PER_PAGE);
    return "Showing " + from + "-" + to + " of " + found + " results";
  }

  function filter(data, fields) {
    var f = {}, cat = null, dest = null, rating = null;
    fields.forEach(function (x) {
      if (x.type === "cat" || x.name === "tour-list-cat") cat = String(x.id);
      else if (x.type === "dest" || x.name === "tour-list-dest") dest = String(x.id);
      else if (x.type === "rating" || x.name === "tour-list-rating") rating = String(x.id);
      else f[x.name] = x.value;
    });

    var view = f.view_type === "grid" ? "grid" : "list";
    var keywords = String(f.keywords || "").toLowerCase().trim();
    var date = String(f.date || "").trim();
    var minD = parseFloat(f.min_days), maxD = parseFloat(f.max_days);
    var minP = parseFloat(f.min_price), maxP = parseFloat(f.max_price);
    var avail = parseInt(f.avaibility, 10) || 0; // "avaibility" is the theme's spelling

    showPreference(date, String(f.keywords || "").trim(), avail);
    var rows = data.tours.filter(function (t) {
      // The theme matched the keywords as one phrase against the tour title or one of
      // its destination names (SQL LIKE '%…%')
      if (keywords && t.title.toLowerCase().indexOf(keywords) === -1 &&
          !t.dests.some(function (d) { return (data.destinations[d] || "").toLowerCase().indexOf(keywords) !== -1; })) return false;
      if (!isNaN(minD) && t.days < minD) return false;
      if (!isNaN(maxD) && t.days > maxD) return false;
      if (avail > 0 && t.avail < avail) return false;
      if (!isNaN(minP) && t.price < minP) return false;
      if (!isNaN(maxP) && t.price > maxP) return false;
      if (cat && t.cats.indexOf(cat) === -1) return false;
      if (dest && t.dests.indexOf(dest) === -1) return false;
      if (rating && rating !== "all") return false; // no tour has reviews yet
      return true;
    });

    var by = f.short_by || f.orderby || "newest-to-oldest";
    var collator = new Intl.Collator("en", { sensitivity: "base", numeric: true });
    rows.sort(function (a, b) {
      // Use the live site's own order when we have it (identical tie-breaking)
      if (a.rank && b.rank && by in a.rank && by in b.rank) return a.rank[by] - b.rank[by];
      switch (by) {
        case "tour-name-ascending": return collator.compare(a.title, b.title);
        case "tour-name-descending": return collator.compare(b.title, a.title);
        case "price-high-to-low": return b.price - a.price || a.order - b.order;
        case "price-low-to-high": return a.price - b.price || a.order - b.order;
        default: return a.order - b.order;
      }
    });

    if (!rows.length) return { status: 201, message: NOTHING, found: 0, view_type: view };

    var pages = Math.ceil(rows.length / PER_PAGE);
    var page = Math.min(Math.max(parseInt(f.paged, 10) || 1, 1), pages);
    var slice = rows.slice((page - 1) * PER_PAGE, page * PER_PAGE);
    return {
      status: 200,
      content: slice.map(function (t) { return t[view] || t.list; }).join("\n") + pagination(page, pages),
      found: rows.length,
      view_type: view,
      count_result: countText(rows.length, page),
      q: keywords
    };
  }

  /* ---- intercept the theme's XMLHttpRequest ---- */
  var origOpen = XMLHttpRequest.prototype.open;
  var origSend = XMLHttpRequest.prototype.send;

  XMLHttpRequest.prototype.open = function (method, url) {
    this.__static = typeof url === "string" && url.indexOf(ENDPOINT) === 0;
    if (!this.__static) return origOpen.apply(this, arguments);
  };
  XMLHttpRequest.prototype.setRequestHeader = (function (orig) {
    return function () { if (!this.__static) return orig.apply(this, arguments); };
  })(XMLHttpRequest.prototype.setRequestHeader);

  XMLHttpRequest.prototype.send = function (body) {
    if (!this.__static) return origSend.apply(this, arguments);
    var xhr = this;
    var finish = function (payload, ok) {
      Object.defineProperty(xhr, "readyState", { configurable: true, value: 4 });
      Object.defineProperty(xhr, "status", { configurable: true, value: ok ? 200 : 500 });
      Object.defineProperty(xhr, "responseText", { configurable: true, value: payload });
      Object.defineProperty(xhr, "response", { configurable: true, value: payload });
      xhr.dispatchEvent(new Event("readystatechange"));
      xhr.dispatchEvent(new Event(ok ? "load" : "error"));
      xhr.dispatchEvent(new Event("loadend"));
    };
    var params = parseBody(body);
    var fields = [];
    try { fields = JSON.parse(params.formvalue || "[]"); } catch (e) { fields = []; }
    loadData().then(function (data) {
      finish(JSON.stringify(filter(data, fields)), true);
    }).catch(function () {
      dataPromise = null;
      finish(JSON.stringify({ status: 500, message: "Unable to load tours. Please reload this page.", found: 0 }), false);
    });
  };

  /* ---- apply filters passed in the URL (e.g. from the home page search box) ----
   * On WordPress the first page of results was rendered on the server from the
   * query string; here we set the form from it and submit once. */
  document.addEventListener("DOMContentLoaded", function () {
    setTimeout(function () {
      var form = document.getElementById("tl-filter-form");
      if (!form) return;
      var dateField = document.getElementById("tour-list-date-field");
      dateField.setAttribute("aria-label", "Preferred date");
      dateField.placeholder = "Any date";
      document.querySelector("#filter-by-date .tl-block-title").textContent = "Preferred date";
      if (!location.search) return;
      var q = new URLSearchParams(location.search);
      var touched = false;
      var set = function (id, v) { var el = document.getElementById(id); if (el && v !== null && v !== "") { el.value = v; touched = true; } };
      var check = function (id) { var el = document.getElementById(id); if (el) { el.checked = true; touched = true; } };

      set("tour-list-keyword-field", q.get("keywords"));
      set("tour-list-date-field", q.get("start_date") || q.get("date"));
      if (q.get("category")) check("cat-id-" + q.get("category"));
      if (q.get("destination")) check("dest-id-" + q.get("destination"));
      if (q.get("rating")) check("tl-tour-rating-" + q.get("rating"));
      set("tl-days-minval", q.get("min_days"));
      set("tl-days-maxval", q.get("max_days"));
      set("tl-price-minval", q.get("min_price"));
      set("tl-price-maxval", q.get("max_price"));
      if (parseInt(q.get("avaibility"), 10) > 0) set("tl-avaibility-val", q.get("avaibility"));
      if (q.get("orderby")) {
        set("tl-short-by-val", q.get("orderby"));
        var sel = document.getElementById("tl-dropdown-sortby");
        if (sel) sel.value = q.get("orderby");
      }
      if (q.get("view_type")) {
        set("tl-view-type-val", q.get("view_type"));
        Array.prototype.forEach.call(document.getElementsByClassName("tl-view-btn"), function (b) {
          b.classList.toggle("active", b.getAttribute("data-view") === q.get("view_type"));
        });
      }
      if (touched) {
        var submit = document.getElementById("tl-form-submit");
        if (submit) {
          submit.click();
          if (window.matchMedia("(max-width: 767px)").matches) {
            var results = document.getElementById("tour-list-content");
            results.style.scrollMarginTop = "88px";
            results.scrollIntoView({block:"start", behavior:"instant"});
          }
        }
      }
    }, 0);
  });
})();
