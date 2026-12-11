/*
 * Static replacement for Contact Form 7's front-end script.
 *
 * Keeps CF7's markup, CSS classes and messages so the forms look and behave
 * as before, but posts to /mail/send.php (SMTP mailer) instead of the
 * WordPress REST API.
 */
(function () {
  "use strict";

  var ENDPOINT = "/mail/send.php";
  var MSG = {
    sent: "Thank you for your message. It has been sent.",
    failed: "There was an error trying to send your message. Please try again later.",
    invalid: "One or more fields have an error. Please check and try again.",
    required: "Please fill out this field.",
    email: "Please enter an email address.",
    number: "Please enter a number.",
    tooSmall: "This field has a too small number.",
    tooLarge: "This field has a too large number.",
    tooLong: "This field has a too long input."
  };

  function clearErrors(form) {
    form.querySelectorAll(".wpcf7-not-valid-tip").forEach(function (n) { n.remove(); });
    form.querySelectorAll(".wpcf7-not-valid").forEach(function (n) {
      n.classList.remove("wpcf7-not-valid");
      n.setAttribute("aria-invalid", "false");
    });
  }

  function markInvalid(control, message) {
    control.classList.add("wpcf7-not-valid");
    control.setAttribute("aria-invalid", "true");
    var wrap = control.closest(".wpcf7-form-control-wrap") || control.parentNode;
    if (wrap.querySelector(".wpcf7-not-valid-tip")) return;
    var tip = document.createElement("span");
    tip.className = "wpcf7-not-valid-tip";
    tip.setAttribute("aria-hidden", "true");
    tip.textContent = message;
    wrap.appendChild(tip);
  }

  function validate(form) {
    var errors = [];
    form.querySelectorAll(".wpcf7-form-control:not(.wpcf7-submit)").forEach(function (el) {
      if (!el.name) return;
      var v = (el.value || "").trim();
      var required = el.classList.contains("wpcf7-validates-as-required") || el.getAttribute("aria-required") === "true";
      if (el.type === "checkbox" || el.type === "radio") return;
      if (required && !v) return errors.push([el, MSG.required]);
      if (!v) return;
      if (el.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return errors.push([el, MSG.email]);
      if (el.type === "number") {
        var n = Number(v);
        if (isNaN(n)) return errors.push([el, MSG.number]);
        if (el.min !== "" && n < Number(el.min)) return errors.push([el, MSG.tooSmall]);
        if (el.max !== "" && n > Number(el.max)) return errors.push([el, MSG.tooLarge]);
      }
      var max = parseInt(el.getAttribute("maxlength"), 10);
      if (max && v.length > max) return errors.push([el, MSG.tooLong]);
    });
    // CF7 acceptance boxes that are not marked optional must be ticked
    form.querySelectorAll(".wpcf7-acceptance:not(.optional) input[type=checkbox]").forEach(function (el) {
      if (!el.checked) errors.push([el, MSG.required]);
    });
    return errors;
  }

  function setStatus(form, status, message) {
    ["init", "submitting", "sent", "failed", "invalid", "spam", "unaccepted", "aborted"].forEach(function (s) {
      form.classList.remove(s);
    });
    form.classList.add(status);
    form.setAttribute("data-status", status);
    var out = form.querySelector(".wpcf7-response-output");
    if (out) {
      out.textContent = message || "";
      out.setAttribute("aria-hidden", message ? "false" : "true");
    }
    var sr = form.parentNode.querySelector(".screen-reader-response [role=status]");
    if (sr) sr.textContent = message || "";
  }

  function init(form) {
    var wrapper = form.closest(".wpcf7");
    if (wrapper) wrapper.classList.replace("no-js", "js");

    var submit = form.querySelector(".wpcf7-submit");
    if (submit && submit.classList.contains("has-spinner") && !form.querySelector(".wpcf7-spinner")) {
      var sp = document.createElement("span");
      sp.className = "wpcf7-spinner";
      submit.insertAdjacentElement("afterend", sp);
    }

    // simple honeypot: humans never see or fill it
    var hp = document.createElement("input");
    hp.type = "text"; hp.name = "_hp_website"; hp.tabIndex = -1; hp.autocomplete = "off";
    hp.setAttribute("aria-hidden", "true");
    hp.style.cssText = "position:absolute!important;left:-9999px!important;width:1px;height:1px;opacity:0";
    form.appendChild(hp);

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (form.classList.contains("submitting")) return;
      clearErrors(form);
      var errors = validate(form);
      if (errors.length) {
        errors.forEach(function (x) { markInvalid(x[0], x[1]); });
        setStatus(form, "invalid", MSG.invalid);
        errors[0][0].focus();
        return;
      }

      var fd = new FormData(form);
      fd.append("_page_url", location.href);
      fd.append("_page_title", document.title);
      setStatus(form, "submitting", "");

      fetch(ENDPOINT, { method: "POST", body: fd, credentials: "same-origin", headers: { Accept: "application/json" } })
        .then(function (r) { return r.json().catch(function () { return { status: "mail_failed" }; }); })
        .then(function (res) {
          if (res.status === "mail_sent") {
            setStatus(form, "sent", res.message || MSG.sent);
            form.reset();
          } else if (res.status === "validation_failed") {
            (res.invalid_fields || []).forEach(function (f) {
              var el = form.querySelector('[name="' + f.field + '"]');
              if (el) markInvalid(el, f.message);
            });
            setStatus(form, "invalid", res.message || MSG.invalid);
          } else {
            setStatus(form, "failed", res.message || MSG.failed);
          }
        })
        .catch(function () { setStatus(form, "failed", MSG.failed); });
    });
  }

  function start() {
    document.querySelectorAll("form.wpcf7-form").forEach(init);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
