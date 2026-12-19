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
    var date = new Date(photo.createdAt).toLocaleString();
    img.alt = 'Your photograph from ' + date;

    var bar = document.createElement('div');
    bar.className = 'shot__bar';
    var time = document.createElement('time');
    time.dateTime = photo.createdAt;
    time.title = date;
    time.textContent = new Date(photo.createdAt).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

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

  sync();
  startCamera();
})();
