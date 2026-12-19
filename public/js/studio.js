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
  var hint = document.getElementById('capture-hint');
  var dragHint = document.getElementById('drag-hint');
  var countdown = document.getElementById('countdown');
  var flash = document.getElementById('flash');
  var timer = document.getElementById('timer');
  var fileInput = document.getElementById('image');
  var uploadPreview = document.getElementById('upload-preview');
  var uploadCard = document.getElementById('upload-card');
  var uploadName = document.getElementById('upload-name');
  var uploadSend = document.getElementById('upload-send');
  var uploadClear = document.getElementById('upload-clear');
  var uploadError = document.getElementById('upload-error');
  var MAX_UPLOAD = 8 * 1024 * 1024;
  var MAX_SOURCE = 25 * 1024 * 1024; // JPEG and friends are shrunk and converted before sending
  var MAX_SIDE = 2000;

  // canvas.toBlob where it exists, a data URL decoded by hand in older browsers.
  function toBlobPng(c, done) {
    if (c.toBlob) { c.toBlob(done, 'image/png'); return; }
    var bin = atob(c.toDataURL('image/png').split(',')[1]);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    done(new Blob([bytes], { type: 'image/png' }));
  }
  var result = document.getElementById('result');
  var resultImg = document.getElementById('result-img');
  var resultView = document.getElementById('result-view');
  var resultAgain = document.getElementById('result-again');
  var cameraFailed = false;
  var uploadUrl = null;
  var hintShown = false;
  var counting = false;
  var portrait = false;
  var WIDTH = canvas.width;
  var HEIGHT = canvas.height;
  var stream = null;
  var facing = 'user';
  var flip = document.getElementById('flip');
  var busy = false;
  // Newsreels: CLIP_FRAMES frames, one every CLIP_DELAY ms, at half the photograph's size.
  var CLIP_FRAMES = Number(root.dataset.clipFrames) || 16;
  var CLIP_DELAY = Number(root.dataset.clipDelay) || 125;
  var recording = false;
  var recordingBadge = document.getElementById('recording');
  var recordingLeft = document.getElementById('recording-left');
  var reelProgress = document.getElementById('reel-progress');
  var notice = document.getElementById('shutter-notice');

  function filming() {
    var picked = form.querySelector('input[name="medium"]:checked');
    return !!picked && picked.value === 'clip';
  }

  function selectedOverlay() {
    var picked = form.querySelector('input[name="overlay"]:checked');
    return picked && picked.value ? picked : null; // the "No overlay" choice has an empty value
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
    var variant = overlay ? overlay.value + (portrait ? '.portrait' : '') : '';
    if (overlay && preview.dataset.variant !== variant) {
      var newOverlay = preview.dataset.id !== overlay.value;
      preview.dataset.id = overlay.value;
      preview.dataset.variant = variant;
      preview.src = '/overlays/' + variant + '.png';
      if (newOverlay) place = { cx: Number(overlay.dataset.cx) || 0.5, cy: Number(overlay.dataset.cy) || 0.5, scale: Number(overlay.dataset.scale) || 1 };
      applyPlace();
    }
    var picked = !!uploadUrl;
    video.hidden = picked;
    uploadPreview.hidden = !picked;
    uploadClear.hidden = !picked;
    var clip = filming();
    capture.textContent = busy ? 'Developing\u2026' : recording ? 'Filming\u2026' : clip ? 'Film newsreel' : 'Take photo';
    capture.title = overlay ? '' : 'Choose an overlay first';
    capture.disabled = !overlay || !stream || picked || busy || counting || recording;
    if (notice) notice.textContent = clip ? 'Your newsreel (2 seconds, no sound) will be published in the public gallery.' : 'Your photograph will be published in the public gallery.';
    flip.disabled = recording;
    Array.prototype.forEach.call(form.querySelectorAll('input[name="orientation"], input[name="medium"]'), function (input) { input.disabled = recording || busy; });
    uploadSend.disabled = !overlay || !picked || busy;
    if (overlay && !hintShown && !dragHint.dataset.done) {
      hintShown = true;
      dragHint.hidden = false;
      setTimeout(function () { dragHint.hidden = true; dragHint.dataset.done = '1'; }, 5000);
    }
    if (busy) hint.textContent = 'Developing\u2026';
    else if (recording) hint.textContent = 'Keep moving: the camera is rolling.';
    else if (counting) hint.textContent = 'Hold still\u2026';
    else if (!overlay) pickLink();
    else if (picked) hint.textContent = 'Place the overlay, then press Upload below.';
    else if (clip && stream) hint.textContent = 'Ready to roll: two seconds of film.';
    else if (cameraFailed) hint.textContent = 'No camera. Upload a picture instead, further down.';
    else if (!stream) hint.textContent = 'Waiting for the camera\u2026';
    else hint.textContent = 'Ready when you are.';
  }

  // With no overlay chosen the hint is a link back up to the catalogue (step 1), which may be off screen.
  function pickLink() {
    if (hint.querySelector('.shutter__pick')) return;
    var link = document.createElement('a');
    link.href = '#overlays';
    link.className = 'shutter__pick';
    link.textContent = 'Choose an overlay to begin.';
    hint.textContent = '';
    hint.appendChild(link);
  }

  hint.addEventListener('click', function (event) {
    if (!event.target.classList.contains('shutter__pick')) return;
    event.preventDefault();
    var catalogue = document.getElementById('overlays');
    catalogue.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
    var first = catalogue.querySelector('input[name="overlay"]');
    if (first && first.focus) first.focus({ preventScroll: true });
    catalogue.classList.remove('catalogue--nudge');
    void catalogue.offsetWidth; // restart the animation
    catalogue.classList.add('catalogue--nudge');
  });

  // Landscape (4:3) or portrait (3:4): the viewfinder, the snapshot canvas, the overlay and its thumbnails follow.
  var frame = document.querySelector('.viewfinder__frame');
  function applyOrientation() {
    portrait = form.querySelector('input[name="orientation"]:checked').value === 'portrait';
    WIDTH = portrait ? 480 : 640;
    HEIGHT = portrait ? 640 : 480;
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    frame.classList.toggle('viewfinder__frame--portrait', portrait);
    form.dataset.orientation = portrait ? 'portrait' : 'landscape';
    Array.prototype.forEach.call(form.querySelectorAll('.overlay__thumb img'), function (thumb) {
      thumb.src = '/overlays/' + thumb.dataset.id + (portrait ? '.portrait' : '') + '.thumb.png';
    });
    sync();
  }

  form.addEventListener('change', function (event) {
    if (event.target.name === 'overlay') sync();
    if (event.target.name === 'orientation') applyOrientation();
    if (event.target.name === 'medium') sync();
  });

  function startCamera() {
    var legacy = navigator.getUserMedia || navigator.webkitGetUserMedia || navigator.mozGetUserMedia;
    if (!navigator.mediaDevices && legacy) {
      navigator.mediaDevices = { getUserMedia: function (c) { return new Promise(function (ok, no) { legacy.call(navigator, c, ok, no); }); } };
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      cameraFailed = true;
      setStatus('This browser cannot open a camera. Upload a picture instead.');
      uploadCard.classList.add('upload--attention');
      sync();
      return;
    }
    navigator.mediaDevices
      .getUserMedia({ video: { width: { ideal: WIDTH }, height: { ideal: HEIGHT }, facingMode: facing }, audio: false })
      .then(function (media) {
        stream = media;
        video.srcObject = media;
        return video.play();
      })
      .then(function () {
        setStatus('');
        frame.classList.toggle('viewfinder__frame--rear', facing !== 'user');
        sync();
        offerFlip();
      })
      .catch(function () {
        stream = null;
        if (facing !== 'user') { // no rear camera after all: go back to the front one
          facing = 'user';
          startCamera();
          return;
        }
        cameraFailed = true;
        setStatus('The camera is not available. Allow access in your browser, or upload a picture instead.');
        uploadCard.classList.add('upload--attention');
        sync();
      });
  }

  // The live view approximates each printing process with a CSS filter. The real one runs on the server.
  // Phones with more than one camera get a button to switch between front and back.
  function offerFlip() {
    if (!navigator.mediaDevices.enumerateDevices) return;
    navigator.mediaDevices.enumerateDevices().then(function (devices) {
      var cameras = devices.filter(function (d) { return d.kind === 'videoinput'; });
      flip.hidden = cameras.length < 2;
    }).catch(function () {});
  }

  flip.addEventListener('click', function () {
    if (busy || counting || recording) return;
    facing = facing === 'user' ? 'environment' : 'user';
    if (stream) stream.getTracks().forEach(function (track) { track.stop(); });
    stream = null;
    sync();
    startCamera();
  });

  // The process is applied first, then the same newsprint treatment the gallery uses (see style.css).
  var LOOKS = { none: 'none', sepia: 'sepia(1)', mono: 'grayscale(1) contrast(1.15)', halftone: 'grayscale(1) contrast(1.8)' };
  form.addEventListener('change', function (event) {
    if (event.target.name === 'filter') { frame.style.setProperty('--look', LOOKS[event.target.value] || 'none'); frame.dataset.process = event.target.value; }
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

  // The wheel scrolls the page as usual; it resizes the overlay only while Ctrl is held.
  preview.addEventListener('wheel', function (event) {
    if (!event.ctrlKey) return;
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
    var overlay = selectedOverlay();
    place = overlay ? { cx: Number(overlay.dataset.cx) || 0.5, cy: Number(overlay.dataset.cy) || 0.5, scale: Number(overlay.dataset.scale) || 1 } : { cx: 0.5, cy: 0.5, scale: 1 };
    applyPlace();
  });

  // Draws the current video frame into a w x h box at y = top, mirrored like the preview and
  // cropped to the chosen shape like the server does.
  function drawFrame(context, w, h, top) {
    var vw = video.videoWidth;
    var vh = video.videoHeight;
    var sw = vw;
    var sh = (vw * h) / w;
    if (sh > vh) {
      sh = vh;
      sw = (vh * w) / h;
    }
    context.save();
    if (facing === 'user') {
      context.translate(w, 0);
      context.scale(-1, 1);
    }
    context.drawImage(video, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, top, w, h);
    context.restore();
  }

  function snapshot() {
    drawFrame(canvas.getContext('2d'), WIDTH, HEIGHT, 0);
    return new Promise(function (resolve) {
      toBlobPng(canvas, resolve);
    });
  }

  // Films a newsreel: CLIP_FRAMES frames stacked top to bottom in one "film strip" PNG, which the
  // server slices back into frames, composes one by one and turns into an animated PNG.
  function film() {
    var w = WIDTH / 2;
    var h = HEIGHT / 2;
    var strip = document.createElement('canvas');
    strip.width = w;
    strip.height = h * CLIP_FRAMES;
    var context = strip.getContext('2d');
    var taken = 0;
    var bar = reelProgress.firstChild;
    recording = true;
    recordingBadge.hidden = false;
    reelProgress.hidden = false;
    bar.style.width = '0';
    sync();
    return new Promise(function (resolve) {
      function next() {
        if (!stream) { resolve(null); return; } // the camera went away mid-take
        drawFrame(context, w, h, taken * h);
        taken += 1;
        bar.style.width = (taken / CLIP_FRAMES) * 100 + '%';
        recordingLeft.textContent = Math.max(0, Math.ceil(((CLIP_FRAMES - taken) * CLIP_DELAY) / 1000)) + ' s';
        if (taken < CLIP_FRAMES) { setTimeout(next, CLIP_DELAY); return; }
        toBlobPng(strip, resolve);
      }
      next();
    }).then(function (blob) {
      recording = false;
      recordingBadge.hidden = true;
      reelProgress.hidden = true;
      sync();
      return blob;
    });
  }

  function addPhoto(photo) {
    var item = document.createElement('li');
    item.className = 'shot';

    var clip = photo.kind === 'clip';
    var noun = clip ? 'newsreel' : 'photograph';
    var img = document.createElement('img');
    img.src = photo.url;
    img.width = 160;
    img.height = 120;
    var date = new Date(photo.createdAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }) + ' UTC';
    img.alt = photo.headline ? photo.headline + ', your ' + noun : 'Your ' + noun + ' from ' + date;
    if (photo.headline) img.title = photo.headline;
    var media = img;
    var reel = null;
    if (clip) { // same markup as the server's: the first frame for readers who prefer less motion
      media = document.createElement('picture');
      media.className = 'media';
      var still = document.createElement('source');
      still.media = '(prefers-reduced-motion: reduce)';
      still.srcset = photo.stillUrl;
      media.appendChild(still);
      media.appendChild(img);
      reel = document.createElement('span');
      reel.className = 'reel';
      reel.setAttribute('aria-hidden', 'true');
      reel.textContent = 'Newsreel';
    }

    var bar = document.createElement('div');
    bar.className = 'shot__bar';
    var time = document.createElement('time');
    time.dateTime = photo.createdAt;
    time.title = date;
    time.textContent = new Date(photo.createdAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });

    var del = document.createElement('form');
    del.action = photo.deleteUrl;
    del.method = 'post';
    del.dataset.confirm = 'Delete this ' + noun + ' for good?';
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
    item.appendChild(media);
    if (reel) item.appendChild(reel);
    item.appendChild(bar);
    item.classList.add('shot--new');
    list.insertBefore(item, list.firstChild);
    count.textContent = String(list.children.length);
    empty.hidden = true;
  }

  function reducedMotion() {
    return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function showResult(photo) {
    resultImg.src = photo.url;
    var fresh = list.querySelector('.shot--new');
    if (fresh) setTimeout(function () { fresh.classList.remove('shot--new'); }, 4000);
    resultView.href = '/gallery/' + photo.id;
    result.hidden = false;
    result.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'center' });
    result.focus();
  }

  // Sends one picture (a webcam frame or the chosen file) to the press and shows the outcome.
  function send(blob, name, frames) {
    if (busy) return;
    busy = true;
    showUploadError('');
    sync();
    setStatus(frames ? 'Developing your newsreel, frame by frame\u2026' : 'Developing your photograph\u2026');
    var data = new FormData();
    data.append('kind', frames ? 'clip' : 'photo');
    if (frames) data.append('frames', String(frames));
    data.append('overlay', selectedOverlay() ? selectedOverlay().value : '');
    data.append('orientation', portrait ? 'portrait' : 'landscape');
    data.append('headline', headlineInput.value);
    data.append('filter', form.querySelector('input[name="filter"]:checked').value);
    data.append('cx', fields.cx.value);
    data.append('cy', fields.cy.value);
    data.append('scale', fields.scale.value);
    data.append('image', blob, name);
    return fetch(endpoint, {
      method: 'POST',
      headers: { 'X-CSRF-Token': csrf, Accept: 'application/json' },
      credentials: 'same-origin',
      body: data
    })
      .then(function (response) {
        return response.json().then(
          function (body) {
            if (!response.ok) throw new Error(body.error || 'The press jammed. Please try again.');
            return body;
          },
          function () { throw new Error('The press jammed. Please try again.'); }
        );
      })
      .then(function (photo) {
        addPhoto(photo);
        headlineInput.value = '';
        setStatus('');
        clearUpload();
        showResult(photo);
      })
      .catch(function (error) {
        var message = error.message || 'The press jammed. Please try again.';
        if (blob.name !== undefined) showUploadError(message);
        setStatus(blob.name !== undefined ? '' : message);
      })
      .then(function () {
        busy = false;
        sync();
      });
  }

  function shoot() {
    if (!stream || busy || recording) return;
    if (filming()) {
      film().then(function (blob) {
        if (blob) send(blob, 'newsreel.png', CLIP_FRAMES);
        else setStatus('The camera stopped while filming. Please try again.');
      });
      return;
    }
    if (!reducedMotion()) {
      flash.classList.remove('viewfinder__flash--go');
      void flash.offsetWidth; // restart the animation
      flash.classList.add('viewfinder__flash--go');
    }
    snapshot().then(function (blob) { send(blob, 'capture.png'); });
  }

  capture.addEventListener('click', function () {
    if (!stream || busy || counting || recording) return;
    result.hidden = true;
    setStatus('');
    if (!timer.checked) {
      shoot();
      return;
    }
    var left = 3;
    counting = true;
    countdown.textContent = String(left);
    countdown.hidden = false;
    sync();
    var tick = setInterval(function () {
      left -= 1;
      if (left > 0) {
        countdown.textContent = String(left);
        return;
      }
      clearInterval(tick);
      countdown.hidden = true;
      counting = false;
      sync();
      shoot();
    }, 1000);
  });

  resultAgain.addEventListener('click', function () {
    result.hidden = true;
    frame.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'center' });
  });

  // --- Upload: show the chosen PNG in the viewfinder so the overlay can be placed on it ----------
  function clearUpload() {
    if (uploadUrl) URL.revokeObjectURL(uploadUrl);
    uploadUrl = null;
    uploadPreview.removeAttribute('src');
    fileInput.value = '';
    uploadName.textContent = 'No file chosen';
    sync();
  }

  function showUploadError(text) {
    uploadError.textContent = text;
    uploadError.hidden = !text;
  }

  fileInput.addEventListener('change', function () {
    var file = fileInput.files && fileInput.files[0];
    showUploadError('');
    if (file && !/^image\/(png|jpeg|webp|gif|bmp)$/.test(file.type)) {
      fileInput.value = '';
      file = null;
      showUploadError('Please choose a picture: PNG, JPEG, WebP or GIF.');
    } else if (file && file.size > (file.type === 'image/png' ? MAX_UPLOAD : MAX_SOURCE)) {
      fileInput.value = '';
      file = null;
      showUploadError('That picture is too large. Please choose a smaller one.');
    }
    if (uploadUrl) URL.revokeObjectURL(uploadUrl);
    uploadUrl = file && window.URL && URL.createObjectURL ? URL.createObjectURL(file) : null;
    if (uploadUrl) {
      uploadPreview.src = uploadUrl;
      result.hidden = true;
      frame.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'center' });
    }
    uploadName.textContent = file ? file.name : 'No file chosen';
    sync();
  });

  uploadClear.addEventListener('click', clearUpload);

  // Redraws a loaded image onto a canvas (white behind transparency, longest side capped) as a PNG blob.
  function toPng(img) {
    return new Promise(function (resolve, reject) {
      var w = img.naturalWidth, h = img.naturalHeight;
      if (!w || !h) { reject(new Error('unreadable')); return; }
      var k = Math.min(1, MAX_SIDE / Math.max(w, h));
      var c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(w * k));
      c.height = Math.max(1, Math.round(h * k));
      var x = c.getContext('2d');
      x.fillStyle = '#fff';
      x.fillRect(0, 0, c.width, c.height);
      x.drawImage(img, 0, 0, c.width, c.height);
      toBlobPng(c, function (b) { b ? resolve(b) : reject(new Error('unreadable')); });
    });
  }

  form.addEventListener('submit', function (event) {
    var file = fileInput.files && fileInput.files[0];
    if (!file && !uploadUrl) showUploadError('Choose a picture first.');
    if (!file || !window.fetch || !window.FormData) return; // plain form post still works (PNG only)
    event.preventDefault();
    if (file.type === 'image/png') { send(file, file.name); return; }
    // Other formats: the browser decodes them and hands the press a plain PNG. Everything else
    // (crop, overlay, process) is still done on the server.
    toPng(uploadPreview).then(function (png) {
      send(png, file.name.replace(/\.[^.]*$/, '') + '.png');
    }, function () {
      showUploadError('This browser could not read that picture. Try a PNG.');
    });
  });

  // First press turns Delete into "Really delete?" with a Cancel beside it; it relaxes after 5 seconds.
  function arm(form) {
    var button = form.querySelector('.shot__delete');
    var cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'shot__delete';
    cancel.textContent = 'Cancel';
    var timeout;
    function disarm() {
      clearTimeout(timeout);
      form.classList.remove('armed');
      button.classList.remove('shot__delete--arm');
      button.textContent = 'Delete';
      if (cancel.parentNode) cancel.parentNode.removeChild(cancel);
    }
    form.classList.add('armed');
    button.classList.add('shot__delete--arm');
    button.textContent = 'Really delete?';
    cancel.addEventListener('click', disarm);
    form.appendChild(cancel);
    timeout = setTimeout(disarm, 5000);
    setStatus('Press "Really delete?" to remove it for good.');
  }

  // Deleting a photograph (server-rendered or newly added): ask first, then remove it from the list without reloading.
  list.addEventListener('submit', function (event) {
    var form = event.target;
    if (form.dataset.confirm && !form.classList.contains('armed')) {
      event.preventDefault();
      arm(form);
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
        setTimeout(function () { if (status.textContent === 'Photograph deleted.') setStatus(''); }, 3000);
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
