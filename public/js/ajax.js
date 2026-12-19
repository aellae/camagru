// Shared helper: submit a form with fetch() and read the JSON answer.
// Pages keep working without it, because every form is a normal form first.
(function () {
  'use strict';

  window.ajaxForm = function (form) {
    return fetch(form.action, {
      method: 'POST',
      headers: { Accept: 'application/json', 'X-CSRF-Token': form.elements._csrf.value },
      credentials: 'same-origin',
      body: new URLSearchParams(new FormData(form))
    }).then(function (response) {
      return response.json().then(
        function (body) {
          if (!response.ok) throw new Error(body.error || 'The press jammed. Please try again.');
          return body;
        },
        function () { throw new Error('The press jammed. Please try again.'); }
      );
    });
  };
})();
