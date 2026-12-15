import * as THREE from 'https://unpkg.com/three@0.160.0/build/three.module.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { createAnnotationSystem, getMediaLocal, saveMediaLocal } from './annotations.js';

const canvas = document.getElementById('scene');
const loaderEl = document.getElementById('loader');
// Safety: hide the loader after 15 seconds no matter what
setTimeout(() => loaderEl.classList.add('hidden'), 15000);
const fileInput = document.getElementById('fileInput');
const fitExtentBtn = document.getElementById('fitExtentBtn');
const fitSelectionBtn = document.getElementById('fitSelectionBtn');
const addBtn = document.getElementById('addAnnotation');
const clearBtn = document.getElementById('clearSelectionBtn');
const filterSelect = document.getElementById('filterStatus');
const treeListEl = document.getElementById('tree-list');
const elementCount = document.getElementById('element-count');
const exportCsvBtn = document.getElementById('exportCsvBtn');
const shareBtn = document.getElementById('shareBtn');
const objectTreeEl = document.getElementById('object-tree');
const treeToggle = document.getElementById('tree-toggle');

// Phones and tablets: trade a little sharpness for a much smoother frame rate and less battery drain.
const isTouchDevice = window.matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
const isSmallScreen = window.matchMedia('(max-width: 768px)').matches;
const isMobile = isTouchDevice && (isSmallScreen || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent));
const exportBundleBtn = document.getElementById('exportBundleBtn');
const importBundleInput = document.getElementById('importBundleInput');

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x202020);
scene.fog = new THREE.Fog(0x202020, 50, 300);

const camera = new THREE.PerspectiveCamera(45, (canvas.clientWidth || window.innerWidth) / (canvas.clientHeight || window.innerHeight), 0.1, 5000);
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: !isMobile,
  powerPreference: isMobile ? 'default' : 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobile ? 1.5 : 2));
renderer.setSize(canvas.clientWidth || window.innerWidth, canvas.clientHeight || window.innerHeight, false);
renderer.shadowMap.enabled = !isMobile;
renderer.toneMapping = THREE.ACESFilmicToneMapping;

// Render only when something changed instead of 60 times a second.
let needsRender = true;
const requestRender = () => { needsRender = true; };

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.screenSpacePanning = true;
controls.zoomToCursor = true;
controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
controls.addEventListener('change', requestRender);

scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 1.0));
const dirLight = new THREE.DirectionalLight(0xffffff, 2.0);
dirLight.position.set(20, 40, 20); dirLight.castShadow = !isMobile; scene.add(dirLight);
scene.add(new THREE.AmbientLight(0xffffff, 0.4));

const gridHelper = new THREE.GridHelper(500, 100, 0x555555, 0x333333);
gridHelper.material.opacity = 0.5; gridHelper.material.transparent = true;
scene.add(gridHelper);

const draco = new DRACOLoader();
draco.setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/libs/draco/');
const gltfLoader = new GLTFLoader();
gltfLoader.setDRACOLoader(draco);

let currentModel = null;
let currentSelection = []; 
let hoveredPart = null;
const getModel = () => currentModel;

const COLOR_SELECTED = 0x0078d4;
const COLOR_HOVER = 0x00a2ff;

function updateHighlighting() {
  if (!currentModel) return;
  requestRender();
  currentModel.traverse((child) => {
    if (child.isMesh && child.material && child.userData.originalColor !== undefined) {
      child.material.color.setHex(child.userData.originalColor);
      if (child.material.emissive) child.material.emissive.setHex(0x000000);
      const isSelected = currentSelection.some(sel => sel.uuid === child.uuid);
      const isHovered = hoveredPart && hoveredPart.uuid === child.uuid;
      if (isSelected) {
        child.material.color.setHex(COLOR_SELECTED);
        if (child.material.emissive) child.material.emissive.setHex(0x002244);
      } else if (isHovered) {
        child.material.color.setHex(COLOR_HOVER);
        if (child.material.emissive) child.material.emissive.setHex(0x003366);
      }
    }
  });
}

