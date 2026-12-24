// 3D Rubik's Cube — Three.js (r128 global build)
// Supports 2x2 / 3x3 / 4x4 / 5x5, Practice mode, and timed Solve mode.
(function () {
  'use strict';

  const $ = function (id) { return document.getElementById(id); };
  const canvas = $('cube-container');
  const stage = $('stage');
  const errorEl = $('error');
  const tipEl = $('stage-tip');
  const statusEl = $('status');
  const moveCountEl = $('move-count');
  const timerEl = $('timer');
  const practiceActions = $('practice-actions');
  const solveActions = $('solve-actions');
  const scrambleBtn = $('scramble-btn');
  const solveBtn = $('solve-btn');
  const resetBtn = $('reset-btn');
  const undoBtn = $('undo-btn');
  const redoBtn = $('redo-btn');
  const quickTestBtn = $('quick-test-btn');
  const readyBtn = $('ready-btn');
  const newScrambleBtn = $('new-scramble-btn');
  const giveupBtn = $('giveup-btn');
  const exitAttemptBtn = $('exit-attempt-btn');
  const sizeTag = $('size-tag');
  const recordsSize = $('records-size');
  const recordsList = $('records-list');
  const clearRecordsBtn = $('clear-records');
  const layerSelect = $('layer-select');
  const scrambleLength = $('scramble-length');
  const faceButtons = $('face-buttons');
  const primeToggle = $('prime-toggle');
  const celebration = $('celebration');
  const confettiEl = $('confetti');
  const celebrationTitle = $('celebration-title');
  const celebrationTime = $('celebration-time');
  const pbBadge = $('pb-badge');
  const celebrationPrimary = $('celebration-primary');
  const celebrationSecondary = $('celebration-secondary');

  if (typeof THREE === 'undefined') {
    errorEl.hidden = false;
    errorEl.textContent = 'Could not load three.min.js. Make sure all project files are present and reload the page.';
    return;
  }

  const AXES = ['x', 'y', 'z'];
  const FACES = {
    R: { axis: 'x', side:  1, dir: -1, color: '#e53935' },
    L: { axis: 'x', side: -1, dir:  1, color: '#ff8f00' },
    U: { axis: 'y', side:  1, dir: -1, color: '#f5f5f5' },
    D: { axis: 'y', side: -1, dir:  1, color: '#ffd600' },
    F: { axis: 'z', side:  1, dir: -1, color: '#43a047' },
    B: { axis: 'z', side: -1, dir:  1, color: '#1e88e5' }
  };
  const SCRAMBLE_BASE = { 2: 12, 3: 22, 4: 28, 5: 34 };
  const LENGTH_MULT = { short: 0.6, normal: 1, long: 1.5 };
  const STORAGE_KEY = 'rubiks-cube-fastest-v1';
  const SWIPE_THRESHOLD = 12; // pixels before a touch/mouse drag turns a layer

  function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }
  function snapHalf(v) { return Math.round(v * 2) / 2; }
  function axisCoords() {
    const half = (n - 1) / 2;
    return Array.from({ length: n }, function (_, i) { return i - half; });
  }
  function inverseMove(move) { return { axis: move.axis, layer: move.layer, dir: -move.dir }; }
  function turnAngle(move) { return move.dir * Math.PI / 2; }
  function faceMove(face, prime, depth) {
    const f = FACES[face];
    const d = clamp(depth || 1, 1, Math.floor(n / 2));
    return { axis: f.axis, layer: f.side * ((n - 1) / 2 - (d - 1)), dir: f.dir * (prime ? -1 : 1) };
  }
  function formatTime(ms) {
    const totalCs = Math.max(0, Math.floor(ms / 10));
    const cs = totalCs % 100;
    const totalSec = Math.floor(totalCs / 100);
    const sec = totalSec % 60;
    const min = Math.floor(totalSec / 60);
    return String(min).padStart(2, '0') + ':' + String(sec).padStart(2, '0') + '.' + String(cs).padStart(2, '0');
  }

  // Scene, camera, renderer
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
  const BASE_CAMERA_DIR = new THREE.Vector3(5.4, 4.8, 6.4).normalize();
  const BASE_DISTANCE = 9.3;
  let zoomFactor = 1;

  const renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true });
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

  // Shared geometry & materials in logical units (cubeGroup is scaled to keep a constant visual size)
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

  let n = 3;
  let cubies = [];
  let pickables = [];

  function addPickable(mesh, cubie) {
    mesh.userData.cubie = cubie;
    pickables.push(mesh);
  }

  function addSticker(cubie, axis, offset, face) {
    const sticker = new THREE.Mesh(stickerGeos[axis], stickerMats[face]);
    sticker.position[axis] = offset * 0.495;
    sticker.userData.colorKey = face;
    sticker.userData.normalLocal = new THREE.Vector3().setComponent(AXES.indexOf(axis), offset);
    cubie.add(sticker);
    addPickable(sticker, cubie);
  }

  function buildCube(size) {
    n = size;
    clearHighlight();
    cubies.forEach(function (c) { cubeGroup.remove(c); });
    cubies = [];
    pickables = [];
    cubeGroup.scale.setScalar(3 / n);

    const cs = axisCoords();
    const min = cs[0];
    const max = cs[cs.length - 1];

    cs.forEach(function (x) {
      cs.forEach(function (y) {
        cs.forEach(function (z) {
          const onSurface = x === min || x === max || y === min || y === max || z === min || z === max;
          if (!onSurface) return; // skip the hidden inner core
          const cubie = new THREE.Group();
          cubie.position.set(x, y, z);
          cubie.userData.home = new THREE.Vector3(x, y, z);
          const core = new THREE.Mesh(coreGeo, coreMat);
          cubie.add(core);
          addPickable(core, cubie);
          if (x === max) addSticker(cubie, 'x',  1, 'R');
          if (x === min) addSticker(cubie, 'x', -1, 'L');
          if (y === max) addSticker(cubie, 'y',  1, 'U');
          if (y === min) addSticker(cubie, 'y', -1, 'D');
          if (z === max) addSticker(cubie, 'z',  1, 'F');
          if (z === min) addSticker(cubie, 'z', -1, 'B');
          cubeGroup.add(cubie);
          cubies.push(cubie);
        });
      });
    });

    renderLayerOptions();
    sizeTag.textContent = n + '×' + n;
    recordsSize.textContent = n + '×' + n;
    renderRecords();
  }

  // A cube is solved when every visible face has a single uniform sticker color
  function isSolved() {
    const seen = {};
    for (let i = 0; i < cubies.length; i++) {
      const cubie = cubies[i];
      for (let j = 0; j < cubie.children.length; j++) {
        const sticker = cubie.children[j];
        if (!sticker.userData.colorKey) continue;
        const dir = snapAxis(sticker.userData.normalLocal.clone().applyQuaternion(cubie.quaternion));
        const key = AXES[dir.index] + (dir.sign > 0 ? '+' : '-');
        if (!seen[key]) seen[key] = new Set();
        seen[key].add(sticker.userData.colorKey);
      }
    }
    return Object.keys(seen).length === 6 && Object.values(seen).every(function (s) { return s.size === 1; });
  }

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
  let undoStack = [];
  let redoStack = [];
  let isScrambling = false;
  let solvePending = false;
  let isSolving = false;
  let solveCallback = null;
  let mode = 'practice';
  let attempt = null; // { type: 'solve'|'quicktest', phase: 'waiting'|'running'|'done', start }
  let prime = false;
  let confettiTimer = null;

  function enqueue(move, opts) {
    opts = opts || {};
    queue.push({
      move: move,
      record: !!opts.record,
      popHistory: !!opts.popHistory,
      userMove: !!opts.userMove,
      undoMove: !!opts.undoMove,
      redoMove: !!opts.redoMove,
      duration: opts.duration || 0.22
    });
    updateUI();
  }

  function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  // Remove floating-point drift: snap positions to the half-integer lattice and rotations to exact 90 degrees
  function snapTransform(obj) {
    obj.position.set(snapHalf(obj.position.x), snapHalf(obj.position.y), snapHalf(obj.position.z));
    const m = new THREE.Matrix4().makeRotationFromQuaternion(obj.quaternion);
    const e = m.elements;
    [0, 1, 2, 4, 5, 6, 8, 9, 10].forEach(function (i) { e[i] = Math.round(e[i]); });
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
      return Math.abs(c.position[axis] - layer) < 0.01;
    });
    layerCubies.forEach(function (c) { pivot.attach(c); });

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

    const item = active.item;
    active = null;
    if (item.record) moveHistory.push(item.move);
    if (item.popHistory) moveHistory.pop();
    if (item.userMove) { undoStack.push(item.move); redoStack = []; }
    else if (item.undoMove) redoStack.push(item.undoMove);
    else if (item.redoMove) undoStack.push(item.redoMove);
    afterMove(item);
  }

  function afterMove(item) {
    if (!isScrambling && !solvePending && !isSolving && !active && queue.length === 0 && isSolved()) {
      if (attempt && attempt.phase === 'running') {
        finishAttempt();
      } else if (item.userMove || item.redoMove) {
        setStatus('Solved!', 'solved');
        celebrate('Nice work!', 'Solved!', '', false);
      }
    }
    updateUI();
  }

  function setStatus(text, modifier) {
    statusEl.textContent = text;
    statusEl.className = 'badge' + (modifier ? ' ' + modifier : '');
  }

  function showTip(text) {
    if (!tipEl) return;
    tipEl.textContent = text;
    tipEl.hidden = false;
  }

  function hideTip() {
    if (tipEl && !tipEl.hidden) tipEl.hidden = true;
  }

  function busy() {
    return !!active || queue.length > 0 || solvePending || isSolving || isScrambling;
  }

  function inputLocked() {
    return busy() || (!!attempt && attempt.phase !== 'running');
  }

  function renderModeUI() {
    practiceActions.hidden = !!attempt;
    solveActions.hidden = !attempt;
    if (attempt) {
      readyBtn.hidden = attempt.phase !== 'waiting';
      readyBtn.disabled = !(attempt.phase === 'waiting' && !busy());
      giveupBtn.hidden = attempt.phase !== 'running';
      giveupBtn.disabled = !(attempt.phase === 'running' && !busy());
      exitAttemptBtn.textContent = attempt.type === 'quicktest' ? '← Back to Practice' : '← Practice';
    }
  }

  function updateUI() {
    const isBusy = busy();
    const locked = inputLocked();
    scrambleBtn.disabled = isBusy;
    solveBtn.disabled = isBusy || (moveHistory.length === 0 && !queue.length);
    resetBtn.disabled = isBusy;
    undoBtn.disabled = isBusy || undoStack.length === 0;
    redoBtn.disabled = isBusy || redoStack.length === 0;
    quickTestBtn.disabled = isBusy;
    faceButtons.querySelectorAll('button').forEach(function (b) { b.disabled = locked; });
    canvas.classList.toggle('locked', locked);
    moveCountEl.textContent = moveHistory.length;
    renderModeUI();
  }

  function scrambleCube(forAttempt) {
    if (busy()) return;
    hideTip();
    hideCelebration();
    const base = SCRAMBLE_BASE[n];
    const mult = LENGTH_MULT[scrambleLength.value] || 1;
    const factor = forAttempt && attempt && attempt.type === 'quicktest' ? 0.75 : 1;
    const len = Math.max(6, Math.round(base * mult * factor));
    isScrambling = true;
    undoStack = [];
    redoStack = [];
    let lastAxis = null;
    const cs = axisCoords();
    for (let i = 0; i < len; i++) {
      let axis;
      do { axis = AXES[Math.floor(Math.random() * 3)]; } while (axis === lastAxis);
      lastAxis = axis;
      const layer = cs[Math.floor(Math.random() * cs.length)];
      const dir = Math.random() < 0.5 ? 1 : -1;
      enqueue({ axis: axis, layer: layer, dir: dir }, { record: true, duration: 0.11 });
    }
    setStatus('Scrambling…', 'busy');
    updateUI();
  }

  function autoSolve(afterDone) {
    if (busy()) return;
    if (moveHistory.length === 0) return;
    solvePending = true;
    solveCallback = afterDone || null;
    setStatus('Solving…', 'busy');
    updateUI();
  }

  function startSolveSequence() {
    solvePending = false;
    isSolving = true;
    moveHistory.slice().reverse().forEach(function (m) {
      enqueue(inverseMove(m), { popHistory: true, duration: 0.24 });
    });
    setStatus('Solving…', 'busy');
    updateUI();
  }

  function resetCubeInternal() {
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
    isScrambling = false;
    solvePending = false;
    isSolving = false;
    solveCallback = null;
    moveHistory = [];
    undoStack = [];
    redoStack = [];
    cubies.forEach(function (c) {
      if (c.parent !== cubeGroup) cubeGroup.attach(c);
      c.position.copy(c.userData.home);
      c.quaternion.identity();
    });
  }

  function resetCube() {
    resetCubeInternal();
    attempt = null;
    timerEl.hidden = true;
    hideCelebration();
    setStatus('Ready', '');
    showTip('Practice freely — swipe to turn layers, or use Scramble / Auto Solve.');
    renderModeUI();
    updateUI();
  }

  function undo() {
    if (busy() || undoStack.length === 0) return;
    const move = undoStack.pop();
    enqueue(inverseMove(move), { popHistory: true, undoMove: move, duration: 0.2 });
  }

  function redo() {
    if (busy() || redoStack.length === 0) return;
    const move = redoStack.pop();
    enqueue(move, { record: true, redoMove: move, duration: 0.2 });
  }

  // Records & timed attempts
  function loadRecords() {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {}; }
    catch (e) { return {}; }
  }

  function saveRecord(size, ms) {
    const all = loadRecords();
    const key = size + 'x' + size;
    const list = Array.isArray(all[key]) ? all[key] : [];
    const rank = list.filter(function (r) { return r.ms < ms; }).length + 1;
    list.push({ ms: ms, date: Date.now() });
    list.sort(function (a, b) { return a.ms - b.ms; });
    all[key] = list.slice(0, 3);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(all)); } catch (e) { /* storage unavailable */ }
    renderRecords();
    return rank;
  }

  function renderRecords() {
    const all = loadRecords();
    const key = n + 'x' + n;
    const list = Array.isArray(all[key])
      ? all[key].slice().sort(function (a, b) { return a.ms - b.ms; }).slice(0, 3)
      : [];
    recordsList.innerHTML = '';
    if (!list.length) {
      const li = document.createElement('li');
      li.className = 'empty';
      li.textContent = 'No timed solves yet';
      recordsList.appendChild(li);
      return;
    }
    const medals = ['🥇', '🥈', '🥉'];
    list.forEach(function (r, i) {
      const li = document.createElement('li');
      li.innerHTML = '<span>' + medals[i] + ' #' + (i + 1) + '</span><strong>' + formatTime(r.ms) + '</strong>';
      recordsList.appendChild(li);
    });
  }

  function startTimedAttempt(type) {
    hideCelebration();
    resetCubeInternal();
    attempt = { type: type, phase: 'waiting', start: 0 };
    timerEl.hidden = false;
    timerEl.textContent = '00:00.00';
    scrambleCube(true);
    renderModeUI();
  }

  function startTimer() {
    if (!attempt || attempt.phase !== 'waiting' || busy()) return;
    attempt.phase = 'running';
    attempt.start = performance.now();
    hideTip();
    setStatus('Solving — Go!', 'solved');
    renderModeUI();
    updateUI();
  }

  function finishAttempt() {
    attempt.phase = 'done';
    const ms = Math.round(performance.now() - attempt.start);
    timerEl.textContent = formatTime(ms);
    const rank = saveRecord(n, ms);
    setStatus('Solved!', 'solved');
    const badge = rank === 1 ? '✨ New Personal Best!' : (rank <= 3 ? '🏆 Top 3 Fastest!' : '');
    celebrate(formatTime(ms), 'Solved!', badge, true);
    renderModeUI();
    updateUI();
  }

  function giveUp() {
    if (!attempt || attempt.phase !== 'running' || busy()) return;
    attempt.phase = 'done';
    setStatus('Showing solution…', 'busy');
    autoSolve(function () {
      setStatus('Solution shown', 'busy');
      showTip('Press New Scramble to try another one.');
      renderModeUI();
      updateUI();
    });
  }

  function switchMode(next) {
    hideCelebration();
    document.querySelectorAll('.mode-btn').forEach(function (b) {
      const on = b.dataset.mode === next;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    mode = next;
    if (mode === 'solve') {
      startTimedAttempt('solve');
    } else {
      resetCubeInternal();
      attempt = null;
      timerEl.hidden = true;
      setStatus('Ready', '');
      showTip('Practice freely — swipe to turn layers, or use Scramble / Auto Solve.');
      renderModeUI();
      updateUI();
    }
  }

  // Celebration overlay & confetti
  function hideCelebration() {
    celebration.hidden = true;
  }

  function spawnConfetti() {
    confettiEl.innerHTML = '';
    const colors = ['#fde047', '#fb923c', '#4ade80', '#60a5fa', '#f472b6', '#a78bfa', '#ffffff'];
    for (let i = 0; i < 64; i++) {
      const p = document.createElement('span');
      p.className = 'confetti-piece';
      p.style.left = (Math.random() * 100) + '%';
      p.style.background = colors[i % colors.length];
      p.style.setProperty('--delay', (Math.random() * 0.6) + 's');
      p.style.setProperty('--fall', (2.2 + Math.random() * 1.8) + 's');
      p.style.setProperty('--drift', ((Math.random() - 0.5) * 160) + 'px');
      p.style.setProperty('--spin', ((Math.random() - 0.5) * 1080) + 'deg');
      confettiEl.appendChild(p);
    }
    clearTimeout(confettiTimer);
    confettiTimer = setTimeout(function () { confettiEl.innerHTML = ''; }, 4500);
  }

  function playChime() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      [523.25, 659.25, 783.99, 1046.5].forEach(function (freq, i) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const at = ctx.currentTime + i * 0.09;
        osc.type = 'triangle';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.exponentialRampToValueAtTime(0.12, at + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.3);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(at);
        osc.stop(at + 0.32);
      });
      setTimeout(function () { ctx.close(); }, 1200);
    } catch (e) { /* audio optional */ }
  }

  function celebrate(timeText, title, badgeText, timed) {
    celebrationTitle.textContent = title;
    celebrationTime.textContent = timeText;
    celebrationTime.hidden = !timeText;
    pbBadge.textContent = badgeText;
    pbBadge.hidden = !badgeText;

    if (timed && attempt && attempt.type === 'quicktest') {
      celebrationPrimary.textContent = '⏱ Another Test';
      celebrationSecondary.textContent = '← Back to Practice';
      celebrationPrimary.onclick = function () { startTimedAttempt('quicktest'); };
      celebrationSecondary.onclick = function () { switchMode('practice'); };
    } else if (timed) {
      celebrationPrimary.textContent = '🔀 Next Scramble';
      celebrationSecondary.textContent = '← Practice';
      celebrationPrimary.onclick = function () { startTimedAttempt('solve'); };
      celebrationSecondary.onclick = function () { switchMode('practice'); };
    } else {
      celebrationPrimary.textContent = '✓ Keep Practicing';
      celebrationSecondary.textContent = '⏱ Try Solve Mode';
      celebrationPrimary.onclick = hideCelebration;
      celebrationSecondary.onclick = function () { switchMode('solve'); };
    }

    celebration.hidden = false;
    spawnConfetti();
    playChime();
  }

  // Controls wiring
  scrambleBtn.addEventListener('click', function () { scrambleCube(false); });
  solveBtn.addEventListener('click', function () { autoSolve(); });
  resetBtn.addEventListener('click', resetCube);
  undoBtn.addEventListener('click', undo);
  redoBtn.addEventListener('click', redo);
  quickTestBtn.addEventListener('click', function () { startTimedAttempt('quicktest'); });
  readyBtn.addEventListener('click', startTimer);
  newScrambleBtn.addEventListener('click', function () {
    startTimedAttempt(attempt ? attempt.type : 'solve');
  });
  giveupBtn.addEventListener('click', giveUp);
  exitAttemptBtn.addEventListener('click', function () { switchMode('practice'); });

  document.querySelectorAll('.mode-btn').forEach(function (b) {
    b.addEventListener('click', function () { switchMode(b.dataset.mode); });
  });

  document.querySelectorAll('.size-btn').forEach(function (b) {
    b.addEventListener('click', function () {
      const size = parseInt(b.dataset.size, 10);
      if (size === n) return;
      document.querySelectorAll('.size-btn').forEach(function (x) { x.classList.toggle('active', x === b); });
      hideCelebration();
      resetCubeInternal();
      attempt = null;
      timerEl.hidden = true;
      buildCube(size);
      if (mode === 'solve') {
        startTimedAttempt('solve');
      } else {
        setStatus('Ready', '');
        showTip('Practice freely — swipe to turn layers, or use Scramble / Auto Solve.');
        renderModeUI();
        updateUI();
      }
    });
  });

  function renderLayerOptions() {
    const maxDepth = Math.floor(n / 2);
    layerSelect.innerHTML = '';
    for (let d = 1; d <= maxDepth; d++) {
      const opt = document.createElement('option');
      opt.value = String(d);
      opt.textContent = d === 1 ? '1 · Outer' : (d === maxDepth && n % 2 === 1 ? d + ' · Middle' : String(d));
      layerSelect.appendChild(opt);
    }
  }

  faceButtons.addEventListener('click', function (e) {
    const btn = e.target.closest('button');
    if (!btn || btn.disabled) return;
    if (btn === primeToggle) {
      prime = !prime;
      primeToggle.classList.toggle('active', prime);
      return;
    }
    const face = btn.dataset.face;
    if (!face || inputLocked()) return;
    const depth = parseInt(layerSelect.value, 10) || 1;
    enqueue(faceMove(face, prime, depth), { record: true, userMove: true, duration: 0.22 });
    hideTip();
  });

  clearRecordsBtn.addEventListener('click', function () {
    if (!window.confirm('Clear your saved best times for ' + n + '×' + n + '?')) return;
    const all = loadRecords();
    delete all[n + 'x' + n];
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(all)); } catch (e) { /* ignore */ }
    renderRecords();
  });

  window.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = document.activeElement && document.activeElement.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    const key = e.key.toUpperCase();
    if (FACES[key]) {
      if (tag === 'BUTTON' && (e.code === 'Space' || e.code === 'Enter')) return;
      if (!inputLocked()) {
        const depth = parseInt(layerSelect.value, 10) || 1;
        enqueue(faceMove(key, prime !== e.shiftKey, depth), { record: true, userMove: true, duration: 0.22 });
        hideTip();
      }
    } else if (e.code === 'Space') {
      if (tag === 'BUTTON') return;
      e.preventDefault();
      if (attempt && attempt.phase === 'waiting') startTimer();
      else if (!attempt && !busy()) scrambleCube(false);
    } else if (e.code === 'Enter') {
      if (tag === 'BUTTON') return;
      if (attempt && attempt.phase === 'waiting') startTimer();
      else if (attempt && attempt.phase === 'done') startTimedAttempt(attempt.type);
      else if (!attempt) autoSolve();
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

    const picked = inputLocked() ? null : pickCubie(e);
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
      const layer = snapHalf(gesture.cubie.position[axisName]);

      clearHighlight();
      hideTip();
      gesture = null;
      enqueue({ axis: axisName, layer: layer, dir: rSnap.sign }, { record: true, userMove: true, duration: 0.22 });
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
    const dt = Math.min((now - lastTime) / 1000, 0.1);
    lastTime = now;

    if (!active && queue.length > 0) startTurn();
    if (active) updateTurn(dt);

    if (!active && queue.length === 0) {
      if (isScrambling) {
        isScrambling = false;
        if (attempt && attempt.phase === 'waiting') {
          setStatus('Study the cube…', 'busy');
          showTip('Take a good look, then press Ready to start the timer.');
        } else {
          setStatus('Scrambled', 'busy');
        }
        updateUI();
      } else if (solvePending) {
        startSolveSequence();
      } else if (isSolving) {
        isSolving = false;
        setStatus('Solved!', 'solved');
        const cb = solveCallback;
        solveCallback = null;
        if (cb) cb();
        updateUI();
      }
    }

    if (attempt && attempt.phase === 'running') {
      timerEl.textContent = formatTime(performance.now() - attempt.start);
    }

    renderer.render(scene, camera);
  }

  buildCube(3);
  showTip('Swipe any colored square in the direction you want it to move');
  renderModeUI();
  updateUI();
  requestAnimationFrame(animate);
})();
