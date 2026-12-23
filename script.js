// 3D Rubik's Cube — Three.js (r128 global build)
(function () {
  'use strict';

  const canvas = document.getElementById('cube-container');
  const stage = document.getElementById('stage');
  const errorEl = document.getElementById('error');
  const tipEl = document.getElementById('stage-tip');
  const statusEl = document.getElementById('status');
  const moveCountEl = document.getElementById('move-count');
  const scrambleBtn = document.getElementById('scramble-btn');
  const solveBtn = document.getElementById('solve-btn');
  const resetBtn = document.getElementById('reset-btn');

  if (typeof THREE === 'undefined') {
    errorEl.hidden = false;
    errorEl.textContent = 'Could not load three.min.js. Make sure all project files are present and reload the page.';
    return;
  }

  const AXES = ['x', 'y', 'z'];
  // dir = rotation direction (+1 / -1) around the positive axis for a clockwise face turn
  const FACES = {
    R: { axis: 'x', layer:  1, dir: -1, color: '#e53935' },
    L: { axis: 'x', layer: -1, dir:  1, color: '#ff8f00' },
    U: { axis: 'y', layer:  1, dir: -1, color: '#f5f5f5' },
    D: { axis: 'y', layer: -1, dir:  1, color: '#ffd600' },
    F: { axis: 'z', layer:  1, dir: -1, color: '#43a047' },
    B: { axis: 'z', layer: -1, dir:  1, color: '#1e88e5' }
  };

  const SCRAMBLE_LENGTH = 22;
  const SWIPE_THRESHOLD = 12; // pixels before a touch/mouse drag turns a layer

  function moveFromFace(face, prime) {
    const f = FACES[face];
    return { axis: f.axis, layer: f.layer, dir: f.dir * (prime ? -1 : 1) };
  }

  function inverseMove(move) {
    return { axis: move.axis, layer: move.layer, dir: -move.dir };
  }

  function turnAngle(move) {
    return move.dir * Math.PI / 2;
  }

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  // Scene, camera, renderer
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
  const BASE_CAMERA_DIR = new THREE.Vector3(5.4, 4.8, 6.4).normalize();
  const BASE_DISTANCE = 9.3;
  let zoomFactor = 1;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

  scene.add(new THREE.AmbientLight(0xffffff, 0.72));
  const keyLight = new THREE.DirectionalLight(0xffffff, 0.7);
  keyLight.position.set(6, 9, 10);
  scene.add(keyLight);
  const fillLight = new THREE.DirectionalLight(0x9fb8ff, 0.35);
  fillLight.position.set(-7, -5, -8);
  scene.add(fillLight);

  // viewGroup follows background drags; cubeGroup holds cubies and turn pivots
  const viewGroup = new THREE.Group();
  const cubeGroup = new THREE.Group();
  viewGroup.add(cubeGroup);
  scene.add(viewGroup);

  function fitCamera() {
    const aspect = (stage.clientWidth || 1) / (stage.clientHeight || 1);
    const fit = aspect < 0.95 ? BASE_DISTANCE * (0.95 / aspect) : BASE_DISTANCE;
    camera.position.copy(BASE_CAMERA_DIR).multiplyScalar(clamp(fit, BASE_DISTANCE, 20) * zoomFactor);
    camera.lookAt(0, 0, 0);
  }

  // Build the 26 visible cubies (skip the hidden core at 0,0,0)
  const cubies = [];
  const pickables = [];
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

  function addPickable(mesh, cubie) {
    mesh.userData.cubie = cubie;
    pickables.push(mesh);
  }

  function addSticker(cubie, axis, offset, face) {
    const sticker = new THREE.Mesh(stickerGeos[axis], stickerMats[face]);
    sticker.position[axis] = offset * 0.495;
    cubie.add(sticker);
    addPickable(sticker, cubie);
  }

  [-1, 0, 1].forEach(function (x) {
    [-1, 0, 1].forEach(function (y) {
      [-1, 0, 1].forEach(function (z) {
        if (x === 0 && y === 0 && z === 0) return;
        const cubie = new THREE.Group();
        cubie.position.set(x, y, z);
        cubie.userData.home = new THREE.Vector3(x, y, z);
        const core = new THREE.Mesh(coreGeo, coreMat);
        cubie.add(core);
        addPickable(core, cubie);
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

  // Highlight outline on the cubie under the finger/cursor
  const highlight = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(1.05, 1.05, 1.05)),
    new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 })
  );
  highlight.visible = false;

  function showHighlight(cubie) {
    clearHighlight();
    cubie.add(highlight);
    highlight.visible = true;
  }

  function clearHighlight() {
    if (highlight.parent) highlight.parent.remove(highlight);
    highlight.visible = false;
  }

  // Move queue and history (history = moves needed to reach current state from solved)
  const queue = [];
  let active = null;
  let moveHistory = [];
  let solvePending = false;
  let isSolving = false;

  function enqueue(move, record, solveStep, duration) {
    queue.push({
      move: move,
      record: !!record,
      solveStep: !!solveStep,
      duration: duration || 0.22
    });
    updateUI();
  }

  function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  // Remove floating-point drift: snap positions to -1/0/1 and rotations to exact 90 degrees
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
    const axis = item.move.axis;
    const layer = item.move.layer;
    const pivot = new THREE.Group();
    cubeGroup.add(pivot);
    cubeGroup.updateMatrixWorld(true);

    const layerCubies = cubies.filter(function (c) {
      return Math.round(c.position[axis]) === layer;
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
    const t = Math.min(active.elapsed / active.item.duration, 1);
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

  function hideTip() {
    if (tipEl && !tipEl.hidden) tipEl.hidden = true;
  }

  function updateUI() {
    const busy = !!active || queue.length > 0 || solvePending || isSolving;
    scrambleBtn.disabled = isSolving || solvePending;
    solveBtn.disabled = isSolving || solvePending ||
      (moveHistory.length === 0 && queue.length === 0 && !active);
    moveCountEl.textContent = moveHistory.length;
    canvas.style.cursor = busy ? 'grab' : 'pointer';
  }

  function autoScramble() {
    if (active || queue.length > 0 || solvePending || isSolving) return;
    hideTip();
    const faces = Object.keys(FACES);
    let lastFace = null;
    for (let i = 0; i < SCRAMBLE_LENGTH; i++) {
      let face;
      do {
        face = faces[Math.floor(Math.random() * faces.length)];
      } while (face === lastFace);
      lastFace = face;
      enqueue(moveFromFace(face, Math.random() < 0.5), true, false, 0.16);
    }
    setStatus('Scrambling…', 'busy');
    updateUI();
  }

  function autoSolve() {
    if (solvePending || isSolving) return;
    if (moveHistory.length === 0 && queue.length === 0 && !active) return;
    hideTip();
    solvePending = true;
    setStatus('Solving…', 'busy');
    updateUI();
  }

  function startSolveSequence() {
    solvePending = false;
    isSolving = true;
    const inverses = moveHistory.slice().reverse().map(inverseMove);
    inverses.forEach(function (m) {
      enqueue(m, false, true, 0.28);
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

  scrambleBtn.addEventListener('click', autoScramble);
  solveBtn.addEventListener('click', autoSolve);
  resetBtn.addEventListener('click', resetCube);

  window.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (document.activeElement && document.activeElement.tagName === 'BUTTON') return;
    const key = e.key.toUpperCase();
    if (FACES[key]) {
      if (!active && queue.length === 0 && !solvePending && !isSolving) {
        hideTip();
        enqueue(moveFromFace(key, e.shiftKey), true, false, 0.22);
      }
    } else if (e.code === 'Space') {
      e.preventDefault();
      autoScramble();
    } else if (e.code === 'Enter') {
      autoSolve();
    }
  });

  // Direct manipulation: swipe on a cubie to turn its layer; drag background to orbit
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const pointers = new Map();
  let gesture = null;
  let dragging = false;
  let dragPointerId = null;
  let lastX = 0;
  let lastY = 0;
  let pinchStart = null;

  function setNDC(e) {
    const rect = canvas.getBoundingClientRect();
    ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  }

  function snapAxis(v) {
    const ax = Math.abs(v.x);
    const ay = Math.abs(v.y);
    const az = Math.abs(v.z);
    let index = 0;
    if (ay >= ax && ay >= az) index = 1;
    else if (az >= ax && az >= ay) index = 2;
    const sign = Math.sign(v.getComponent(index)) || 1;
    const vec = new THREE.Vector3();
    vec.setComponent(index, sign);
    return { vec: vec, index: index, sign: sign };
  }

  function pickCubie(e) {
    setNDC(e);
    viewGroup.updateMatrixWorld(true);
    raycaster.setFromCamera(ndc, camera);
    const hits = raycaster.intersectObjects(pickables, false);
    if (!hits.length) return null;
    const hit = hits[0];
    const normalMatrix = new THREE.Matrix3().getNormalMatrix(hit.object.matrixWorld);
    const nWorld = hit.face.normal.clone().applyMatrix3(normalMatrix).normalize();
    return { hit: hit, cubie: hit.object.userData.cubie, nWorld: nWorld };
  }

  canvas.addEventListener('pointerdown', function (e) {
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointers.size === 2) {
      const pts = Array.from(pointers.values());
      pinchStart = {
        dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y),
        zoom: zoomFactor
      };
      gesture = null;
      dragging = false;
      dragPointerId = null;
      clearHighlight();
      return;
    }
    if (pointers.size > 2) return;

    const busy = !!active || queue.length > 0 || solvePending || isSolving;
    const picked = busy ? null : pickCubie(e);

    if (picked) {
      gesture = {
        pointerId: e.pointerId,
        cubie: picked.cubie,
        nWorld: picked.nWorld,
        startPoint: picked.hit.point.clone(),
        startX: e.clientX,
        startY: e.clientY,
        plane: new THREE.Plane().setFromNormalAndCoplanarPoint(picked.nWorld, picked.hit.point)
      };
      showHighlight(picked.cubie);
    } else {
      dragging = true;
      dragPointerId = e.pointerId;
      lastX = e.clientX;
      lastY = e.clientY;
    }
  });

  canvas.addEventListener('pointermove', function (e) {
    if (pointers.has(e.pointerId)) {
      pointers.get(e.pointerId).x = e.clientX;
      pointers.get(e.pointerId).y = e.clientY;
    }

    if (pointers.size === 2 && pinchStart) {
      const pts = Array.from(pointers.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (pinchStart.dist > 0) {
        zoomFactor = clamp(pinchStart.zoom * dist / pinchStart.dist, 0.55, 1.8);
        fitCamera();
      }
      return;
    }

    if (gesture && e.pointerId === gesture.pointerId) {
      const screenDist = Math.hypot(e.clientX - gesture.startX, e.clientY - gesture.startY);
      if (screenDist < SWIPE_THRESHOLD) return;

      setNDC(e);
      raycaster.setFromCamera(ndc, camera);
      const curPoint = new THREE.Vector3();
      let dragWorld;
      if (raycaster.ray.intersectPlane(gesture.plane, curPoint)) {
        dragWorld = curPoint.sub(gesture.startPoint);
      } else {
        const dx = e.clientX - gesture.startX;
        const dy = e.clientY - gesture.startY;
        const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
        const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
        dragWorld = right.multiplyScalar(dx).add(up.multiplyScalar(-dy)).multiplyScalar(0.01);
      }

      // Convert the swipe into the cube's local coordinates, then derive the rotation axis
      const invQ = cubeGroup.getWorldQuaternion(new THREE.Quaternion()).invert();
      const nLocal = snapAxis(gesture.nWorld.clone().applyQuaternion(invQ));
      const dragLocal = dragWorld.applyQuaternion(invQ);

      let tangentIdx = -1;
      let tangentVal = 0;
      for (let i = 0; i < 3; i++) {
        if (i === nLocal.index) continue;
        const val = dragLocal.getComponent(i);
        if (Math.abs(val) > Math.abs(tangentVal)) {
          tangentVal = val;
          tangentIdx = i;
        }
      }
      if (tangentIdx < 0 || Math.abs(tangentVal) < 1e-5) return;

      const tLocal = new THREE.Vector3();
      tLocal.setComponent(tangentIdx, Math.sign(tangentVal));
      // omega = n x t makes a point on face n move along t (right-hand rule)
      const rSnap = snapAxis(new THREE.Vector3().crossVectors(nLocal.vec, tLocal));
      const axisName = AXES[rSnap.index];
      const layer = Math.round(gesture.cubie.position[axisName]);
      if (layer < -1 || layer > 1) return;

      clearHighlight();
      hideTip();
      gesture = null;
      enqueue({ axis: axisName, layer: layer, dir: rSnap.sign }, true, false, 0.22);
      return;
    }

    if (dragging && e.pointerId === dragPointerId) {
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      viewGroup.rotation.y += dx * 0.008;
      viewGroup.rotation.x = clamp(viewGroup.rotation.x + dy * 0.008, -Math.PI / 2, Math.PI / 2);
    }
  });

  function endPointer(e) {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinchStart = null;
    if (gesture && e.pointerId === gesture.pointerId) {
      clearHighlight();
      gesture = null;
    }
    if (e.pointerId === dragPointerId) {
      dragging = false;
      dragPointerId = null;
    }
  }

  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);

  canvas.addEventListener('wheel', function (e) {
    e.preventDefault();
    zoomFactor = clamp(zoomFactor * (e.deltaY > 0 ? 1.08 : 0.92), 0.55, 1.8);
    fitCamera();
  }, { passive: false });

  function resize() {
    const w = stage.clientWidth || 1;
    const h = stage.clientHeight || 1;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    fitCamera();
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