function updateSelectionUI() {
  document.querySelectorAll('.tree-item').forEach(el => {
    el.classList.toggle('selected', currentSelection.some(p => p.uuid === el.dataset.uuid));
  });
  if (currentSelection.length > 0) {
    addBtn.disabled = false;
    addBtn.style.opacity = '1';
    addBtn.textContent = `📍 Add (${currentSelection.length})`;
  } else {
    addBtn.disabled = true;
    addBtn.style.opacity = '0.5';
    addBtn.textContent = `📍 Add`;
    anno.closePanel();
  }
}

function toggleSelection(part) {
  if (!part) return;
  const index = currentSelection.findIndex(p => p.uuid === part.uuid);
  if (index > -1) currentSelection.splice(index, 1);
  else currentSelection.push(part);
  updateHighlighting();
  updateSelectionUI();
}

function clearSelection() {
  currentSelection = [];
  updateHighlighting();
  updateSelectionUI();
}

const raycaster = new THREE.Raycaster();
const mouse = new THREE.Vector2();
let isTouch = false;

function getIntersectedPart(event) {
  if (!currentModel) return null;
  const rect = renderer.domElement.getBoundingClientRect();
  const clientX = event.touches ? event.touches[0].clientX : event.clientX;
  const clientY = event.touches ? event.touches[0].clientY : event.clientY;
  mouse.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  mouse.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(mouse, camera);
  const hits = raycaster.intersectObject(currentModel, true);
  if (hits.length > 0) return hits[0].object;
  return null;
}

let pendingHoverEvent = null;
renderer.domElement.addEventListener('mousemove', (event) => {
  if (isTouch || event.buttons) return; // no hover on touch screens or while dragging
  const scheduled = pendingHoverEvent !== null;
  pendingHoverEvent = event;
  if (scheduled) return;
  requestAnimationFrame(() => {
    const e = pendingHoverEvent; pendingHoverEvent = null;
    if (document.getElementById('place-mode-hint').classList.contains('active')) return;
    const hitPart = getIntersectedPart(e);
    if (hitPart !== hoveredPart) {
      hoveredPart = hitPart;
      renderer.domElement.style.cursor = hoveredPart ? 'pointer' : 'grab';
      updateHighlighting();
    }
  });
});

let mouseDownPos = { x: 0, y: 0 };

renderer.domElement.addEventListener('mousedown', (e) => { 
  isTouch = false;
  mouseDownPos = { x: e.clientX, y: e.clientY }; 
});
renderer.domElement.addEventListener('mouseup', (event) => {
  if (isTouch) return;
  const dragDist = Math.hypot(event.clientX - mouseDownPos.x, event.clientY - mouseDownPos.y);
  if (dragDist > 5 || document.getElementById('place-mode-hint').classList.contains('active')) return;
  const hitPart = getIntersectedPart(event);
  if (hitPart) toggleSelection(hitPart);
  else clearSelection();
});

renderer.domElement.addEventListener('touchstart', (e) => { 
  isTouch = true;
  if(e.touches.length > 0) mouseDownPos = { x: e.touches[0].clientX, y: e.touches[0].clientY }; 
}, { passive: true });
renderer.domElement.addEventListener('touchend', (event) => {
  if (!event.changedTouches || event.changedTouches.length === 0) return;
  const touch = event.changedTouches[0];
  const dragDist = Math.hypot(touch.clientX - mouseDownPos.x, touch.clientY - mouseDownPos.y);
  if (dragDist > 10 || document.getElementById('place-mode-hint').classList.contains('active')) return;
  const hitPart = getIntersectedPart(touch);
  if (hitPart) toggleSelection(hitPart);
  else clearSelection();
  setTimeout(() => { isTouch = false; }, 300);
});

