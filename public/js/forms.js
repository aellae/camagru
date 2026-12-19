// Form polish on every page: a Show/Hide button on password fields, and the password rules
// ticking off as you type. Forms work the same without this file.
(function () {
  'use strict';

  var RULES = [
    function (v) { return v.length >= 8; },
    function (v) { return /[A-ZÀ-Þ]/.test(v); },
    function (v) { return /[0-9]/.test(v); },
    function (v) { return /[^A-Za-z0-9À-ɏ\s]/.test(v); }
  ];

  function addToggle(input) {
    var wrap = document.createElement('div');
    wrap.className = 'pw';
    input.parentNode.insertBefore(wrap, input);
    wrap.appendChild(input);
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'pw__toggle';
    button.textContent = 'Show';
    button.setAttribute('aria-pressed', 'false');
    button.setAttribute('aria-label', 'Show password');
    button.addEventListener('click', function () {
      var show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      button.textContent = show ? 'Hide' : 'Show';
      button.setAttribute('aria-pressed', show ? 'true' : 'false');
      button.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    });
    wrap.appendChild(button);
  }

  function watchRules(list) {
    var form = list.closest('form');
    var input = form && form.querySelector('input[autocomplete="new-password"]');
    if (!input) return;
    var items = list.querySelectorAll('li');
    if (items.length !== RULES.length) return;
    function update() {
      for (var i = 0; i < items.length; i++) {
        items[i].classList.toggle('rules__met', RULES[i](input.value));
      }
    }
    input.addEventListener('input', update);
    update();
  }

  // Live checks on the subscription form: same rules as the server, shown under the field.
  var CHECKS = {
    username: function (v) { return /^[A-Za-z0-9_]{3,30}$/.test(v) ? null : 'Use 3 to 30 letters, numbers or underscores.'; },
    email: function (v) { return v.length <= 254 && /^[^\s@<>]{1,64}@[^\s@<>]+\.[^\s@<>]{2,}$/.test(v) ? null : 'Enter a valid email address.'; }
  };

  function watchLive(input) {
    var check = CHECKS[input.dataset.live];
    var wrap = input.closest('.field');
    if (!check || !wrap) return;
    var hint = wrap.querySelector('.field__hint');
    var touched = false;
    function show() {
      var message = input.value ? check(input.value.trim()) : null;
      var error = wrap.querySelector('.field__error');
      if (!message) {
        if (error) error.remove();
        wrap.classList.remove('field--error');
        input.removeAttribute('aria-invalid');
        if (hint) hint.hidden = false;
        return;
      }
      if (!error) {
        error = document.createElement('p');
        error.className = 'field__error';
        error.id = input.id + '-error';
        wrap.appendChild(error);
      }
      error.textContent = message;
      wrap.classList.add('field--error');
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', error.id);
      if (hint) hint.hidden = true;
    }
    input.addEventListener('blur', function () { touched = true; show(); });
    input.addEventListener('input', function () { if (touched) show(); });
  }

  var live = document.querySelectorAll('input[data-live]');
  for (var k = 0; k < live.length; k++) watchLive(live[k]);

  var inputs = document.querySelectorAll('input[type="password"]');
  for (var i = 0; i < inputs.length; i++) addToggle(inputs[i]);
  var lists = document.querySelectorAll('ul.rules');
  for (var j = 0; j < lists.length; j++) watchRules(lists[j]);
})();
