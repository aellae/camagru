// Studio page: webcam preview, overlay selection, capture and upload.
// Everything works from the markup the server sends; this file only adds the live camera.
(function () {
  'use strict';

  var root = document.querySelector('.studio');
  if (!root) return;

  var csrf = root.dataset.csrf;
  var endpoint = root.dataset.endpoint;
  var form = document.getElementById('studio-form');
  var video = document.getElementById('camera');
  var preview = document.getElementById('overlay-preview');
  var status = document.getElementById('status');
  var capture = document.getElementById('capture');
  var canvas = document.getElementById('snapshot');
  var list = document.getElementById('shots');
  var count = document.getElementById('photo-count');
  var empty = document.getElementById('no-photos');
  var placer = document.getElementById('placer');
  var sizeInput = document.getElementById('overlay-size');
  var sizeOut = document.getElementById('overlay-size-out');
  var resetButton = document.getElementById('overlay-reset');
  var fields = {
    cx: document.getElementById('place-cx'),
    cy: document.getElementById('place-cy'),
    scale: document.getElementById('place-scale')
  };
  var headlineInput = document.getElementById('headline');
  var WIDTH = canvas.width;
  var HEIGHT = canvas.height;
  var stream = null;
  var busy = false;

  function selectedOverlay() {
    return form.querySelector('input[name="overlay"]:checked');
  }

  function setStatus(text) {
    status.textContent = text;
    status.hidden = !text;
  }

  // The capture button stays disabled until an overlay is chosen and the camera is running.
  function sync() {
    var overlay = selectedOverlay();
    preview.hidden = !overlay;
    placer.hidden = !overlay;
    if (overlay) preview.src = '/overlays/' + overlay.value + '.png';
    capture.disabled = !(overlay && stream) || busy;
  }

  form.addEventListener('change', function (event) {
    if (event.target.name === 'overlay') sync();
  });

  function startCamera() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setStatus('This browser cannot open a camera. Upload a PNG instead.');
      return;
    }
    navigator.mediaDevices
      .getUserMedia({ video: { width: { ideal: WIDTH }, height: { ideal: HEIGHT }, facingMode: 'user' }, audio: false })
      .then(function (media) {
        stream = media;
        video.srcObject = media;
        return video.play();
      })
      .then(function () {
        setStatus('');
        sync();
      })
      .catch(function () {
        stream = null;
        setStatus('The camera is not available. Allow access in your browser, or upload a PNG instead.');
        sync();
      });
  }

  // The live view approximates each printing process with a CSS filter. The real one runs on the server.
  var LOOKS = { none: '', sepia: 'sepia(1)', mono: 'grayscale(1) contrast(1.15)', halftone: 'grayscale(1) contrast(1.8)' };
  var frame = document.querySelector('.viewfinder__frame');
  form.addEventListener('change', function (event) {
    if (event.target.name === 'filter') frame.style.filter = LOOKS[event.target.value] || '';
  });

  // --- Overlay placement ---------------------------------------------------------------------
  // The overlay is drawn at `scale` times its size with its centre at (cx, cy), both as fractions of
  // the frame. The server applies exactly the same numbers to the final photograph.
  var MIN_SCALE = 0.25;
  var MAX_SCALE = 3;
  var place = { cx: 0.5, cy: 0.5, scale: 1 };

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function round(value) {
    return Math.round(value * 10000) / 10000;
  }

  function applyPlace() {
    place.cx = round(clamp(place.cx, 0, 1));
    place.cy = round(clamp(place.cy, 0, 1));
    place.scale = round(clamp(place.scale, MIN_SCALE, MAX_SCALE));
    preview.style.left = place.cx * 100 + '%';
    preview.style.top = place.cy * 100 + '%';
    preview.style.width = place.scale * 100 + '%';
    fields.cx.value = String(place.cx);
    fields.cy.value = String(place.cy);
    fields.scale.value = String(place.scale);
    sizeInput.value = String(Math.round(place.scale * 100));
    sizeOut.textContent = Math.round(place.scale * 100) + '%';
  }

  var pointers = {};
  var gesture = null;

  function pointerList() {
    return Object.keys(pointers).map(function (id) { return pointers[id]; });
  }

  function beginGesture() {
    var list = pointerList();
    if (!list.length) {
      gesture = null;
      return;
    }
    gesture = { cx: place.cx, cy: place.cy, scale: place.scale, x: list[0].x, y: list[0].y };
    if (list.length > 1) gesture.distance = Math.hypot(list[0].x - list[1].x, list[0].y - list[1].y);
  }

  preview.addEventListener('pointerdown', function (event) {
    event.preventDefault();
    preview.focus();
    preview.setPointerCapture(event.pointerId);
    pointers[event.pointerId] = { x: event.clientX, y: event.clientY };
    beginGesture();
  });

  preview.addEventListener('pointermove', function (event) {
    if (!pointers[event.pointerId] || !gesture) return;
    pointers[event.pointerId] = { x: event.clientX, y: event.clientY };
    var list = pointerList();
    var box = preview.parentNode.getBoundingClientRect();
    if (list.length > 1 && gesture.distance) {
      var distance = Math.hypot(list[0].x - list[1].x, list[0].y - list[1].y);
      place.scale = gesture.scale * (distance / gesture.distance);
    } else {
      place.cx = gesture.cx + (list[0].x - gesture.x) / box.width;
      place.cy = gesture.cy + (list[0].y - gesture.y) / box.height;
    }
    applyPlace();
  });

  function endPointer(event) {
    delete pointers[event.pointerId];
    beginGesture();
  }
  preview.addEventListener('pointerup', endPointer);
  preview.addEventListener('pointercancel', endPointer);

  // Mouse wheel over the overlay resizes it.
  preview.addEventListener('wheel', function (event) {
    event.preventDefault();
    place.scale *= event.deltaY < 0 ? 1.05 : 1 / 1.05;
    applyPlace();
  }, { passive: false });

  // Keyboard: arrows move, plus and minus resize.
  preview.addEventListener('keydown', function (event) {
    var step = event.shiftKey ? 0.1 : 0.02;
    var handled = true;
    if (event.key === 'ArrowLeft') place.cx -= step;
    else if (event.key === 'ArrowRight') place.cx += step;
    else if (event.key === 'ArrowUp') place.cy -= step;
    else if (event.key === 'ArrowDown') place.cy += step;
    else if (event.key === '+' || event.key === '=') place.scale *= 1.1;
    else if (event.key === '-') place.scale /= 1.1;
    else handled = false;
    if (handled) {
      event.preventDefault();
      applyPlace();
    }
  });

  sizeInput.addEventListener('input', function () {
    place.scale = Number(sizeInput.value) / 100;
    applyPlace();
  });

  resetButton.addEventListener('click', function () {
    place = { cx: 0.5, cy: 0.5, scale: 1 };
    applyPlace();
  });

  // Draws the current video frame, mirrored like the preview and cropped to 4:3 like the server does.
  function snapshot() {
    var vw = video.videoWidth;
    var vh = video.videoHeight;
    var sw = vw;
    var sh = (vw * HEIGHT) / WIDTH;
    if (sh > vh) {
      sh = vh;
      sw = (vh * WIDTH) / HEIGHT;
    }
    var context = canvas.getContext('2d');
    context.save();
    context.translate(WIDTH, 0);
    context.scale(-1, 1);
    context.drawImage(video, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, 0, WIDTH, HEIGHT);
    context.restore();
    return new Promise(function (resolve) {
      canvas.toBlob(resolve, 'image/png');
    });
  }

  function addPhoto(photo) {
    var item = document.createElement('li');
    item.className = 'shot';

    var img = document.createElement('img');
    img.src = photo.url;
    img.width = 160;
    img.height = 120;
    if (photo.headline) {
      img.alt = photo.headline + ', your photograph';
      img.title = photo.headline;
    }
    var date = new Date(photo.createdAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }) + ' UTC';
    img.alt = 'Your photograph from ' + date;

    var bar = document.createElement('div');
    bar.className = 'shot__bar';
    var time = document.createElement('time');
    time.dateTime = photo.createdAt;
    time.title = date;
    time.textContent = new Date(photo.createdAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });

    var del = document.createElement('form');
    del.action = photo.deleteUrl;
    del.method = 'post';
    del.dataset.confirm = 'Delete this photograph for good?';
    var token = document.createElement('input');
    token.type = 'hidden';
    token.name = '_csrf';
    token.value = csrf;
    var button = document.createElement('button');
    button.className = 'shot__delete';
    button.type = 'submit';
    button.textContent = 'Delete';
    del.appendChild(token);
    del.appendChild(button);

    bar.appendChild(time);
    bar.appendChild(del);
    item.appendChild(img);
    item.appendChild(bar);
    list.insertBefore(item, list.firstChild);
    count.textContent = String(list.children.length);
    empty.hidden = true;
  }

  capture.addEventListener('click', function () {
    var overlay = selectedOverlay();
    if (!overlay || !stream || busy) return;
    busy = true;
    sync();
    setStatus('Developing your photograph…');

    snapshot()
      .then(function (blob) {
        var data = new FormData();
        data.append('overlay', overlay.value);
        data.append('headline', headlineInput.value);
        data.append('filter', form.querySelector('input[name="filter"]:checked').value);
        data.append('cx', fields.cx.value);
        data.append('cy', fields.cy.value);
        data.append('scale', fields.scale.value);
        data.append('image', blob, 'capture.png');
        return fetch(endpoint, {
          method: 'POST',
          headers: { 'X-CSRF-Token': csrf, Accept: 'application/json' },
          credentials: 'same-origin',
          body: data
        });
      })
      .then(function (response) {
        return response.json().then(function (body) {
          if (!response.ok) throw new Error(body.error || 'The press jammed. Please try again.');
          return body;
        });
      })
      .then(function (photo) {
        addPhoto(photo);
        headlineInput.value = '';
        setStatus('Photograph filed. It is now in the public gallery.');
      })
      .catch(function (error) {
        setStatus(error.message || 'The press jammed. Please try again.');
      })
      .then(function () {
        busy = false;
        sync();
      });
  });

  // Deleting a photograph (server-rendered or newly added): ask first, then remove it from the list without reloading.
  list.addEventListener('submit', function (event) {
    var form = event.target;
    if (form.dataset.confirm && !window.confirm(form.dataset.confirm)) {
      event.preventDefault();
      return;
    }
    if (!window.ajaxForm) return; // plain form post still works
    event.preventDefault();
    window.ajaxForm(form)
      .then(function () {
        var item = form.closest('.shot');
        item.parentNode.removeChild(item);
        count.textContent = String(list.children.length);
        empty.hidden = list.children.length > 0;
        setStatus('Photograph deleted.');
      })
      .catch(function (error) { setStatus(error.message); });
  });

  window.addEventListener('pagehide', function () {
    if (stream) stream.getTracks().forEach(function (track) { track.stop(); });
  });

  applyPlace();
  sync();
  startCamera();
})();
