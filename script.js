// 3D Rubik's Cube — Three.js (r128 global build)
(function () {
  'use strict';

  const canvas = document.getElementById('cube-container');
  const stage = document.getElementById('stage');
  const errorEl = document.getElementById('error');
  const statusEl = document.getElementById('status');
  const moveCountEl = document.getElementById('move-count');
  const scrambleBtn = document.getElementById('scramble-btn');
  const solveBtn = document.getElementById('solve-btn');
  const resetBtn = document.getElementById('reset-btn');
  const turnPad = document.getElementById('turn-pad');

  if (typeof THREE === 'undefined') {
    errorEl.hidden = false;
    errorEl.textContent = 'Could not load Three.js from the CDN. Check your internet connection and reload the page.';
    return;
  }

  // Clockwise (from outside the face) is -90 degrees around that face's outward normal.
  const FACES = {
    R: { axis: 'x', layer:  1, sign: -1, color: '#e53935' },
    L: { axis: 'x', layer: -1, sign:  1, color: '#ff8f00' },
    U: { axis: 'y', layer:  1, sign: -1, color: '#f5f5f5' },
    D: { axis: 'y', layer: -1, sign:  1, color: '#ffd600' },
    F: { axis: 'z', layer:  1, sign: -1, color: '#43a047' },
    B: { axis: 'z', layer: -1, sign:  1, color: '#1e88e5' }
  };

  const MOVE_DURATION = 0.22; // seconds per quarter turn
  const SCRAMBLE_LENGTH = 22;

  // Scene, camera, renderer
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
  camera.position.set(5.4, 4.8, 6.4);
  camera.lookAt(0, 0, 0);

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

  scene.add(new THREE.AmbientLight(0xffffff, 0.72));
  const keyLight = new THREE.DirectionalLight(0xffffff, 0.7);
  keyLight.position.set(6, 9, 10);
  scene.add(keyLight);
  const fillLight = new THREE.DirectionalLight(0x9fb8ff, 0.35);
  fillLight.position.set(-7, -5, -8);
  scene.add(fillLight);

  // viewGroup follows mouse drag; cubeGroup holds the cubies and turn pivots
  const viewGroup = new THREE.Group();
  const cubeGroup = new THREE.Group();
  viewGroup.add(cubeGroup);
  scene.add(viewGroup);

  // Build the 26 visible cubies (skip the hidden core at 0,0,0)
  const cubies = [];
  const coreGeo = new THREE.BoxGeometry(0.97, 0.97, 0.97);
  const coreMat = new THREE.MeshStandardMaterial({ color: 0x14161c, roughness: 0.55, metalness: 0.05 });
  const stickerGeos = {
    x: new THREE.BoxGeometry(0.03, 0.84, 0.84),
    y: new THREE.BoxGeometry(0.84, 0.03, 0.84),
    z: new THREE.BoxGeometry(0.84, 0.84, 0.03)
  };
  const stickerMats = {};
  Object.keys(FACES).forEach(function (face) {
    stickerMats[face] = new THREE.MeshStandardMaterial({
      color: FACES[face].color,
      roughness: 0.35,
      metalness: 0.02
    });
  });

  function addSticker(cubie, axis, offset, face) {
    const sticker = new THREE.Mesh(stickerGeos[axis], stickerMats[face]);
    sticker.position[axis] = offset * 0.495;
    cubie.add(sticker);
  }

  [-1, 0, 1].forEach(function (x) {
    [-1, 0, 1].forEach(function (y) {
      [-1, 0, 1].forEach(function (z) {
        if (x === 0 && y === 0 && z === 0) return;
        const cubie = new THREE.Group();
        cubie.position.set(x, y, z);
        cubie.userData.home = new THREE.Vector3(x, y, z);
        cubie.add(new THREE.Mesh(coreGeo, coreMat));
        if (x ===  1) addSticker(cubie, 'x',  1, 'R');
        if (x === -1) addSticker(cubie, 'x', -1, 'L');
        if (y ===  1) addSticker(cubie, 'y',  1, 'U');
        if (y === -1) addSticker(cubie, 'y', -1, 'D');
        if (z ===  1) addSticker(cubie, 'z',  1, 'F');
        if (z === -1) addSticker(cubie, 'z', -1, 'B');
        cubeGroup.add(cubie);
        cubies.push(cubie);
      });
    });
  });

  // Move queue and history (history = moves needed to reach current state from solved)
  const queue = [];
  let active = null;
  let moveHistory = [];
  let solvePending = false;
  let isSolving = false;

  function turnAngle(move) {
    return FACES[move.face].sign * Math.PI / 2 * (move.prime ? -1 : 1);
  }

  function enqueue(move, record, solveStep) {
    queue.push({ move: move, record: !!record, solveStep: !!solveStep });
    updateUI();
  }

  function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  //消除浮点误差：位置吸附到 -1/0/1，旋转矩阵吸附到精确 90 度
  function snapTransform(obj) {
    obj.position.set(
      Math.round(obj.position.x),
      Math.round(obj.position.y),
      Math.round(obj.position.z)
    );
    const m = new THREE.Matrix4().makeRotationFromQuaternion(obj.quaternion);
    const e = m.elements;
    [0, 1, 2, 4, 5, 6, 8, 9, 10].forEach(function (i) {
      e[i] = Math.round(e[i]);
    });
    obj.quaternion.setFromRotationMatrix(m);
  }

  function startTurn() {
    const item = queue.shift();
    const face = FACES[item.move.face];
    const axis = face.axis;
    const pivot = new THREE.Group();
    cubeGroup.add(pivot);
    cubeGroup.updateMatrixWorld(true);

    const layerCubies = cubies.filter(function (c) {
      return Math.round(c.position[axis]) === face.layer;
    });
    layerCubies.forEach(function (c) {
      pivot.attach(c);
    });

    active = {
      item: item,
      pivot: pivot,
      cubies: layerCubies,
      axis: axis,
      angle: turnAngle(item.move),
      elapsed: 0
    };
  }

  function updateTurn(dt) {
    active.elapsed += dt;
    const t = Math.min(active.elapsed / MOVE_DURATION, 1);
    active.pivot.rotation[active.axis] = active.angle * easeInOutCubic(t);

    if (t < 1) return;

    active.pivot.rotation[active.axis] = active.angle;
    cubeGroup.updateMatrixWorld(true);
    active.pivot.updateMatrixWorld(true);
    active.cubies.forEach(function (c) {
      cubeGroup.attach(c);
      snapTransform(c);
    });
    cubeGroup.remove(active.pivot);

    if (active.item.record) moveHistory.push(active.item.move);
    if (active.item.solveStep) moveHistory.pop();
    active = null;
    updateUI();
  }

  function setStatus(text, modifier) {
    statusEl.textContent = text;
    statusEl.className = 'badge' + (modifier ? ' ' + modifier : '');
  }

  function updateUI() {
    const busy = !!active || queue.length > 0 || solvePending || isSolving;
    scrambleBtn.disabled = isSolving || solvePending;
    solveBtn.disabled = isSolving || solvePending ||
      (moveHistory.length === 0 && queue.length === 0 && !active);
    resetBtn.disabled = false;
    turnPad.querySelectorAll('.mini-btn').forEach(function (btn) {
      btn.disabled = busy;
    });
    moveCountEl.textContent = moveHistory.length;
  }

  function autoScramble() {
    if (active || queue.length > 0 || solvePending || isSolving) return;
    const faces = Object.keys(FACES);
    let lastFace = null;
    for (let i = 0; i < SCRAMBLE_LENGTH; i++) {
      let face;
      do {
        face = faces[Math.floor(Math.random() * faces.length)];
      } while (face === lastFace);
      lastFace = face;
      enqueue({ face: face, prime: Math.random() < 0.5 }, true, false);
    }
    setStatus('Scrambling…', 'busy');
    updateUI();
  }

  function autoSolve() {
    if (solvePending || isSolving) return;
    if (moveHistory.length === 0 && queue.length === 0 && !active) return;
    solvePending = true;
    setStatus('Solving…', 'busy');
    updateUI();
  }

  function startSolveSequence() {
    solvePending = false;
    isSolving = true;
    const inverses = moveHistory.slice().reverse().map(function (m) {
      return { face: m.face, prime: !m.prime };
    });
    inverses.forEach(function (m) {
      enqueue(m, false, true);
    });
    setStatus('Solving…', 'busy');
    updateUI();
  }

  function resetCube() {
    if (active) {
      cubeGroup.updateMatrixWorld(true);
      active.cubies.forEach(function (c) {
        cubeGroup.attach(c);
        snapTransform(c);
      });
      cubeGroup.remove(active.pivot);
      active = null;
    }
    queue.length = 0;
    solvePending = false;
    isSolving = false;
    moveHistory = [];
    cubies.forEach(function (c) {
      if (c.parent !== cubeGroup) cubeGroup.attach(c);
      c.position.copy(c.userData.home);
      c.quaternion.identity();
    });
    setStatus('Ready', '');
    updateUI();
  }

  // Build manual turn buttons
  Object.keys(FACES).forEach(function (face) {
    const info = FACES[face];
    const card = document.createElement('div');
    card.className = 'face-card';

    const swatch = document.createElement('span');
    swatch.className = 'swatch';
    swatch.style.background = info.color;

    const label = document.createElement('span');
    label.className = 'face-name';
    label.textContent = face;

    const cw = document.createElement('button');
    cw.type = 'button';
    cw.className = 'mini-btn';
    cw.textContent = face;
    cw.title = face + ' clockwise';
    cw.addEventListener('click', function () {
      if (!active && queue.length === 0 && !solvePending && !isSolving) {
        enqueue({ face: face, prime: false }, true, false);
      }
    });

    const ccw = document.createElement('button');
    ccw.type = 'button';
    ccw.className = 'mini-btn';
    ccw.textContent = face + '\u2032';
    ccw.title = face + ' counterclockwise';
    ccw.addEventListener('click', function () {
      if (!active && queue.length === 0 && !solvePending && !isSolving) {
        enqueue({ face: face, prime: true }, true, false);
      }
    });

    card.appendChild(swatch);
    card.appendChild(label);
    card.appendChild(cw);
    card.appendChild(ccw);
    turnPad.appendChild(card);
  });

  scrambleBtn.addEventListener('click', autoScramble);
  solveBtn.addEventListener('click', autoSolve);
  resetBtn.addEventListener('click', resetCube);

  window.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (document.activeElement && document.activeElement.tagName === 'BUTTON') return;
    const key = e.key.toUpperCase();
    if (FACES[key]) {
      if (!active && queue.length === 0 && !solvePending && !isSolving) {
        enqueue({ face: key, prime: e.shiftKey }, true, false);
      }
    } else if (e.code === 'Space') {
      e.preventDefault();
      autoScramble();
    } else if (e.code === 'Enter') {
      autoSolve();
    }
  });

  // Drag to rotate the view, scroll to zoom
  let dragging = false;
  let lastX = 0;
  let lastY = 0;

  canvas.addEventListener('pointerdown', function (e) {
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
    canvas.setPointerCapture(e.pointerId);
  });

  canvas.addEventListener('pointermove', function (e) {
    if (!dragging) return;
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    viewGroup.rotation.y += dx * 0.008;
    viewGroup.rotation.x = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, viewGroup.rotation.x + dy * 0.008));
  });

  function endDrag() { dragging = false; }
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);

  canvas.addEventListener('wheel', function (e) {
    e.preventDefault();
    const scale = e.deltaY > 0 ? 1.08 : 0.92;
    const dist = camera.position.length() * scale;
    if (dist >= 4.5 && dist <= 18) {
      camera.position.multiplyScalar(scale);
      camera.lookAt(0, 0, 0);
    }
  }, { passive: false });

  function resize() {
    const w = stage.clientWidth || 1;
    const h = stage.clientHeight || 1;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  }
  resize();
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(resize).observe(stage);
  } else {
    window.addEventListener('resize', resize);
  }

  // Main loop
  let lastTime = performance.now();
  function animate(now) {
    requestAnimationFrame(animate);
    const dt = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;

    if (!active && queue.length > 0) startTurn();
    if (active) updateTurn(dt);

    if (!active && queue.length === 0) {
      if (solvePending) {
        startSolveSequence();
      } else if (isSolving) {
        isSolving = false;
        setStatus('Solved!', 'solved');
        updateUI();
      }
    }

    renderer.render(scene, camera);
  }
  updateUI();
  requestAnimationFrame(animate);
})();
