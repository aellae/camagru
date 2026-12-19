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

  var inputs = document.querySelectorAll('input[type="password"]');
  for (var i = 0; i < inputs.length; i++) addToggle(inputs[i]);
  var lists = document.querySelectorAll('ul.rules');
  for (var j = 0; j < lists.length; j++) watchRules(lists[j]);
})();
