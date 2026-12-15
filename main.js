import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { createAnnotationSystem, getMediaLocal, saveMediaLocal } from './annotations.js';

const canvas = document.getElementById('scene');
const loaderEl = document.getElementById('loader');
const fileInput = document.getElementById('fileInput');
const fitExtentBtn = document.getElementById('fitExtentBtn');
const fitSelectionBtn = document.getElementById('fitSelectionBtn');
const addBtn = document.getElementById('addAnnotation');
const clearBtn = document.getElementById('clearSelectionBtn');
const filterSelect = document.getElementById('filterStatus');
const treeListEl = document.getElementById('tree-list');
const elementCount = document.getElementById('element-count');
const exportCsvBtn = document.getElementById('exportCsvBtn');
const importCsvInput = document.getElementById('importCsvInput');
const exportBundleBtn = document.getElementById('exportBundleBtn');
const importBundleInput = document.getElementById('importBundleInput');

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x202020);
scene.fog = new THREE.Fog(0x202020, 50, 300);

const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 5000);
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping;

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.screenSpacePanning = true;
controls.zoomToCursor = true;
controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };

scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 1.0));
const dirLight = new THREE.DirectionalLight(0xffffff, 2.0);
dirLight.position.set(20, 40, 20); dirLight.castShadow = true; scene.add(dirLight);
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

renderer.domElement.addEventListener('mousemove', (event) => {
  if (document.getElementById('place-mode-hint').classList.contains('active') || controls._isDragging) return;
  const hitPart = getIntersectedPart(event);
  if (hitPart !== hoveredPart) {
    hoveredPart = hitPart;
    renderer.domElement.style.cursor = hoveredPart ? 'pointer' : 'grab';
    updateHighlighting();
  }
});

let mouseDownPos = { x: 0, y: 0 };
let isTouch = false;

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
    treeListEl.appendChild(div);
  });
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
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `inspection_bundle_${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
});

importBundleInput.addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const bundle = JSON.parse(await file.text());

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
    fetch(source, { headers: { 'ngrok-skip-browser-warning': 'true' } })
    .then(res => res.arrayBuffer())
    .then(buffer => {
      gltfLoader.parse(buffer, './models/', onLoad, (err) => {
        console.error(err); alert("Failed to parse model."); loaderEl.classList.add('hidden');
      });
    })import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { createAnnotationSystem, getMediaLocal, saveMediaLocal } from './annotations.js';

const canvas = document.getElementById('scene');
const loaderEl = document.getElementById('loader');
const fileInput = document.getElementById('fileInput');
const fitExtentBtn = document.getElementById('fitExtentBtn');
const fitSelectionBtn = document.getElementById('fitSelectionBtn');
const addBtn = document.getElementById('addAnnotation');
const clearBtn = document.getElementById('clearSelectionBtn');
const filterSelect = document.getElementById('filterStatus');
const treeListEl = document.getElementById('tree-list');
const elementCount = document.getElementById('element-count');
const exportCsvBtn = document.getElementById('exportCsvBtn');
const exportBundleBtn = document.getElementById('exportBundleBtn');
const importBundleInput = document.getElementById('importBundleInput');

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x202020);
scene.fog = new THREE.Fog(0x202020, 50, 300);

const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 5000);
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping;

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.screenSpacePanning = true;
controls.zoomToCursor = true;
controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };

scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 1.0));
const dirLight = new THREE.DirectionalLight(0xffffff, 2.0);
dirLight.position.set(20, 40, 20); dirLight.castShadow = true; scene.add(dirLight);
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

function hideLoader() {
  loaderEl.classList.add('hidden');
}

function updateHighlighting() {
  if (!currentModel) return;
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

renderer.domElement.addEventListener('mousemove', (event) => {
  if (document.getElementById('place-mode-hint').classList.contains('active') || controls._isDragging) return;
  const hitPart = getIntersectedPart(event);
  if (hitPart !== hoveredPart) {
    hoveredPart = hitPart;
    renderer.domElement.style.cursor = hoveredPart ? 'pointer' : 'grab';
    updateHighlighting();
  }
});

let mouseDownPos = { x: 0, y: 0 };
let isTouch = false;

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
    treeListEl.appendChild(div);
  });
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
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `inspection_bundle_${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
});

importBundleInput.addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const bundle = JSON.parse(await file.text());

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
      fitCameraToObjects([root]);
      buildObjectTree(root);
    } catch (err) {
      console.error("Rendering error:", err);
      alert("Could not process model.");
    } finally {
      hideLoader(); 
    }
  };
  if (isFile) {
    const reader = new FileReader();
    reader.onload = (e) => gltfLoader.parse(e.target.result, '', onLoad, (err) => {
       console.error(err); alert("Failed to parse file."); hideLoader();
    });
    reader.readAsArrayBuffer(source);
  } else {
    // Auto-load attempt – fails gracefully
    fetch(source)
    .then(res => {
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.arrayBuffer();
    })
    .then(buffer => {
      gltfLoader.parse(buffer, './models/', onLoad, (err) => {
        console.error(err); hideLoader();
      });
    })
    .catch(err => {
      console.warn("Auto-load skipped:", err.message);
      hideLoader();
    });
  }
}

fileInput.addEventListener('change', (e) => { const f = e.target.files[0]; if (f) loadModel(f, true); });
fitExtentBtn.addEventListener('click', () => fitCameraToObjects([currentModel]));
fitSelectionBtn.addEventListener('click', () => fitCameraToObjects(currentSelection));
clearBtn.addEventListener('click', clearSelection);
addBtn.addEventListener('click', () => { if (currentSelection.length > 0) anno.startPlacing(currentSelection[0], currentSelection); });

window.addEventListener('resize', () => { 
  camera.aspect = window.innerWidth / window.innerHeight; 
  camera.updateProjectionMatrix(); 
  renderer.setSize(window.innerWidth, window.innerHeight); 
});

function animate() { 
  requestAnimationFrame(animate); 
  controls.update(); 
  renderer.render(scene, camera); 
  anno.update(camera); 
}
animate();

// Try to auto-load but DO NOT block the UI if it fails
loadModel('./models/model.glb');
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

window.addEventListener('resize', () => { 
  camera.aspect = window.innerWidth / window.innerHeight; 
  camera.updateProjectionMatrix(); 
  renderer.setSize(window.innerWidth, window.innerHeight); 
});

function animate() { 
  requestAnimationFrame(animate); 
  controls.update(); 
  renderer.render(scene, camera); 
  anno.update(camera); 
}
animate();

loadModel('./models/model.glb');