function fitCameraToObjects(objects, offset = 1.5) {
  if (!objects || objects.length === 0 || !objects[0]) return;
  const box = new THREE.Box3();
  objects.forEach(obj => { if (obj) box.expandByObject(obj); });
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  controls.target.copy(center);
  const maxSize = Math.max(size.x, size.y, size.z);
  if (maxSize === 0) return;
  const fitHeightDistance = maxSize / (2 * Math.atan((Math.PI * camera.fov) / 360));
  const fitWidthDistance = fitHeightDistance / camera.aspect;
  const distance = offset * Math.max(fitHeightDistance, fitWidthDistance);
  const direction = new THREE.Vector3(1, 1, 1).normalize();
  camera.position.copy(center).add(direction.multiplyScalar(distance));
  camera.near = distance / 100; camera.far = distance * 100;
  camera.updateProjectionMatrix();
  controls.update();
  requestRender();
}

const anno = createAnnotationSystem({
  scene, camera, renderer, container: document.getElementById('app'),
  getModel, onPartSelect: () => {}, onFitElement: fitCameraToObjects,
});

let treeParts = [];

function buildObjectTree(model) {
  treeListEl.innerHTML = '';
  treeParts = [];
  let counter = 1;
  model.traverse((node) => {
    if (node.isMesh) {
      node.userData.simpleId = `OBJ_${String(counter).padStart(3, '0')}`;
      treeParts.push(node);
      counter++;
    }
  });
  elementCount.textContent = `(${treeParts.length})`;

  const frag = document.createDocumentFragment();
  treeParts.forEach((part) => {
    const div = document.createElement('div');
    div.className = 'tree-item';
    div.dataset.uuid = part.uuid;
    const nameSpan = document.createElement('span');
    nameSpan.textContent = `[${part.userData.simpleId}] ${part.name || 'Mesh'}`;
    div.appendChild(nameSpan);
    div.addEventListener('mouseenter', () => { hoveredPart = part; updateHighlighting(); });
    div.addEventListener('mouseleave', () => { hoveredPart = null; updateHighlighting(); });
    div.addEventListener('click', (e) => {
      if (e.shiftKey) {
        if (!currentSelection.some(p => p.uuid === part.uuid)) currentSelection.push(part);
        updateHighlighting(); updateSelectionUI();
      } else {
        toggleSelection(part);
      }
    });
    frag.appendChild(div);
  });
  treeListEl.appendChild(frag);
  window.dispatchEvent(new Event('annotations-updated'));
}

window.addEventListener('annotations-updated', () => {
  const annos = anno.getAnnotations();
  document.querySelectorAll('.tree-item').forEach(el => {
    const uuid = el.dataset.uuid;
    const annoForPart = annos.find(a => a.partUUID === uuid || (a.groupUUIDs && a.groupUUIDs.includes(uuid)));
    el.querySelectorAll('.status-badge').forEach(b => b.remove());
    if (annoForPart) {
      const badge = document.createElement('span');
      badge.className = `status-badge status-${annoForPart.status}`;
      badge.textContent = annoForPart.status;
      el.appendChild(badge);
    }
  });
  applyFilter(); 
});

function applyFilter() {
  const filter = filterSelect.value;
  const annos = anno.getAnnotations();
  document.querySelectorAll('.tree-item').forEach(el => {
    const uuid = el.dataset.uuid;
    const annoForPart = annos.find(a => a.partUUID === uuid || (a.groupUUIDs && a.groupUUIDs.includes(uuid)));
    if (filter === 'all') el.classList.remove('dimmed');
    else if (filter === 'none') el.classList.toggle('dimmed', !!annoForPart);
    else el.classList.toggle('dimmed', !annoForPart || annoForPart.status !== filter);
  });
  if (currentModel) {
    currentModel.traverse(node => {
      if (node.isMesh && node.material) {
        const annoForPart = annos.find(a => a.partUUID === node.uuid || (a.groupUUIDs && a.groupUUIDs.includes(node.uuid)));
        const matches = filter === 'all' || (filter === 'none' && !annoForPart) || (annoForPart && annoForPart.status === filter);
        node.material.transparent = !matches;
        node.material.opacity = matches ? 1.0 : 0.15;
      }
    });
  }
  requestRender();
}
filterSelect.addEventListener('change', applyFilter);

