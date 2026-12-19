// Gallery and photograph pages: likes and comments without reloading.
(function () {
  'use strict';
  if (!window.ajaxForm || !window.fetch) return;

  function plural(n, word) { return n + ' ' + word + (n === 1 ? '' : 's'); }

  // The like button flips between Like and Unlike, and the form points at the opposite action.
  // A photograph can appear twice on the front page (weekly slot and list), so every copy is updated.
  function showLike(clicked, state) {
    var copies = document.querySelectorAll('form[data-like][data-photo="' + clicked.dataset.photo + '"]');
    for (var i = 0; i < copies.length; i++) showOneLike(copies[i], state);
  }

  function showOneLike(form, state) {
    var button = form.querySelector('button');
    button.textContent = '\u2766 ' + (state.liked ? 'Applauded' : 'Applaud') + ' \u00b7 ' + state.likes;
    button.classList.toggle('like__btn--on', state.liked);
    button.setAttribute('aria-pressed', state.liked ? 'true' : 'false');
    form.action = form.action.replace(/\/(un)?like$/, state.liked ? '/unlike' : '/like');
    var holder = form.closest('.plate, .print');
    var count = holder.querySelector('[data-likes]');
    if (count) count.textContent = plural(state.likes, 'like');
  }

  function say(el, text) {
    if (!el) return;
    el.textContent = text;
    el.hidden = !text;
  }

  document.addEventListener('submit', function (event) {
    var form = event.target;
    if (form.hasAttribute('data-like')) {
      event.preventDefault();
      var button = form.querySelector('button');
      if (button.disabled) return;
      button.disabled = true;
      window.ajaxForm(form)
        .then(function (state) { showLike(form, state); })
        .catch(function () { form.submit(); }) // anything odd: fall back to the plain form
        .then(function () { button.disabled = false; });
    } else if (form.hasAttribute('data-delete-comment')) {
      event.preventDefault();
      // First press turns Delete into "Really delete?" with a Cancel beside it; it relaxes after 5 seconds.
      if (!form.classList.contains('armed')) {
        armDelete(form);
        return;
      }
      if (form.dataset.busy) return; // a second press would delete an already deleted comment: 404
      form.dataset.busy = '1';
      var item = form.closest('.letter');
      window.ajaxForm(form)
        .then(function (result) {
          item.remove();
          document.getElementById('comment-count').textContent = String(result.count);
          document.getElementById('no-letters').hidden = result.count > 0;
          say(document.getElementById('comment-msg'), ''); // an old "published" message must not outlive the comment
        })
        .catch(function () { form.submit(); });
    } else if (form.id === 'comment-form') {
      event.preventDefault();
      var box = form.elements.body;
      var msg = document.getElementById('comment-msg');
      var send = form.querySelector('button[type=submit]');
      if (send.disabled) return;
      send.disabled = true;
      window.ajaxForm(form)
        .then(function (result) {
          addLetter(result.comment);
          document.getElementById('comment-count').textContent = String(result.count);
          document.getElementById('no-letters').hidden = true;
          box.value = '';
          say(msg, 'Your comment has been published.');
        })
        .catch(function (error) { say(msg, error.message); })
        .then(function () { send.disabled = false; });
    }
  });

  document.addEventListener('input', function (event) {
    var msg = document.getElementById('comment-msg');
    if (msg && event.target.id === 'body') say(msg, '');
  });

  function armDelete(form) {
    var button = form.querySelector('button[type=submit]');
    var cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.textContent = 'Cancel';
    var timeout;
    function disarm() {
      clearTimeout(timeout);
      form.classList.remove('armed');
      button.textContent = 'Delete';
      if (cancel.parentNode) cancel.parentNode.removeChild(cancel);
    }
    form.classList.add('armed');
    button.textContent = 'Really delete?';
    cancel.addEventListener('click', disarm);
    form.appendChild(cancel);
    timeout = setTimeout(disarm, 5000);
  }

  // Builds the new comment with textContent only, so nothing typed can become markup.
  function addLetter(c) {
    var li = document.createElement('li');
    li.className = 'letter';
    var body = document.createElement('p');
    body.className = 'letter__body';
    body.textContent = c.body;
    var by = document.createElement('p');
    by.className = 'letter__by';
    var name = document.createElement('strong');
    name.textContent = c.username;
    var time = document.createElement('time');
    time.dateTime = c.createdAt;
    time.textContent = c.when;
    by.appendChild(document.createTextNode('— '));
    by.appendChild(name);
    by.appendChild(document.createTextNode(', '));
    by.appendChild(time);
    // You wrote it, so you can delete it: reuse the page's CSRF token and the comment form's photo path.
    var csrf = document.querySelector('#comment-form [name=_csrf]');
    var photoPath = document.getElementById('comment-form').getAttribute('action').replace(/\/comments$/, '');
    if (csrf && c.id) {
      var del = document.createElement('form');
      del.className = 'letter__delete';
      del.method = 'post';
      del.action = photoPath + '/comments/' + c.id + '/delete';
      del.setAttribute('data-delete-comment', '');
      var token = document.createElement('input');
      token.type = 'hidden'; token.name = '_csrf'; token.value = csrf.value;
      var btn = document.createElement('button');
      btn.type = 'submit'; btn.textContent = 'Delete';
      del.appendChild(token); del.appendChild(btn);
      by.appendChild(document.createTextNode(' '));
      by.appendChild(del);
    }
    li.appendChild(body);
    li.appendChild(by);
    document.getElementById('letters').appendChild(li);
  }

  // Infinite scroll: when the end of the list comes into view, fetch the next page of cards.
  // The numbered links stay in the page for browsers without IntersectionObserver or without scripts.
  var plates = document.getElementById('plates');
  var pager = document.getElementById('pager');
  var status = document.getElementById('scroll-status');
  if (plates && 'IntersectionObserver' in window && plates.dataset.next) {
    var next = Number(plates.dataset.next);
    var loading = false;
    var sentinel = document.createElement('div');
    sentinel.setAttribute('aria-hidden', 'true');
    plates.parentNode.insertBefore(sentinel, status);
    if (pager) pager.hidden = true;

    var finish = function (text) {
      observer.disconnect();
      sentinel.remove();
      say(status, text);
    };

    var more = function () {
      if (loading || !next) return;
      loading = true;
      say(status, 'Fetching older editions\u2026');
      fetch((plates.dataset.base || '/') + '?page=' + next, { headers: { Accept: 'application/json' }, credentials: 'same-origin' })
        .then(function (response) {
          if (!response.ok) throw new Error('failed');
          return response.json();
        })
        .then(function (page) {
          var shelf = document.createElement('template');
          shelf.innerHTML = page.html; // markup produced and escaped by our own server
          plates.appendChild(shelf.content);
          next = page.next;
          loading = false;
          if (!next) finish('That is every photograph on file.');
          else say(status, '');
        })
        .catch(function () {
          // Could not load: bring back the numbered links so nothing is lost.
          if (pager) pager.hidden = false;
          finish('');
        });
    };

    var observer = new IntersectionObserver(function (entries) {
      if (entries.some(function (e) { return e.isIntersecting; })) more();
    }, { rootMargin: '300px' });
    observer.observe(sentinel);
  }

  // Sharing: copy the link, and offer the device's own share sheet when the browser has one.
  var copy = document.getElementById('share-copy');
  if (copy) {
    var field = document.getElementById('share-url');
    var note = document.getElementById('share-msg');
    field.addEventListener('focus', function () { field.select(); });

    copy.addEventListener('click', function () {
      field.select();
      var done = function () { say(note, 'Link copied.'); };
      var failed = function () { say(note, 'Press Ctrl+C (or Cmd+C) to copy the selected link.'); };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(field.value).then(done, failed);
      } else {
        try { document.execCommand('copy') ? done() : failed(); } catch (e) { failed(); }
      }
    });

    var nativeShare = document.getElementById('share-native');
    if (navigator.share) {
      nativeShare.parentNode.hidden = false;
      nativeShare.addEventListener('click', function () {
        // A closed share sheet rejects the promise; that is not an error worth showing.
        navigator.share({ title: nativeShare.dataset.title, url: nativeShare.dataset.url }).catch(function () {});
      });
    }
  }
})();
