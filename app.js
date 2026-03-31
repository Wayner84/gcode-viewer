import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const state = {
  parsed: null,
  currentLayer: 0,
  currentSegment: 0,
  sceneObjects: {
    cutDone: null,
    cutFuture: null,
    travel: null,
    grid: null,
    axes: null,
  },
};

const ui = {
  viewer: document.getElementById('viewer'),
  fileInput: document.getElementById('fileInput'),
  fileMeta: document.getElementById('fileMeta'),
  layerSlider: document.getElementById('layerSlider'),
  layerValue: document.getElementById('layerValue'),
  segmentSlider: document.getElementById('segmentSlider'),
  segmentValue: document.getElementById('segmentValue'),
  prevLayerBtn: document.getElementById('prevLayerBtn'),
  nextLayerBtn: document.getElementById('nextLayerBtn'),
  prevSegBtn: document.getElementById('prevSegBtn'),
  nextSegBtn: document.getElementById('nextSegBtn'),
  fitBtn: document.getElementById('fitBtn'),
  showTravel: document.getElementById('showTravel'),
  showGrid: document.getElementById('showGrid'),
  showAxes: document.getElementById('showAxes'),
  ghostFuture: document.getElementById('ghostFuture'),
  statLayers: document.getElementById('statLayers'),
  statCutMoves: document.getElementById('statCutMoves'),
  statTravelMoves: document.getElementById('statTravelMoves'),
  statBounds: document.getElementById('statBounds'),
  statusPill: document.getElementById('statusPill'),
};

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
ui.viewer.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x08111f);
scene.fog = new THREE.Fog(0x08111f, 120, 400);

const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 5000);
camera.position.set(80, -90, 70);
camera.up.set(0, 0, 1);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.target.set(20, 20, 0);

scene.add(new THREE.AmbientLight(0xffffff, 0.85));
const dirLight = new THREE.DirectionalLight(0xbad6ff, 1.3);
dirLight.position.set(90, -60, 120);
scene.add(dirLight);

const grid = new THREE.GridHelper(200, 20, 0x3b82f6, 0x334155);
grid.rotation.x = Math.PI / 2;
grid.material.opacity = 0.32;
grid.material.transparent = true;
scene.add(grid);
state.sceneObjects.grid = grid;

const axes = new THREE.AxesHelper(30);
scene.add(axes);
state.sceneObjects.axes = axes;

function setStatus(text) {
  ui.statusPill.textContent = text;
}

function resize() {
  const width = ui.viewer.clientWidth || 1000;
  const height = ui.viewer.clientHeight || 700;
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

function animate() {
  controls.update();
  renderer.render(scene, camera);
  requestAnimationFrame(animate);
}
animate();

function parseGcode(text) {
  let x = 0, y = 0, z = 0;
  let absolute = true;
  let feed = null;
  let motionMode = null;
  const motions = [];
  const layers = [];
  let currentLayerZ = null;
  let currentLayer = null;

  const pushLayerIfNeeded = (targetZ) => {
    if (currentLayerZ === null || Math.abs(targetZ - currentLayerZ) > 1e-6) {
      currentLayerZ = targetZ;
      currentLayer = { z: targetZ, moves: [] };
      layers.push(currentLayer);
    }
  };

  const lines = text.split(/\r?\n/);
  for (const raw of lines) {
    const stripped = raw.replace(/\([^)]*\)/g, '').replace(/;.*$/g, '').trim().toUpperCase();
    if (!stripped) continue;

    if (stripped.includes('G90')) absolute = true;
    if (stripped.includes('G91')) absolute = false;

    const gMatches = [...stripped.matchAll(/G(\d+(?:\.\d+)?)/g)].map((m) => Number(m[1]));
    const explicitMotion = gMatches.find((code) => code === 0 || code === 1);
    if (explicitMotion !== undefined) motionMode = explicitMotion;

    const hasAxisWord = /[XYZ]/.test(stripped);
    const code = explicitMotion ?? motionMode;

    if (![0, 1].includes(code) || !hasAxisWord) {
      feed = feedValue(stripped, feed);
      continue;
    }

    const prev = { x, y, z };
    x = axisValue(stripped, 'X', x, absolute);
    y = axisValue(stripped, 'Y', y, absolute);
    z = axisValue(stripped, 'Z', z, absolute);
    feed = feedValue(stripped, feed);

    if (prev.x === x && prev.y === y && prev.z === z) continue;

    const isCut = code === 1 && (z <= 0 || prev.z <= 0);
    if (isCut) pushLayerIfNeeded(z);

    const move = {
      start: { ...prev },
      end: { x, y, z },
      type: isCut ? 'cut' : 'travel',
      feed,
      raw,
    };

    motions.push(move);
    if (isCut && currentLayer) currentLayer.moves.push(move);
  }

  return {
    motions,
    layers,
    bounds: computeBounds(motions),
  };
}

