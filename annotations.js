import * as THREE from 'three';

// IndexedDB setup for offline media storage
const DB_NAME = 'inspection_db';
const STORE = 'media';

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveMediaLocal(id, blob) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(blob, id);
    tx.oncomplete = () => resolve(id);
    tx.onerror = () => reject(tx.error);
  });
}

export async function getMediaLocal(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).get(id);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function resolveMediaUrl(src) {
  if (!src.startsWith('media://')) return src;
  const id = src.slice('media://'.length);
  const blob = await getMediaLocal(id);
  return blob ? URL.createObjectURL(blob) : '';
}

export function createAnnotationSystem({
  scene, camera, renderer, container = document.body, getModel = () => null, onPartSelect = () => {}, onFitElement = () => {}
}) {
  let annotations = [];
  let selectedId = null;
  let placeMode = false;
  let nextId = 1;
  let prevModelId = null;
  let forcedTarget = null; 
  let currentSelectionGroup = [];

  const LS_KEY = 'inspection_state_v2';

  function saveToLocal() {
    try {
      const data = annotations.map(a => ({ ...a, anchor: a.anchor.toArray() }));
      localStorage.setItem(LS_KEY, JSON.stringify(data));
    } catch (e) { console.warn("Could not save:", e); }
  }

  function loadFromLocal() {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return;
    try {
      JSON.parse(raw).forEach(a => {
        const anno = { ...a, anchor: new THREE.Vector3(...a.anchor),
                       photos: a.photos || [], audios: a.audios || [], groupUUIDs: a.groupUUIDs || [] };
        annotations.push(anno);
        createPinElement(anno);
        updatePinBadge(anno);
        nextId = Math.max(nextId, anno.id + 1);
      });
      window.dispatchEvent(new Event('annotations-updated'));
    } catch (e) { console.warn(e); }
  }

  async function uploadFile(file) {
    const id = `media_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    await saveMediaLocal(id, file);
    return `media://${id}`;
  }

  /* ---------- DOM Setup ---------- */
  const layer = document.createElement('div'); layer.id = 'annotation-layer'; container.appendChild(layer);

  const panel = document.createElement('div');
  panel.id = 'annotation-panel';
  panel.innerHTML = `
    <div class="panel-header">
      <h2>Inspection</h2>
      <button class="panel-close" title="Close">×</button>
    </div>
    <div class="panel-body">
      <div class="panel-section">
        <label>Selected Element(s)</label>
        <div id="anno-part-name" style="color: #0078d4; font-weight: bold; font-size: 14px;">None</div>
        <button id="anno-fit-btn" class="btn" style="margin-top: 8px; background:#444; border:none; padding:10px; cursor:pointer;">🎯 Zoom to Element</button>
      </div>
      <div class="panel-section">
        <label>Status</label>
        <div class="status-selector">
          <div class="status-option" data-val="ok">OK</div>
          <div class="status-option" data-val="comment">Comment</div>
          <div class="status-option" data-val="rework">Rework</div>
        </div>
      </div>
      <div class="panel-section">
        <label>Note</label>
        <textarea id="anno-note" placeholder="Write a note..."></textarea>
      </div>
      <div class="panel-section">
        <label>Photos (from gallery)</label>
        <div class="attach-row">
          <label class="attach-btn">
            🖼️ Add Photo
            <input type="file" id="anno-photo-input" accept="image/*" multiple />
          </label>
        </div>
        <div class="thumb-grid" id="anno-photos"></div>
      </div>
      <div class="panel-section">
        <label>Audio (from file)</label>
        <div class="attach-row">
          <label class="attach-btn">
            🎵 Add Audio
            <input type="file" id="anno-audio-input" accept="audio/*" />
          </label>
        </div>
        <div id="anno-audios" style="display:flex;flex-direction:column;gap:8px;"></div>
      </div>
    </div>
    <div class="panel-footer">
      <button class="btn-danger" id="anno-delete">Delete</button>
      <button class="btn-primary" id="anno-save">Save</button>
    </div>
  `;
  container.appendChild(panel);

  const hint = document.createElement('div'); hint.id = 'place-mode-hint'; container.appendChild(hint);
  const toast = document.createElement('div'); toast.id = 'anno-toast'; container.appendChild(toast);

  const partNameEl = panel.querySelector('#anno-part-name');
  const noteEl     = panel.querySelector('#anno-note');
  const photosEl   = panel.querySelector('#anno-photos');
  const audiosEl   = panel.querySelector('#anno-audios');
  const photoInput = panel.querySelector('#anno-photo-input');
  const audioInput = panel.querySelector('#anno-audio-input');
  const saveBtn    = panel.querySelector('#anno-save');
  const deleteBtn  = panel.querySelector('#anno-delete');
  const closeBtn   = panel.querySelector('.panel-close');
  const fitBtn     = panel.querySelector('#anno-fit-btn');
  const statusOpts = panel.querySelectorAll('.status-option');

  let currentDraftStatus = 'ok';

  function showToast(msg) {
    toast.textContent = msg; toast.classList.add('show');
    setTimeout(() => toast.classList.remove('show'), 1800);
  }

  const raycaster = new THREE.Raycaster();
  const mouse = new THREE.Vector2();

  function raycastFromEvent(event) {
    const rect = renderer.domElement.getBoundingClientRect();
    const clientX = event.touches ? event.touches[0].clientX : event.clientX;
    const clientY = event.touches ? event.touches[0].clientY : event.clientY;
    mouse.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    mouse.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(mouse, camera);
    const model = getModel();
    if (!model) return null;
    const hits = raycaster.intersectObject(model, true);
    return hits.length ? hits[0] : null;
  }

  const pinEls = new Map();

  function createPinElement(anno) {
    const el = document.createElement('div');
    el.className = 'annotation-pin';
    el.dataset.id = anno.id;
    el.dataset.status = anno.status; 
    el.textContent = anno.partName; 
    el.addEventListener('click', (e) => { e.stopPropagation(); openPanel(anno.id); });
    layer.appendChild(el);
    pinEls.set(anno.id, el);
    return el;
  }

  function updatePinBadge(anno) {
    const el = pinEls.get(anno.id);
    if (!el) return;
    const count = anno.photos.length + anno.audios.length;
    let badge = el.querySelector('.badge');
    if (count > 0) {
      if (!badge) { badge = document.createElement('span'); badge.className = 'badge'; el.appendChild(badge); }
      badge.textContent = count;
    } else if (badge) { badge.remove(); }
  }

  function removePinElement(id) {
    const el = pinEls.get(id);
    if (el) { el.remove(); pinEls.delete(id); }
  }

  const tmpVec = new THREE.Vector3();

  function updateInternal(activeCamera) {
    const model = getModel();
    if (model?.uuid !== prevModelId) {
      prevModelId = model?.uuid;
      pinEls.forEach((_, id) => removePinElement(id)); 
      closePanel();
      annotations.forEach(anno => createPinElement(anno));
    }

    const rect = renderer.domElement.getBoundingClientRect();
    const w = rect.width;
    const h = rect.height;

    for (const anno of annotations) {
      const el = pinEls.get(anno.id);
      if (!el) continue;
      tmpVec.copy(anno.anchor).project(activeCamera);
      if (tmpVec.z > 1) { el.style.display = 'none'; continue; }
      el.style.display = '';
      const x = (tmpVec.x * 0.5 + 0.5) * w;
      const y = (-tmpVec.y * 0.5 + 0.5) * h;
      el.style.transform = `translate(${x}px, ${y}px)`;
    }
  }

  function enablePlaceMode(targetObject = null, group = []) {
    placeMode = true; forcedTarget = targetObject; currentSelectionGroup = group;
    hint.classList.add('active'); renderer.domElement.style.cursor = 'crosshair';
    hint.textContent = targetObject ? `Tap to place pin for ${group.length > 1 ? 'Group' : targetObject.name}` : 'Tap a part to place pin • Esc to cancel';
  }

  function disablePlaceMode() {
    placeMode = false; forcedTarget = null; currentSelectionGroup = [];
    hint.classList.remove('active'); renderer.domElement.style.cursor = '';
  }

  function onCanvasClick(event) {
    if (!placeMode) return;
    const hit = raycastFromEvent(event);
    if (!hit) return;

    let targetRoot = forcedTarget || hit.object;
    const id = nextId++;
    const anno = {
      id, anchor: hit.point.clone(), 
      partName: currentSelectionGroup.length > 1 ? `Group (${currentSelectionGroup.length})` : (targetRoot.name || 'Unnamed'),
      partUUID: targetRoot.uuid, 
      groupUUIDs: currentSelectionGroup.map(g => g.uuid),
      note: '', status: 'ok', photos: [], audios: [],
    };
    
    annotations.push(anno);
    createPinElement(anno);
    disablePlaceMode();
    openPanel(id);
    showToast(`Placed on ${anno.partName}`);
    onPartSelect(targetRoot);
    saveToLocal();
    window.dispatchEvent(new Event('annotations-updated'));
  }

  renderer.domElement.addEventListener('click', onCanvasClick);
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (placeMode) disablePlaceMode(); else if (panel.classList.contains('open')) closePanel(); } });

  function getSelected() { return annotations.find((a) => a.id === selectedId); }

  statusOpts.forEach(opt => {
    opt.addEventListener('click', () => {
      statusOpts.forEach(o => o.classList.remove('selected'));
      opt.classList.add('selected');
      currentDraftStatus = opt.dataset.val;
    });
  });

  function openPanel(id) {
    selectedId = id;
    const anno = getSelected();
    if (!anno) return;
    pinEls.forEach((el, pinId) => el.classList.toggle('active', pinId === id));
    partNameEl.textContent = anno.partName;
    noteEl.value = anno.note;
    currentDraftStatus = anno.status || 'ok';
    statusOpts.forEach(opt => { opt.classList.toggle('selected', opt.dataset.val === currentDraftStatus); });
    renderPhotos(anno); renderAudios(anno);
    panel.classList.add('open');
  }

  function closePanel() {
    selectedId = null; panel.classList.remove('open');
    pinEls.forEach((el) => el.classList.remove('active'));
    onPartSelect(null); 
  }

  closeBtn.addEventListener('click', closePanel);
  
  fitBtn.addEventListener('click', () => {
    const anno = getSelected();
    if (anno && anno.groupUUIDs && anno.groupUUIDs.length > 0) {
       const part = getModel().getObjectByProperty('uuid', anno.groupUUIDs[0]);
       if (part) onFitElement([part]);
    }
  });

  async function renderPhotos(anno) {
    let imageModal = null;

function ensureImageModal() {
  if (imageModal) return;
  imageModal = document.createElement('div');
  imageModal.id = 'anno-image-modal';
  imageModal.innerHTML = `
    <button class="close">×</button>
    <img alt="preview" />
  `;
  imageModal.querySelector('.close').onclick = () => imageModal.classList.remove('show');
  imageModal.onclick = (e) => { if (e.target === imageModal) imageModal.classList.remove('show'); };
  document.body.appendChild(imageModal);
}

async function renderPhotos(anno) {
  photosEl.innerHTML = '';
  for (let idx = 0; idx < anno.photos.length; idx++) {
    const src = anno.photos[idx];
    const url = await resolveMediaUrl(src);
    if (!url) continue;

    const div = document.createElement('div');
    div.className = 'thumb';
    div.innerHTML = `<img src="${url}" /><button class="remove">×</button>`;

    // 👉 Click image → open full-size modal
    div.querySelector('img').addEventListener('click', (e) => {
      e.stopPropagation();
      ensureImageModal();
      imageModal.querySelector('img').src = url;
      imageModal.classList.add('show');
    });

    div.querySelector('.remove').addEventListener('click', (e) => {
      e.stopPropagation();
      anno.photos.splice(idx, 1);
      renderPhotos(anno);
      updatePinBadge(anno);
      saveToLocal();
    });

    photosEl.appendChild(div);
  }
}
  }

  photoInput.addEventListener('change', async (e) => {
    const anno = getSelected(); if (!anno) return;
    const files = Array.from(e.target.files);
    if (files.length === 0) return;
    showToast('Adding photo...');
    for (const file of files) {
      const url = await uploadFile(file);
      if (url) { anno.photos.push(url); await renderPhotos(anno); updatePinBadge(anno); }
    }
    saveToLocal(); 
    photoInput.value = '';
  });

  audioInput.addEventListener('change', async (e) => {
    const anno = getSelected(); if (!anno) return;
    const files = Array.from(e.target.files);
    if (files.length === 0) return;
    showToast('Adding audio...');
    for (const file of files) {
      const url = await uploadFile(file);
      if (url) { anno.audios.push(url); await renderAudios(anno); updatePinBadge(anno); }
    }
    saveToLocal(); 
    audioInput.value = '';
  });

  async function renderAudios(anno) {
    audiosEl.innerHTML = '';
    for (let idx = 0; idx < anno.audios.length; idx++) {
      const src = anno.audios[idx];
      const url = await resolveMediaUrl(src);
      if (!url) continue;
      const div = document.createElement('div'); div.className = 'audio-item';
      div.innerHTML = `<audio controls src="${url}"></audio><button class="remove">×</button>`;
      div.querySelector('.remove').addEventListener('click', () => {
        anno.audios.splice(idx, 1); renderAudios(anno); updatePinBadge(anno); saveToLocal();
      });
      audiosEl.appendChild(div);
    }
  }

  saveBtn.addEventListener('click', () => {
    const anno = getSelected(); if (!anno) return;
    anno.note = noteEl.value; anno.status = currentDraftStatus;
    const el = pinEls.get(anno.id);
    if (el) el.dataset.status = anno.status;
    showToast('Saved'); closePanel();
    saveToLocal(); 
    window.dispatchEvent(new Event('annotations-updated'));
  });

  deleteBtn.addEventListener('click', () => {
    const anno = getSelected(); if (!anno) return;
    if (!confirm(`Delete annotation?`)) return;
    annotations = annotations.filter(a => a.id !== anno.id);
    removePinElement(anno.id); closePanel();
    saveToLocal(); 
    window.dispatchEvent(new Event('annotations-updated'));
  });

  loadFromLocal();

  return {
    startPlacing: (target, group) => enablePlaceMode(target, group),
    cancelPlacing: disablePlaceMode,
    update: (cam) => updateInternal(cam || camera),
    getAnnotations: () => annotations,
    openPanel: (id) => openPanel(id),
    closePanel: () => closePanel(),
    getMediaLocal, saveMediaLocal,
    import: (data) => {
      annotations = [];
      pinEls.forEach((_, id) => removePinElement(id));
      closePanel();
      data.forEach((a, index) => {
        const newAnno = {
          ...a, id: index + 1,
          anchor: a.anchor.isVector3 ? a.anchor : new THREE.Vector3(a.anchor[0], a.anchor[1], a.anchor[2]),
          photos: a.photos || [], audios: a.audios || [], groupUUIDs: a.groupUUIDs || []
        };
        annotations.push(newAnno);
        createPinElement(newAnno);
        updatePinBadge(newAnmo);
      });
      nextId = annotations.length + 1;
      saveToLocal(); 
      window.dispatchEvent(new Event('annotations-updated'));
    }
  };
}