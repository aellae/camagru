// Night edition. Runs in the head so the saved choice is applied before the page paints.
// With no saved choice the system setting decides (see the prefers-color-scheme rules in the stylesheet).
(function () {
  'use strict';
  var root = document.documentElement;
  var KEY = 'theme';

  function saved() {
    try { return localStorage.getItem(KEY); } catch (e) { return null; }
  }

  function systemDark() {
    return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  }

  function isDark() {
    var choice = root.getAttribute('data-theme');
    return choice ? choice === 'dark' : systemDark();
  }

  var choice = saved();
  if (choice === 'dark' || choice === 'light') root.setAttribute('data-theme', choice);

  document.addEventListener('DOMContentLoaded', function () {
    var holder = document.querySelector('.account');
    if (!holder) return;
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'theme-toggle';
    function label() {
      button.textContent = isDark() ? 'Day edition' : 'Night edition';
      button.setAttribute('aria-label', isDark() ? 'Switch to the day edition' : 'Switch to the night edition');
    }
    button.addEventListener('click', function () {
      var next = isDark() ? 'light' : 'dark';
      root.setAttribute('data-theme', next);
      try { localStorage.setItem(KEY, next); } catch (e) { /* private mode: the choice lasts for this page only */ }
      label();
    });
    label();
    holder.appendChild(button);
  });
})();