function axisValue(line, axis, current, absolute) {
  const match = line.match(new RegExp(`${axis}(-?\\d*\\.?\\d+)`));
  if (!match) return current;
  const value = Number(match[1]);
  return absolute ? value : current + value;
}

function feedValue(line, current) {
  const match = line.match(/F(-?\d*\.?\d+)/);
  return match ? Number(match[1]) : current;
}

function computeBounds(motions) {
  const pts = motions.flatMap((m) => [m.start, m.end]);
  if (!pts.length) return null;
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const zs = pts.map((p) => p.z);
  return {
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minY: Math.min(...ys),
    maxY: Math.max(...ys),
    minZ: Math.min(...zs),
    maxZ: Math.max(...zs),
  };
}

function makeLineSegments(moves, color, opacity = 1) {
  if (!moves.length) return null;
  const positions = [];
  for (const move of moves) {
    positions.push(move.start.x, move.start.y, move.start.z);
    positions.push(move.end.x, move.end.y, move.end.z);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  const material = new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity });
  return new THREE.LineSegments(geometry, material);
}

function clearObject(key) {
  const obj = state.sceneObjects[key];
  if (!obj) return;
  scene.remove(obj);
  obj.geometry?.dispose?.();
  obj.material?.dispose?.();
  state.sceneObjects[key] = null;
}

function updateView() {
  const parsed = state.parsed;
  if (!parsed) return;

  clearObject('cutDone');
  clearObject('cutFuture');
  clearObject('travel');

  const doneCuts = [];
  const futureCuts = [];
  const travelMoves = parsed.motions.filter((m) => m.type === 'travel');

  parsed.layers.forEach((layer, layerIndex) => {
    if (layerIndex < state.currentLayer) {
      doneCuts.push(...layer.moves);
      return;
    }
    if (layerIndex > state.currentLayer) {
      futureCuts.push(...layer.moves);
      return;
    }
    layer.moves.forEach((move, moveIndex) => {
      if (moveIndex <= state.currentSegment) doneCuts.push(move);
      else futureCuts.push(move);
    });
  });

  const cutDone = makeLineSegments(doneCuts, 0x5eead4, 1);
  if (cutDone) {
    scene.add(cutDone);
    state.sceneObjects.cutDone = cutDone;
  }

  if (ui.ghostFuture.checked) {
    const cutFuture = makeLineSegments(futureCuts, 0x60a5fa, 0.18);
    if (cutFuture) {
      scene.add(cutFuture);
      state.sceneObjects.cutFuture = cutFuture;
    }
  }

  if (ui.showTravel.checked) {
    const travel = makeLineSegments(travelMoves, 0xf59e0b, 0.26);
    if (travel) {
      scene.add(travel);
      state.sceneObjects.travel = travel;
    }
  }

  const layerCount = parsed.layers.length;
  ui.layerValue.textContent = `${layerCount ? state.currentLayer + 1 : 0} / ${layerCount}`;
  const activeLayer = parsed.layers[state.currentLayer];
  const activeCount = activeLayer?.moves.length ?? 0;
  ui.segmentValue.textContent = `${activeCount ? state.currentSegment + 1 : 0} / ${activeCount}`;

  ui.layerSlider.max = Math.max(layerCount - 1, 0);
  ui.layerSlider.value = Math.min(state.currentLayer, Math.max(layerCount - 1, 0));
  ui.layerSlider.disabled = layerCount === 0;

  ui.segmentSlider.max = Math.max(activeCount - 1, 0);
  ui.segmentSlider.value = Math.min(state.currentSegment, Math.max(activeCount - 1, 0));
  ui.segmentSlider.disabled = activeCount === 0;

  ui.prevLayerBtn.disabled = state.currentLayer <= 0;
  ui.nextLayerBtn.disabled = state.currentLayer >= layerCount - 1;
  ui.prevSegBtn.disabled = state.currentSegment <= 0;
  ui.nextSegBtn.disabled = state.currentSegment >= activeCount - 1;
}