function blobToBase64(blob) {
  return new Promise(res => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.readAsDataURL(blob);
  });
}

exportBundleBtn.addEventListener('click', async () => {
  const annos = anno.getAnnotations();
  if (annos.length === 0) return alert("No annotations to export!");
  const bundle = { annotations: [], media: {} };

  for (const a of annos) {
    const clean = { ...a, anchor: a.anchor.toArray(), photos: [...a.photos], audios: [...a.audios] };
    for (const src of [...clean.photos, ...clean.audios]) {
      if (src.startsWith('media://')) {
        const blob = await getMediaLocal(src.slice(8));
        if (blob) bundle.media[src] = await blobToBase64(blob);
      }
    }
    bundle.annotations.push(clean);
  }

  const blob = new Blob([JSON.stringify(bundle)], { type: 'application/json' });
  await shareOrDownload(blob, `inspection_bundle_${new Date().toISOString().slice(0, 10)}.json`, 'Inspection bundle');
});

// On phones, open the share sheet (WhatsApp, Mail, Drive, …); otherwise download the file.
async function shareOrDownload(blob, filename, title) {
  if (isMobile && navigator.canShare) {
    const file = new File([blob], filename, { type: blob.type });
    if (navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title }); return; }
      catch (err) { if (err.name === 'AbortError') return; }
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function csvCell(value) {
  const str = value == null ? '' : String(value);
  return /[",\n\r]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

exportCsvBtn.addEventListener('click', async () => {
  const annos = anno.getAnnotations();
  if (annos.length === 0) return alert("No annotations to export!");
  const idOf = (uuid) => treeParts.find(p => p.uuid === uuid)?.userData.simpleId || uuid;
  const rows = [['SimpleID', 'ObjectName', 'GroupIDs', 'Status', 'Note', 'AnchorX', 'AnchorY', 'AnchorZ', 'PhotoPaths', 'AudioPaths']];
  for (const a of annos) {
    const p = a.anchor.toArray ? a.anchor.toArray() : a.anchor;
    rows.push([
      idOf(a.partUUID), a.partName, (a.groupUUIDs || []).map(idOf).join(' | '), a.status, a.note,
      p[0].toFixed(4), p[1].toFixed(4), p[2].toFixed(4),
      (a.photos || []).join(' | '), (a.audios || []).join(' | '),
    ]);
  }
  const csv = '\uFEFF' + rows.map(r => r.map(csvCell).join(',')).join('\r\n');
  await shareOrDownload(new Blob([csv], { type: 'text/csv' }), `inspection_export_${new Date().toISOString().slice(0, 10)}.csv`, 'Inspection export');
});

// Share a link to the app.
shareBtn.addEventListener('click', async () => {
  const url = location.origin + location.pathname;
  const data = { title: document.title, text: 'Open this 3D inspection', url };
  if (navigator.share) {
    try { await navigator.share(data); return; }
    catch (err) { if (err.name === 'AbortError') return; }
  }
  try {
    await navigator.clipboard.writeText(url);
    anno.toast('Link copied');
  } catch {
    prompt('Copy this link:', url);
  }
});

// Collapsible element list (starts collapsed on small screens to keep the model visible).
function setTreeCollapsed(collapsed) {
  objectTreeEl.classList.toggle('collapsed', collapsed);
  treeToggle.setAttribute('aria-expanded', String(!collapsed));
}
setTreeCollapsed(isSmallScreen);
treeToggle.addEventListener('click', () => setTreeCollapsed(!objectTreeEl.classList.contains('collapsed')));
treeToggle.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); treeToggle.click(); }
});

