// Script of /share, inlined by SharePage.astro (which allows it, and nothing else, in the page's
// CSP). What follows the `#` is a secret: it is read here and goes only to the clipboard or to the
// NoteFlow app, when the visitor asks. Never write it to the DOM (not even in an `href`), to storage
// nor to a request.
(function () {
  var root = document.documentElement;
  try {
    var theme = localStorage.getItem('noteflow:web-theme');
    if (theme === 'light' || theme === 'dark') root.setAttribute('data-theme', theme);
  } catch (e) { /* private mode */ }

  // Shows the button that opens the app, which is an Android intent.
  if (/Android/i.test(navigator.userAgent)) root.setAttribute('data-android', '');

  // Same shape as readInvite() in electron/sharedInvites.ts of the app.
  function token() {
    var text = location.hash.slice(1);
    try { text = decodeURIComponent(text); } catch (e) { /* not an encoded text */ }
    text = text.replace(/[\u200b-\u200f\u2060\ufeff]/g, '').trim();
    return { any: text !== '', valid: /^[A-Za-z0-9_-]{43}$/.test(text) ? text : null };
  }
  // Set before the first paint: the page's CSS shows only the texts of this state.
  function look() {
    var t = token();
    root.setAttribute('data-invite', t.valid ? 'ready' : t.any ? 'broken' : 'none');
  }
  look();
  window.addEventListener('hashchange', look);

  // Where the clipboard API is missing or refused (some in-app browsers).
  function copyByCommand(text) {
    var done = false;
    function fill(e) { e.clipboardData.setData('text/plain', text); e.preventDefault(); done = true; }
    document.addEventListener('copy', fill);
    try { document.execCommand('copy'); } catch (e) { /* not supported */ }
    document.removeEventListener('copy', fill);
    return done;
  }

  document.addEventListener('DOMContentLoaded', function () {
    var button = document.querySelector('[data-copy]');
    var said = document.querySelector('[data-copy-said]');
    var state = 'idle';
    var timer = 0;
    function say(next) {
      state = next;
      button.setAttribute('data-state', state);
      said.textContent = said.getAttribute('data-' + state) || '';
      clearTimeout(timer);
      if (state === 'done') timer = setTimeout(function () { say('idle'); }, 4000);
      if (state === 'opening') timer = setTimeout(function () { say(document.visibilityState === 'visible' ? 'unopened' : 'idle'); }, 2000);
    }
    window.addEventListener('hashchange', function () { say('idle'); });
    button.addEventListener('click', function () {
      var t = token().valid;
      if (!t) return;
      var link = button.getAttribute('data-copy') + '#' + t;
      function fallback() { say(copyByCommand(link) ? 'done' : 'failed'); }
      if (!navigator.clipboard) { fallback(); return; }
      navigator.clipboard.writeText(link).then(function () { say('done'); }, fallback);
    });

    // Android splits an intent: address at its last `#`, so the app gets noteflow://share#<token>.
    // Naming the package keeps the token from another app that claims the same scheme.
    document.querySelector('[data-open-app]').addEventListener('click', function () {
      var t = token().valid;
      if (!t) return;
      say('opening');
      location.href = 'intent://share#' + t + '#Intent;scheme=noteflow;package=com.yagoidz.noteflow;end';
    });
    // The page goes to the background when the app opens, even late: nothing to say on coming back.
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden' && (state === 'opening' || state === 'unopened')) say('idle');
    });

    // The other language keeps the invitation: a fragment stays in the browser when navigating.
    var lang = document.querySelector('[data-lang]');
    lang.addEventListener('click', function (e) {
      if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      location.assign(lang.href + location.hash);
    });
  });
})();