function fitCamera() {
  const bounds = state.parsed?.bounds;
  if (!bounds) return;
  const center = new THREE.Vector3(
    (bounds.minX + bounds.maxX) / 2,
    (bounds.minY + bounds.maxY) / 2,
    (bounds.minZ + bounds.maxZ) / 2,
  );
  const sizeX = bounds.maxX - bounds.minX;
  const sizeY = bounds.maxY - bounds.minY;
  const sizeZ = Math.max(bounds.maxZ - bounds.minZ, 1);
  const maxSize = Math.max(sizeX, sizeY, sizeZ);
  camera.position.set(center.x + maxSize * 1.4, center.y - maxSize * 1.6, center.z + maxSize * 1.1);
  controls.target.copy(center);
  controls.update();
}

function populateStats(parsed) {
  ui.statLayers.textContent = String(parsed.layers.length);
  ui.statCutMoves.textContent = String(parsed.motions.filter((m) => m.type === 'cut').length);
  ui.statTravelMoves.textContent = String(parsed.motions.filter((m) => m.type === 'travel').length);
  if (!parsed.bounds) {
    ui.statBounds.textContent = '—';
    return;
  }
  const b = parsed.bounds;
  ui.statBounds.textContent = `X ${fmt(b.minX)}...${fmt(b.maxX)} | Y ${fmt(b.minY)}...${fmt(b.maxY)} | Z ${fmt(b.minZ)}...${fmt(b.maxZ)}`;
}

function fmt(value) {
  return Number(value).toFixed(2);
}

function loadText(text, name = 'G-code file') {
  const parsed = parseGcode(text);
  state.parsed = parsed;
  state.currentLayer = 0;
  state.currentSegment = 0;
  populateStats(parsed);
  updateView();
  fitCamera();
  ui.fileMeta.innerHTML = `<strong>${name}</strong><br>${parsed.motions.length} motion lines parsed`;
  setStatus(parsed.motions.length ? 'Loaded' : 'No motion found');
}

ui.fileInput.addEventListener('change', async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  const text = await file.text();
  loadText(text, file.name);
});

['dragenter', 'dragover'].forEach((type) => {
  document.addEventListener(type, (event) => {
    event.preventDefault();
  });
});
document.addEventListener('drop', async (event) => {
  event.preventDefault();
  const file = event.dataTransfer?.files?.[0];
  if (!file) return;
  const text = await file.text();
  loadText(text, file.name);
});

ui.layerSlider.addEventListener('input', () => {
  state.currentLayer = Number(ui.layerSlider.value);
  state.currentSegment = 0;
  updateView();
});
ui.segmentSlider.addEventListener('input', () => {
  state.currentSegment = Number(ui.segmentSlider.value);
  updateView();
});
ui.prevLayerBtn.addEventListener('click', () => {
  if (!state.parsed) return;
  state.currentLayer = Math.max(0, state.currentLayer - 1);
  state.currentSegment = 0;
  updateView();
});
ui.nextLayerBtn.addEventListener('click', () => {
  if (!state.parsed) return;
  state.currentLayer = Math.min(state.parsed.layers.length - 1, state.currentLayer + 1);
  state.currentSegment = 0;
  updateView();
});
ui.prevSegBtn.addEventListener('click', () => {
  state.currentSegment = Math.max(0, state.currentSegment - 1);
  updateView();
});
ui.nextSegBtn.addEventListener('click', () => {
  const activeCount = state.parsed?.layers[state.currentLayer]?.moves.length ?? 0;
  state.currentSegment = Math.min(activeCount - 1, state.currentSegment + 1);
  updateView();
});
ui.fitBtn.addEventListener('click', fitCamera);
ui.showTravel.addEventListener('change', updateView);
ui.ghostFuture.addEventListener('change', updateView);
ui.showGrid.addEventListener('change', () => {
  state.sceneObjects.grid.visible = ui.showGrid.checked;
});
ui.showAxes.addEventListener('change', () => {
  state.sceneObjects.axes.visible = ui.showAxes.checked;
});

const demo = `
G21
G90
G0 X0 Y0 Z5
G1 Z-0.2 F120
G1 X40 Y0 F300
Y4
X0
Y8
X40
G0 Z5
G0 X0 Y0
G1 Z-0.4 F120
G1 X40 Y0 F300
Y4
X0
Y8
X40
`;
loadText(demo, 'demo.gcode');
