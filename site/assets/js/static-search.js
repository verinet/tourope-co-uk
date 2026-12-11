/*
 * Static site search: replaces WordPress's ?s= search.
 * Reads /assets/data/search-index.json (built from every post, page and tour)
 * and renders results with the theme's own blog-article markup.
 */
(function () {
  "use strict";

  var PER_PAGE = 10;
  var box = document.getElementById("static-search-results");
  if (!box) return;

  var params = new URLSearchParams(location.search);
  var q = (params.get("s") || "").trim();
  var page = Math.max(parseInt(params.get("paged"), 10) || 1, 1);

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  document.title = (q ? q + " için arama yaptınız" : "Search results") + " - Tourope";
  document.querySelectorAll(".crums-item.last-item [itemprop=name]").forEach(function (n) {
    n.textContent = "Searching for: " + q;
  });
  document.querySelectorAll('input[name="s"]').forEach(function (i) { i.value = q; });

  // results go straight into <main>, exactly where WordPress printed them
  function render(markup) {
    box.insertAdjacentHTML("beforebegin", markup);
    box.remove();
  }

  function noResults() {
    render(
      "<p>Sorry, but nothing matched your search terms. Please try again with some different keywords.</p>" +
      '<form role="search" method="get" class="search-form" action="/search/"><label class="screen-reader-text">Search for:</label>' +
      '<input type="text" class="search-field" placeholder="Search..." value="' + esc(q) + '" name="s" required/>' +
      '<button type="submit" class="search-submit ion-ios-search-strong"></button></form>');
  }

  function excerpt(text) {
    var words = text.split(/\s+/);
    return words.slice(0, 55).join(" ") + (words.length > 55 ? "&hellip;" : "");
  }

  function fmtDate(iso) {
    if (!iso) return "";
    var d = new Date(iso);
    if (isNaN(d)) return "";
    return d.toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric" });
  }

  function article(d) {
    var img = d.img
      ? '<a href="' + esc(d.url) + '" class="cover-image entry-image-link"><img src="' + esc(d.img) + '" alt="Blog thumbnail">' +
        (d.date ? '<time datetime="' + esc(d.date) + '">' + esc(fmtDate(d.date)) + "</time>" : "") + "</a>"
      : "";
    var body = d.type === "page" ? "<p>" + esc(excerpt(d.text)).replace("&amp;hellip;", "&hellip;") + "</p>" : "";
    return (
      '<div class="blog-article"><article class="' + (d.type === "tour" ? "ht_tour" : d.type) + ' type-' + d.type + ' hentry' + (d.img ? " has-post-thumbnail" : "") + '">' +
      "<div>" + img +
      '<div class="content-wrap"><header class="entry-header"><h2 class="entry-title blog-title"><a href="' + esc(d.url) + '" rel="bookmark">' + esc(d.title) + "</a></h2></header>" +
      '<div class="entry-content">' + body + "</div>" +
      '<footer class="entry-footer"><a href="' + esc(d.url) + '" class="blog-read-more">Read More +<span class="screen-reader-text">about an interesting article to read</span></a></footer>' +
      "</div></div></article></div>"
    );
  }

  /* WordPress paginate_links(): end_size 1, mid_size 1 */
  function pagination(current, total) {
    if (total < 2) return "";
    var href = function (n) { return "/search/?s=" + encodeURIComponent(q) + (n > 1 ? "&paged=" + n : ""); };
    var li = [], dots = false;
    if (current > 1) li.push('<li><a class="prev page-numbers" href="' + href(current - 1) + '"></a></li>');
    for (var n = 1; n <= total; n++) {
      if (n === current) { li.push('<li><span aria-current="page" class="page-numbers current">' + n + "</span></li>"); dots = true; }
      else if (n <= 1 || (n >= current - 1 && n <= current + 1) || n > total - 1) { li.push('<li><a class="page-numbers" href="' + href(n) + '">' + n + "</a></li>"); dots = true; }
      else if (dots) { li.push('<li><span class="page-numbers dots">&hellip;</span></li>'); dots = false; }
    }
    if (current < total) li.push('<li><a class="next page-numbers" href="' + href(current + 1) + '"></a></li>');
    return '<nav class="ht-pagination"><span class="screen-reader-text">Posts pagination</span><ul class="page-numbers">' + li.join("") + "</ul></nav>";
  }

  if (!q) return noResults();

  fetch("/assets/data/search-index.json", { credentials: "same-origin" })
    .then(function (r) { return r.json(); })
    .then(function (docs) {
      var phrase = q.toLowerCase();
      var terms = phrase.split(/\s+/);
      var hits = [];
      docs.forEach(function (d) {
        var title = d.title.toLowerCase();
        var hay = title + " " + d.text.toLowerCase();
        if (!terms.every(function (t) { return hay.indexOf(t) !== -1; })) return;
        // WordPress relevance: phrase in title, then all terms in title, then any term in title, then newest
        var score = title.indexOf(phrase) !== -1 ? 3
          : terms.every(function (t) { return title.indexOf(t) !== -1; }) ? 2
          : terms.some(function (t) { return title.indexOf(t) !== -1; }) ? 1 : 0;
        hits.push({ d: d, score: score });
      });
      hits.sort(function (a, b) { return b.score - a.score || (b.d.date > a.d.date ? 1 : b.d.date < a.d.date ? -1 : 0); });
      if (!hits.length) return noResults();
      var pages = Math.ceil(hits.length / PER_PAGE);
      page = Math.min(page, pages);
      render(hits.slice((page - 1) * PER_PAGE, page * PER_PAGE).map(function (h) { return article(h.d); }).join("") + pagination(page, pages));
    })
    .catch(noResults);
})();