importBundleInput.addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  let bundle;
  try { bundle = JSON.parse(await file.text()); }
  catch { e.target.value = ''; return alert('This file is not a valid inspection bundle.'); }

  for (const [key, dataUrl] of Object.entries(bundle.media || {})) {
    const res = await fetch(dataUrl);
    const blob = await res.blob();
    await saveMediaLocal(key.slice(8), blob);
  }
  anno.import(bundle.annotations);
  alert(`Imported ${bundle.annotations.length} annotations with ${Object.keys(bundle.media || {}).length} media files.`);
  e.target.value = '';
});

function loadModel(source, isFile = false) {
  loaderEl.classList.remove('hidden');
  if (currentModel) {
    currentModel.traverse((n) => { if (n.isMesh) { n.geometry?.dispose(); n.material?.dispose(); } });
    scene.remove(currentModel); 
    currentModel = null;
  }
  const onLoad = (gltf) => {
    try {
      let root = gltf.scene;
      root.traverse((node) => {
        if (node.isMesh) {
          if (node.material) {
            if (Array.isArray(node.material)) node.material = node.material.map(m => m.clone());
            else node.material = node.material.clone();
          }
          node.castShadow = true; 
          node.receiveShadow = true; 
          if (node.material && node.material.color) node.userData.originalColor = node.material.color.getHex(); 
          if (!node.name) node.name = `Mesh_${node.uuid.substring(0, 4)}`;
        }
      });
      const box = new THREE.Box3().setFromObject(root);
      const center = box.getCenter(new THREE.Vector3());
      root.position.x = -center.x;
      root.position.y = -center.y;
      root.position.z = -center.z;
      root.updateMatrixWorld(true);
      scene.add(root); 
      currentModel = root; 
      requestRender();
      fitCameraToObjects([root]);
      buildObjectTree(root);
    } catch (err) {
      console.error("Mobile rendering error:", err);
      alert("Your phone ran out of memory trying to process this model.");
    } finally {
      loaderEl.classList.add('hidden'); 
    }
  };
  if (isFile) {
    const reader = new FileReader();
    reader.onload = (e) => gltfLoader.parse(e.target.result, '', onLoad, (err) => {
       console.error(err); alert("Failed to parse file."); loaderEl.classList.add('hidden');
    });
    reader.readAsArrayBuffer(source);
  } else {
    fetch(source)
    .then(res => { if (!res.ok) throw new Error(`HTTP ${res.status}`); return res.arrayBuffer(); })
    .then(buffer => {
      gltfLoader.parse(buffer, './models/', onLoad, (err) => {
        console.error(err); alert("Failed to parse model."); loaderEl.classList.add('hidden');
      });
    })
    .catch(err => {
      console.error(err); alert("Failed to fetch model. Check URL."); loaderEl.classList.add('hidden');
    });
  }
}

fileInput.addEventListener('change', (e) => { const f = e.target.files[0]; if (f) loadModel(f, true); });
fitExtentBtn.addEventListener('click', () => fitCameraToObjects([currentModel]));
fitSelectionBtn.addEventListener('click', () => fitCameraToObjects(currentSelection));
clearBtn.addEventListener('click', clearSelection);
addBtn.addEventListener('click', () => { if (currentSelection.length > 0) anno.startPlacing(currentSelection[0], currentSelection); });

// Follow the real canvas size (handles rotation and the phone address bar showing/hiding).
function resizeToCanvas() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
  requestRender();
}
if ('ResizeObserver' in window) new ResizeObserver(resizeToCanvas).observe(canvas);
else window.addEventListener('resize', resizeToCanvas);

function animate() { 
  requestAnimationFrame(animate); 
  controls.update(); // fires 'change' (→ requestRender) while moving or easing out
  if (!needsRender) return;
  needsRender = false;
  renderer.render(scene, camera); 
  anno.update(camera); 
}
animate();

loadModel('./models/model.glb');
