/*
 * KAN-334 -- "See it on the bar": the customer's REAL label art composited
 * into a photo scene of our kraft pouch.
 *
 * The scenes in /assets/images/products/preview-scenes/ were rendered ONCE by
 * the gotde.cn package engine (records 65-71, 2026-12-26) with a BLANK white
 * label, then the label's box was measured from the pixels. The customer's
 * artwork is never sent to gotde: per PRINT_ON_DEMAND_MOCKUP_GENERATION.md
 * ("When NOT to use gotde") the engine would redraw it, so the preview could
 * not be trusted. Here the true PNG is drawn into the measured box, so what
 * you see is what we print.
 *
 * Label art is 1:2 (2"x4"). A scene's blank label can be a little wider than
 * 1:2; the art is fitted to the label height and the leftover white strips
 * are painted over with the pouch texture beside them, so the visible label
 * is exactly the printed shape. The art is drawn with "multiply" over the
 * blank label, which keeps the scene's lighting on the print.
 */
(function (root) {
  'use strict';

  var BASE = '/assets/images/products/preview-scenes/';
  var SCENES = [{"id": "gift", "name": "Gift", "src": "gift.jpg", "width": 768, "height": 1152, "label": [214, 361, 548, 922]}, {"id": "kraft", "name": "Kraft pouch", "src": "kraft.jpg", "width": 768, "height": 1152, "label": [185, 278, 582, 935]}, {"id": "table", "name": "With cacao", "src": "table.jpg", "width": 768, "height": 1152, "label": [249, 368, 515, 804]}, {"id": "wedding", "name": "Wedding table", "src": "wedding.jpg", "width": 768, "height": 1152, "label": [252, 348, 520, 878]}, {"id": "leaves", "name": "Rainforest", "src": "leaves.jpg", "width": 768, "height": 1152, "label": [260, 327, 514, 838]}, {"id": "white", "name": "Studio", "src": "white.jpg", "width": 768, "height": 1152, "label": [188, 245, 580, 948]}];
  var LABEL_ASPECT = 0.5; // 2" x 4"
  var cache = {};

  function load(src, cors) {
    if (cache[src]) return cache[src];
    cache[src] = new Promise(function (resolve, reject) {
      var img = new Image();
      if (cors) img.crossOrigin = 'anonymous';
      img.onload = function () { resolve(img); };
      img.onerror = function () { delete cache[src]; reject(new Error('image failed: ' + src)); };
      img.src = src;
    });
    return cache[src];
  }

  // The box the art occupies inside a scene's blank label: full label height,
  // 1:2 wide, centred. Exposed for tests.
  function artBox(label) {
    var x0 = label[0], y0 = label[1], x1 = label[2], y1 = label[3];
    var h = y1 - y0, w = x1 - x0;
    var aw = Math.min(w, Math.round(h * LABEL_ASPECT));
    var ah = Math.round(aw / LABEL_ASPECT);
    var ax = x0 + Math.round((w - aw) / 2);
    var ay = y0 + Math.round((h - ah) / 2);
    return { x: ax, y: ay, w: aw, h: ah };
  }

  function drawScene(ctx, scene, sceneImg) {
    var L = scene.label;
    var box = artBox(L);
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(sceneImg, 0, 0, scene.width, scene.height);
    // Paint the blank-label strips outside the art box with the pouch beside them.
    var pad = 3, src = 10;
    var leftW = box.x - L[0], rightW = L[2] - (box.x + box.w);
    if (leftW > 0) {
      ctx.drawImage(sceneImg, L[0] - pad - src, L[1] - pad, src, L[3] - L[1] + 2 * pad,
                    L[0] - pad, L[1] - pad, leftW + pad, L[3] - L[1] + 2 * pad);
    }
    if (rightW > 0) {
      ctx.drawImage(sceneImg, L[2] + pad, L[1] - pad, src, L[3] - L[1] + 2 * pad,
                    box.x + box.w, L[1] - pad, rightW + pad, L[3] - L[1] + 2 * pad);
    }
    var topH = box.y - L[1], botH = L[3] - (box.y + box.h);
    if (topH > 0) {
      ctx.drawImage(sceneImg, box.x, L[1] - pad - src, box.w, src, box.x, L[1] - pad, box.w, topH + pad);
    }
    if (botH > 0) {
      ctx.drawImage(sceneImg, box.x, L[3] + pad, box.w, src, box.x, box.y + box.h, box.w, botH + pad);
    }
    return box;
  }

  /*
   * Render scene `sceneId` with `artSrc` (URL or data: URL) into `canvas`.
   * Resolves to the canvas; rejects if an image cannot load.
   */
  function render(canvas, sceneId, artSrc) {
    var scene = byId(sceneId);
    canvas.width = scene.width;
    canvas.height = scene.height;
    return Promise.all([load(BASE + scene.src, false), load(artSrc, false)]).then(function (imgs) {
      var ctx = canvas.getContext('2d');
      var box = drawScene(ctx, scene, imgs[0]);
      ctx.globalCompositeOperation = 'multiply';
      ctx.drawImage(imgs[1], box.x, box.y, box.w, box.h);
      ctx.globalCompositeOperation = 'source-over';
      return canvas;
    });
  }

  function byId(id) {
    for (var i = 0; i < SCENES.length; i++) if (SCENES[i].id === id) return SCENES[i];
    return SCENES[0];
  }

  /*
   * Mount a preview with scene chips into `container`. Returns
   * { setArt(src), setScene(id) }. The flat design stays the primary image
   * elsewhere on the page; this is the "how it looks" view.
   */
  function mount(container, opts) {
    opts = opts || {};
    container.innerHTML = '';
    container.classList.add('wl-scene');
    var canvas = document.createElement('canvas');
    canvas.className = 'wl-scene-canvas';
    canvas.setAttribute('role', 'img');
    var chips = document.createElement('div');
    chips.className = 'wl-scene-chips';
    chips.setAttribute('role', 'radiogroup');
    chips.setAttribute('aria-label', 'Preview scene');
    var note = document.createElement('p');
    note.className = 'wl-scene-note';
    note.textContent = 'Your label, exactly as printed, on our kraft pouch. The setting is illustrative.';
    var state = { scene: opts.scene || SCENES[0].id, art: null };
    SCENES.forEach(function (s) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'wl-scene-chip';
      b.textContent = s.name;
      b.setAttribute('role', 'radio');
      b.dataset.scene = s.id;
      b.addEventListener('click', function () { api.setScene(s.id); });
      chips.appendChild(b);
    });
    container.appendChild(canvas);
    container.appendChild(chips);
    container.appendChild(note);

    function paint() {
      Array.prototype.forEach.call(chips.children, function (b) {
        var on = b.dataset.scene === state.scene;
        b.classList.toggle('is-active', on);
        b.setAttribute('aria-checked', on ? 'true' : 'false');
      });
      canvas.setAttribute('aria-label', 'Your design on the chocolate bar pouch, ' + byId(state.scene).name + ' scene');
      if (!state.art) return Promise.resolve();
      return render(canvas, state.scene, state.art).catch(function () {
        container.classList.add('wl-scene-failed'); // flat image remains visible elsewhere
      });
    }
    var api = {
      setArt: function (src) { state.art = src; container.classList.remove('wl-scene-failed'); return paint(); },
      setScene: function (id) { state.scene = byId(id).id; return paint(); },
      canvas: canvas
    };
    paint();
    return api;
  }

  root.WLPreview = { SCENES: SCENES, artBox: artBox, render: render, mount: mount };
})(window);
