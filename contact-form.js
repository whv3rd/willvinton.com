/* Contact forms → Klaviyo.
 *
 * Every contact form on willvinton.com (home, /advisory/, /fractional/, /labs/) loads this. Each send
 * records a "Submitted Contact Form" event in Klaviyo (account "Springspot AI", the same
 * one Springspot uses), through the browser-safe Create Client Event endpoint with the
 * PUBLIC site key. That creates or updates the person's profile (email, name), never
 * changes their marketing consent, and triggers the Klaviyo flow that emails Will.
 * Springspot Security sends the same event from its own build (src/lib/klaviyo.ts).
 *
 * Markup:
 *   <form data-contact-form data-site="willvinton.com" data-track-form="home_contact"
 *         data-track-form-name="..." [data-lead-source="..."] novalidate>
 *     <div data-fields> ...fields... <button type="submit"> <p data-status role="status"> </div>
 *     <div data-sent tabindex="-1" hidden>Thanks</div>
 *     <div data-failed tabindex="-1" role="alert" hidden>Couldn't send: email instead</div>
 *   Fields: first_name, last_name, email go on the profile; data-profile="organization"
 *   (or "title") puts another field on the profile too. Every other named field is an event
 *   property. data-required="Error text" makes a field required; its error shows in
 *   [data-error-for="<name>"]. A [data-honeypot] input catches bots.
 *
 * Analytics (via /analytics.js): form_error per failed field, form_submit + generate_lead
 * on success, form_error submit_failed if Klaviyo can't be reached. Never what was typed.
 */
(function () {
  var SITE_KEY = 'TRKcd8'; // Klaviyo public site key (company_id): public by design.
  var ENDPOINT = 'https://a.klaviyo.com/client/events?company_id=' + SITE_KEY;
  var METRIC = 'Submitted Contact Form';
  var EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  var PROFILE = { first_name: 1, last_name: 1, email: 1 };

  function track(e, p) {
    try { if (window.wvTrack) window.wvTrack(e, p); } catch (x) {}
  }

  function init(form) {
    var info = {
      form_id: form.getAttribute('data-track-form') || 'contact',
      form_name: form.getAttribute('data-track-form-name') || 'Contact form'
    };
    var leadSource = form.getAttribute('data-lead-source') || info.form_id;
    var submit = form.querySelector('[type="submit"]');
    var status = form.querySelector('[data-status]');
    var sending = false;

    function fields() {
      return Array.prototype.filter.call(form.elements, function (f) {
        return f.name && !f.hasAttribute('data-honeypot') && f.type !== 'submit';
      });
    }
    function val(f) { return (f.value || '').trim(); }
    function setErr(f, msg) {
      f.setAttribute('aria-invalid', msg ? 'true' : 'false');
      var slot = form.querySelector('[data-error-for="' + f.name + '"]');
      if (slot) { slot.textContent = msg || ''; slot.hidden = !msg; }
    }
    function problem(f) {
      var v = val(f);
      if (!v && f.hasAttribute('data-required')) return [f.getAttribute('data-required'), 'required'];
      if (v && f.type === 'email' && !EMAIL.test(v)) return ['Enter a valid email address, like name@example.com.', 'invalid_format'];
      return null;
    }

    // Clear an error as soon as the field is fixed.
    form.addEventListener('input', function (e) {
      var f = e.target;
      if (f.getAttribute && f.getAttribute('aria-invalid') === 'true' && !problem(f)) setErr(f, '');
    });

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (sending) return;
      var first = null;
      fields().forEach(function (f) {
        var p = problem(f);
        setErr(f, p ? p[0] : '');
        if (p) {
          track('form_error', { form_id: info.form_id, form_name: info.form_name, field_name: f.name, error_type: p[1] });
          if (!first) first = f;
        }
      });
      if (first) { first.focus(); return; }

      var profile = {}, props = {
        site: form.getAttribute('data-site') || 'willvinton.com',
        form_id: info.form_id,
        page_url: location.origin + location.pathname
      };
      fields().forEach(function (f) {
        var v = val(f);
        if (!v) return;
        if (PROFILE[f.name]) profile[f.name] = f.name === 'email' ? v.toLowerCase() : v;
        else if (f.getAttribute('data-profile')) { profile[f.getAttribute('data-profile')] = v; props[f.name] = v; }
        else props[f.name] = v;
      });

      var honey = form.querySelector('[data-honeypot]');
      sending = true;
      submit.disabled = true;
      submit.setAttribute('aria-busy', 'true');
      if (status) status.textContent = 'Sending…';

      function finish(ok) {
        sending = false;
        submit.disabled = false;
        submit.removeAttribute('aria-busy');
        if (status) status.textContent = '';
        if (ok) {
          if (!(honey && honey.value)) {
            track('form_submit', info);
            track('generate_lead', { lead_source: leadSource, form_id: info.form_id });
          }
          form.reset();
          var box = form.querySelector('[data-fields]');
          if (box) box.hidden = true;
          var sent = form.querySelector('[data-sent]');
          sent.hidden = false;
          sent.focus();
        } else {
          track('form_error', { form_id: info.form_id, form_name: info.form_name, field_name: 'form', error_type: 'submit_failed' });
          var failed = form.querySelector('[data-failed]');
          failed.hidden = false;
          failed.focus();
        }
      }

      if (honey && honey.value) { finish(true); return; } // a bot: thank it, send nothing

      var body = {
        data: {
          type: 'event',
          attributes: {
            properties: props,
            metric: { data: { type: 'metric', attributes: { name: METRIC } } },
            profile: { data: { type: 'profile', attributes: profile } }
          }
        }
      };
      var ctrl = 'AbortController' in window ? new AbortController() : null;
      var timer = ctrl && setTimeout(function () { ctrl.abort(); }, 10000);
      fetch(ENDPOINT, {
        method: 'POST',
        headers: { accept: 'application/vnd.api+json', 'content-type': 'application/vnd.api+json', revision: '2026-01-15' },
        body: JSON.stringify(body),
        signal: ctrl ? ctrl.signal : undefined
      }).then(function (r) {
        clearTimeout(timer);
        finish(r.ok);
      }, function () {
        clearTimeout(timer);
        finish(false);
      });
    });
  }

  function start() {
    Array.prototype.forEach.call(document.querySelectorAll('form[data-contact-form]'), init);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
