// Standalone Spark v0.4.0 Web / PWA Exporter (supports multi-file AST, components,
// functions, async fetch, tabs, modal sheets, search, loading, empty states, lifecycle, and Native Web APIs).
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { parseSpark } from '../parser.js';
import { assertValidSpark } from '../analyzer.js';

const htmlEscape = s => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const jsValue = v => JSON.stringify(v).replaceAll('<', '\\u003c');

const SPARK_CSS = `
:root{--bg:#111813;--surface:#202a22;--accent:#b9f66b;--text:#f4f7ef;--muted:rgba(244,247,239,.65)}
*{box-sizing:border-box}
html,body{margin:0;min-height:100%;background:var(--bg);color:var(--text);font:16px/1.45 -apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI",system-ui,sans-serif;-webkit-tap-highlight-color:transparent;touch-action:manipulation}
#app{max-width:560px;margin:0 auto;padding:max(24px,env(safe-area-inset-top)) 20px max(96px,env(safe-area-inset-bottom))}
.sp-stack{display:flex;flex-direction:column;gap:14px}
.sp-row{display:flex;flex-direction:row;gap:10px;align-items:center}
.sp-row>*{flex:1}
.sp-grid{display:grid;gap:12px}
.sp-card{background:var(--surface);border-radius:16px;padding:16px;display:flex;flex-direction:column;gap:12px}
.sp-title{font-size:32px;font-weight:700;margin:0;line-height:1.15}
.sp-subtitle{font-size:20px;font-weight:600;margin:0}
.sp-text{font-size:16px;margin:0}
.sp-note{font-size:14px;color:var(--muted);margin:0}
.sp-badge{display:inline-block;align-self:flex-start;font-size:11px;font-weight:700;letter-spacing:.04em;padding:5px 10px;border-radius:999px;background:color-mix(in srgb,var(--accent) 18%,transparent);color:var(--accent)}
.sp-btn{appearance:none;border:0;border-radius:12px;padding:12px 16px;font:600 15px inherit;cursor:pointer;background:var(--accent);color:var(--bg);transition:opacity .15s}
.sp-btn:active{opacity:.8}
.sp-btn.ghost{background:color-mix(in srgb,var(--surface) 75%,transparent);color:var(--accent)}
.sp-input,.sp-textarea,.sp-select,.sp-search{width:100%;padding:12px;border-radius:12px;border:1px solid rgba(255,255,255,.12);background:var(--surface);color:var(--text);font:15px inherit}
.sp-search{border-radius:999px;padding:11px 16px}
.sp-toggle{display:flex;justify-content:space-between;align-items:center;gap:12px}
.sp-progress{width:100%;height:10px;border-radius:999px;background:rgba(255,255,255,.12);overflow:hidden}
.sp-progress>div{height:100%;background:var(--accent);border-radius:999px;transition:width .2s}
.sp-divider{border:0;border-top:1px solid rgba(255,255,255,.12);margin:4px 0}
.sp-img{width:100%;height:180px;object-fit:cover;border-radius:12px}
.sp-loading{display:flex;align-items:center;gap:10px;padding:14px;border-radius:14px;background:var(--surface);color:var(--muted);font-size:14px}
.sp-spinner{width:18px;height:18px;border:2.5px solid rgba(255,255,255,.2);border-top-color:var(--accent);border-radius:50%;animation:sp-spin .7s linear infinite}
@keyframes sp-spin{to{transform:rotate(360deg)}}
.sp-empty{text-align:center;padding:28px 18px;border-radius:16px;background:var(--surface);display:flex;flex-direction:column;gap:6px}
.sp-tabs{position:fixed;left:0;right:0;bottom:0;background:color-mix(in srgb,var(--surface) 92%,black);backdrop-filter:blur(12px);border-top:1px solid rgba(255,255,255,.1);display:flex;justify-content:space-around;padding:8px 8px max(12px,env(safe-area-inset-bottom));z-index:40}
.sp-tab{background:none;border:0;color:var(--muted);display:flex;flex-direction:column;align-items:center;gap:2px;font:600 11px inherit;cursor:pointer;padding:4px 12px}
.sp-tab.active{color:var(--accent)}
.sp-tab-icon{font-size:20px;line-height:1}
.sp-sheet-backdrop{position:fixed;inset:0;background:rgba(0,0,0,.55);display:flex;align-items:flex-end;justify-content:center;z-index:60}
.sp-sheet{width:100%;max-width:560px;background:var(--bg);border-radius:22px 22px 0 0;padding:20px 20px max(24px,env(safe-area-inset-bottom));max-height:85vh;overflow:auto;display:flex;flex-direction:column;gap:14px}
.sp-sheet-head{display:flex;justify-content:space-between;align-items:center}
.sp-toast{position:fixed;left:50%;bottom:84px;transform:translateX(-50%);background:var(--surface);color:var(--text);padding:10px 18px;border-radius:999px;font:600 14px inherit;box-shadow:0 8px 24px rgba(0,0,0,.35);z-index:80}
`;

export async function exportSparkWeb(source, { ast: preResolvedAst = null, filename = 'main.spark', networkPermissions = null, liveReloadVersion = null } = {}) {
  const ast = preResolvedAst || parseSpark(source, filename);
  assertValidSpark(ast, source || '');

  const srcDir = path.dirname(fileURLToPath(import.meta.url));
  const capabilitiesCode = (await readFile(path.resolve(srcDir, '../capabilities.js'), 'utf8')).replace(/^export /gm, '');
  const networkCode = (await readFile(path.resolve(srcDir, '../network.js'), 'utf8')).replace(/^export /gm, '');
  const stdlibCode = (await readFile(path.resolve(srcDir, '../stdlib.js'), 'utf8')).replace(/^export /gm, '');
  const runtimeCode = (await readFile(path.resolve(srcDir, '../runtime.js'), 'utf8'))
    .replace(/^import\s[^;]+;\s*$/gm, '')
    .replace(/^export /gm, '');

  const browserAdapterCode = `
function createBrowserCapabilityAdapter(appName) {
  const filePrefix = 'spark.files.' + appName + ':';
  const notifTimers = new Set();
  let activeRecorder = null;
  let activeAudio = null;
  const supported = new Set(['files', 'deviceInfo', 'openUrl', 'deepLinks']);
  if (typeof navigator !== 'undefined') {
    if ('geolocation' in navigator) supported.add('location');
    if (typeof Notification !== 'undefined') supported.add('notifications');
    if (typeof navigator.vibrate === 'function') supported.add('haptics');
    if (typeof navigator.share === 'function') supported.add('share');
    if (navigator.clipboard) supported.add('clipboard');
    if (navigator.mediaDevices) { supported.add('camera'); supported.add('audio'); }
  }
  if (typeof document !== 'undefined') supported.add('photoLibrary');
  if (typeof DeviceMotionEvent !== 'undefined') supported.add('sensors');
  // Biometrics and hardware-backed secure storage are intentionally NOT supported in plain browsers.

  const pickMedia = (accept, capture) => new Promise((resolve, reject) => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = accept;
    if (capture) inp.setAttribute('capture', capture === 'front' ? 'user' : 'environment');
    inp.onchange = () => {
      const f = inp.files && inp.files[0];
      if (!f) return reject(capabilityError('camera', 'CANCELLED', 'Media selection was cancelled.'));
      const reader = new FileReader();
      reader.onload = () => resolve({ uri: String(reader.result || ''), name: f.name, size: f.size, mimeType: f.type });
      reader.onerror = () => reject(capabilityError('camera', 'READ_FAILED', 'Could not read selected media.'));
      reader.readAsDataURL(f);
    };
    inp.click();
  });

  return {
    name: 'web',
    supported,
    hasCapability(cap) { return supported.has(cap); },
    async permissionStatus(perm) {
      if (perm === 'notifications' && typeof Notification !== 'undefined') {
        return Notification.permission === 'granted' ? 'granted' : Notification.permission === 'denied' ? 'denied' : 'not_determined';
      }
      if (perm === 'biometrics') return 'unsupported';
      return supported.has(perm === 'microphone' ? 'audio' : perm === 'photos' ? 'photoLibrary' : perm === 'motion' ? 'sensors' : perm) ? 'not_determined' : 'unsupported';
    },
    async requestPermission(perm) {
      if (perm === 'notifications' && typeof Notification !== 'undefined') {
        const res = await Notification.requestPermission();
        return res === 'granted' ? 'granted' : 'denied';
      }
      if (perm === 'biometrics') return 'unsupported';
      return this.permissionStatus(perm);
    },
    capturePhoto({ camera = 'rear' } = {}) { return pickMedia('image/*', camera); },
    pickPhoto() { return pickMedia('image/*', null); },
    captureVideo({ camera = 'rear' } = {}) { return pickMedia('video/*', camera); },
    getLocation() {
      if (!navigator.geolocation) throw capabilityError('location', 'UNSUPPORTED', 'Geolocation is not supported in this browser.');
      return new Promise((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(
          p => resolve({ latitude: p.coords.latitude, longitude: p.coords.longitude, altitude: p.coords.altitude || 0, accuracy: p.coords.accuracy || 0, timestamp: p.timestamp }),
          e => reject(capabilityError('location', e.code === 1 ? 'PERMISSION_DENIED' : 'LOCATION_ERROR', e.message || 'Location unavailable.')),
          { enableHighAccuracy: true, timeout: 10000 }
        );
      });
    },
    watchLocation(cb) {
      if (!navigator.geolocation) throw capabilityError('location', 'UNSUPPORTED', 'Geolocation is not supported in this browser.');
      const id = navigator.geolocation.watchPosition(
        p => { cb({ latitude: p.coords.latitude, longitude: p.coords.longitude, altitude: p.coords.altitude || 0, accuracy: p.coords.accuracy || 0, timestamp: p.timestamp }); render(); },
        () => {},
        { enableHighAccuracy: true }
      );
      return () => navigator.geolocation.clearWatch(id);
    },
    async notify({ title, message }) {
      if (typeof Notification === 'undefined') throw capabilityError('notifications', 'UNSUPPORTED', 'Notifications are not supported in this browser.');
      if (Notification.permission === 'default') await Notification.requestPermission();
      if (Notification.permission !== 'granted') throw capabilityError('notifications', 'PERMISSION_DENIED', 'Notification permission was denied.');
      new Notification(title, { body: message });
    },
    async scheduleNotification({ title, at }) {
      if (typeof Notification === 'undefined') throw capabilityError('notifications', 'UNSUPPORTED', 'Notifications are not supported in this browser.');
      const delay = Math.max(0, (typeof at === 'number' ? at : Date.parse(String(at)) || Date.now()) - Date.now());
      const id = setTimeout(() => { notifTimers.delete(id); try { new Notification(title); } catch {} }, Math.min(delay, 2147483647));
      notifTimers.add(id);
    },
    async cancelNotifications() {
      for (const id of notifTimers) clearTimeout(id);
      notifTimers.clear();
    },
    async vibrate(style) {
      if (typeof navigator.vibrate !== 'function') throw capabilityError('haptics', 'UNSUPPORTED', 'Haptic vibration is not supported on this browser.');
      const map = { light: [15], medium: [30], heavy: [55], success: [15, 40, 25], warning: [30, 40, 30], error: [50, 30, 50, 30, 50], selection: [10] };
      navigator.vibrate(map[style] || [20]);
    },
    authenticate() { throw capabilityError('biometrics', 'UNSUPPORTED', 'Biometric authentication requires a native iOS/mobile runtime.'); },
    secureSave() { throw capabilityError('secureStorage', 'UNSUPPORTED', 'Hardware-backed Keychain storage is not available in plain browsers.'); },
    secureRead() { throw capabilityError('secureStorage', 'UNSUPPORTED', 'Hardware-backed Keychain storage is not available in plain browsers.'); },
    secureDelete() { throw capabilityError('secureStorage', 'UNSUPPORTED', 'Hardware-backed Keychain storage is not available in plain browsers.'); },
    async recordAudio() {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        throw capabilityError('audio', 'UNSUPPORTED', 'Audio recording is not supported in this browser.');
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks = [];
      activeRecorder = new MediaRecorder(stream);
      return new Promise((resolve, reject) => {
        activeRecorder.ondataavailable = e => { if (e.data.size > 0) chunks.push(e.data); };
        activeRecorder.onstop = () => {
          stream.getTracks().forEach(t => t.stop());
          const blob = new Blob(chunks, { type: 'audio/webm' });
          resolve({ uri: URL.createObjectURL(blob), size: blob.size, mimeType: blob.type });
        };
        activeRecorder.onerror = () => reject(capabilityError('audio', 'RECORD_ERROR', 'Audio recording failed.'));
        activeRecorder.start();
      });
    },
    async stopRecording() { if (activeRecorder && activeRecorder.state !== 'inactive') activeRecorder.stop(); },
    async playAudio(src) {
      if (activeAudio) activeAudio.pause();
      activeAudio = new Audio(src);
      await activeAudio.play();
    },
    async pauseAudio() { activeAudio?.pause(); },
    async resumeAudio() { await activeAudio?.play(); },
    async stopAudio() { if (activeAudio) { activeAudio.pause(); activeAudio.currentTime = 0; } },
    async writeFile(relPath, content) {
      const safe = validateSandboxPath(relPath);
      const text = typeof content === 'string' ? content : JSON.stringify(content);
      if (text.length > 5 * 1024 * 1024) throw capabilityError('files', 'FILE_TOO_LARGE', 'Files are limited to 5 MB.');
      localStorage.setItem(filePrefix + safe, text);
      return { path: safe, bytes: text.length };
    },
    async readFile(relPath) {
      const safe = validateSandboxPath(relPath);
      const val = localStorage.getItem(filePrefix + safe);
      if (val === null) throw capabilityError('files', 'NOT_FOUND', 'File "' + safe + '" was not found.');
      return val;
    },
    async deleteFile(relPath) {
      const safe = validateSandboxPath(relPath);
      localStorage.removeItem(filePrefix + safe);
      return { deleted: true, path: safe };
    },
    async listFiles() {
      const names = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(filePrefix)) names.push(k.slice(filePrefix.length));
      }
      return names.sort();
    },
    async getDeviceInfo() {
      let batteryLevel = -1, charging = false;
      try {
        if (navigator.getBattery) {
          const b = await navigator.getBattery();
          batteryLevel = Math.round(b.level * 100);
          charging = Boolean(b.charging);
        }
      } catch {}
      return {
        platform: 'web',
        osVersion: navigator.userAgent || 'browser',
        screenWidth: window.innerWidth || 0,
        screenHeight: window.innerHeight || 0,
        batteryLevel,
        charging,
        online: Boolean(navigator.onLine),
        orientation: (window.innerWidth > window.innerHeight) ? 'landscape' : 'portrait'
      };
    },
    watchMotion(cb) {
      if (typeof DeviceMotionEvent === 'undefined') throw capabilityError('sensors', 'UNSUPPORTED', 'Motion sensors are not supported on this browser.');
      const handler = e => {
        const acc = e.accelerationIncludingGravity || { x: 0, y: 0, z: 0 };
        cb({ x: Number(acc.x || 0), y: Number(acc.y || 0), z: Number(acc.z || 0) });
        render();
      };
      window.addEventListener('devicemotion', handler);
      return () => window.removeEventListener('devicemotion', handler);
    },
    async share(text) {
      if (typeof navigator.share !== 'function') throw capabilityError('share', 'UNSUPPORTED', 'Web Share API is not supported on this browser.');
      await navigator.share({ text: String(text) });
    },
    async copyClipboard(text) {
      if (!navigator.clipboard?.writeText) throw capabilityError('clipboard', 'UNSUPPORTED', 'Clipboard write is not supported in this context.');
      await navigator.clipboard.writeText(String(text));
    },
    async readClipboard() {
      if (!navigator.clipboard?.readText) throw capabilityError('clipboard', 'UNSUPPORTED', 'Clipboard read is not supported in this context.');
      return navigator.clipboard.readText();
    },
    async openUrl(url) {
      const u = new URL(String(url));
      if (!['http:', 'https:'].includes(u.protocol)) throw capabilityError('openUrl', 'INVALID_URL', 'Only http/https URLs can be opened.');
      window.open(u.toString(), '_blank', 'noopener,noreferrer');
    }
  };
}
`;

  const mountScript = `
const AST = ${jsValue(ast)};
const NET_PERMS = ${jsValue(networkPermissions || { allowedHosts: ['*'], timeoutMs: 10000 })};
const storeKey = 'spark.app:' + AST.name;
const storage = (() => { try { return JSON.parse(localStorage.getItem(storeKey) || '{}'); } catch { return {}; } })();
const toastEl = document.getElementById('toast');
let toastTimer;
function showToast(msg){ toastEl.textContent = msg; toastEl.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { toastEl.hidden = true; }, 2400); }
const rt = new SparkRuntime(AST, {
  storage,
  networkPermissions: NET_PERMS,
  capabilities: createBrowserCapabilityAdapter(AST.name),
  onConfirm: msg => window.confirm(msg),
  onAlert: ({ title, message }) => window.alert(title + '\\n\\n' + message)
});
const saveStore = () => { try { localStorage.setItem(storeKey, JSON.stringify(storage)); } catch {} };
const root = document.getElementById('app');
const tabsRoot = document.getElementById('tabs');
function applyTheme(){
  const t = AST.theme || {};
  const s = document.documentElement.style;
  if (t.background) s.setProperty('--bg', t.background);
  if (t.surface) s.setProperty('--surface', t.surface);
  if (t.accent) s.setProperty('--accent', t.accent);
  if (t.text) { s.setProperty('--text', t.text); s.setProperty('--muted', 'color-mix(in srgb,' + t.text + ' 65%,transparent)'); }
}
async function runAction(actions, locals){
  const prevToasts = rt.toasts.length;
  try {
    await rt.executeActionsAsync(actions, locals);
  } catch (err) {
    showToast(err.message);
  }
  saveStore();
  if (rt.toasts.length > prevToasts) showToast(rt.toasts.at(-1));
  render();
}
function renderNodes(nodes, parent, locals, depth = 0){
  if (depth > 20) return;
  for (const n of nodes || []) {
    if (n.type === 'if') { renderNodes(rt.eval(n.condition, locals) ? n.children : n.otherwise, parent, locals, depth); continue; }
    if (n.type === 'for') {
      const list = rt.eval(n.sourceExpr, locals);
      if (Array.isArray(list)) list.forEach((item, index) => renderNodes(n.children, parent, { ...locals, [n.variable]: item, index }, depth));
      continue;
    }
    if (n.type === 'use') {
      const expanded = rt.expandComponentScope(n, locals);
      if (expanded) renderNodes(expanded.def.children, parent, expanded.compLocals, depth + 1);
      continue;
    }
    if (n.type === 'sheet') {
      if (!rt.state[n.bind]) continue;
      const backdrop = document.createElement('div'); backdrop.className = 'sp-sheet-backdrop'; backdrop.setAttribute('role', 'dialog'); backdrop.setAttribute('aria-modal', 'true');
      const box = document.createElement('div'); box.className = 'sp-sheet';
      const head = document.createElement('div'); head.className = 'sp-sheet-head';
      const h = document.createElement('h2'); h.className = 'sp-subtitle'; h.textContent = rt.interpolate(rt.eval(n.titleExpr, locals), locals);
      const close = document.createElement('button'); close.className = 'sp-btn ghost'; close.textContent = 'Close'; close.onclick = () => { rt.setState(n.bind, false); saveStore(); render(); };
      head.append(h, close); box.append(head);
      renderNodes(n.children, box, locals, depth);
      backdrop.append(box); parent.append(backdrop); continue;
    }
    if (['card','stack','row','scroll','grid'].includes(n.type)) {
      const el = document.createElement('div');
      el.className = n.type === 'card' ? 'sp-card' : n.type === 'row' ? 'sp-row' : n.type === 'grid' ? 'sp-grid' : 'sp-stack';
      if (n.type === 'grid') el.style.gridTemplateColumns = 'repeat(' + n.columns + ', minmax(0, 1fr))';
      if (n.spacing) el.style.gap = n.spacing + 'px';
      renderNodes(n.children, el, locals, depth);
      parent.append(el); continue;
    }
    if (['title','subtitle','text','note','badge','icon'].includes(n.type)) {
      const el = document.createElement(n.type === 'title' ? 'h1' : n.type === 'subtitle' ? 'h2' : 'p');
      el.className = 'sp-' + (n.type === 'icon' ? 'title' : n.type);
      el.textContent = rt.interpolate(rt.eval(n.expr, locals), locals);
      parent.append(el); continue;
    }
    if (n.type === 'loading') {
      const el = document.createElement('div'); el.className = 'sp-loading'; el.setAttribute('role', 'status');
      const sp = document.createElement('span'); sp.className = 'sp-spinner';
      const lbl = document.createElement('span'); lbl.textContent = rt.interpolate(rt.eval(n.labelExpr, locals), locals);
      el.append(sp, lbl); parent.append(el); continue;
    }
    if (n.type === 'empty') {
      const el = document.createElement('div'); el.className = 'sp-empty';
      const h = document.createElement('p'); h.className = 'sp-subtitle'; h.textContent = rt.interpolate(rt.eval(n.titleExpr, locals), locals);
      const p = document.createElement('p'); p.className = 'sp-note'; p.textContent = rt.interpolate(rt.eval(n.subtitleExpr, locals), locals);
      el.append(h, p); parent.append(el); continue;
    }
    if (n.type === 'divider') { const hr = document.createElement('hr'); hr.className = 'sp-divider'; parent.append(hr); continue; }
    if (n.type === 'spacer') { const sp = document.createElement('div'); sp.style.height = '12px'; parent.append(sp); continue; }
    if (n.type === 'image') { const img = document.createElement('img'); img.className = 'sp-img'; img.alt = ''; img.src = rt.interpolate(rt.eval(n.expr, locals), locals); parent.append(img); continue; }
    if (n.type === 'progress') {
      const wrap = document.createElement('div'); wrap.className = 'sp-progress';
      const fill = document.createElement('div');
      const v = Number(rt.eval(n.valueExpr, locals)) || 0;
      const m = Math.max(1, Number(rt.eval(n.maxExpr, locals)) || 100);
      fill.style.width = Math.max(0, Math.min(100, (v / m) * 100)) + '%';
      wrap.append(fill); parent.append(wrap); continue;
    }
    if (n.type === 'button') {
      const btn = document.createElement('button');
      btn.className = 'sp-btn' + (n.variant === 'ghost' ? ' ghost' : '');
      const label = rt.interpolate(rt.eval(n.labelExpr, locals), locals);
      btn.textContent = label; btn.setAttribute('aria-label', label);
      btn.onclick = () => runAction(n.actions, locals);
      parent.append(btn); continue;
    }
    if (n.type === 'input' || n.type === 'notes' || n.type === 'search') {
      const el = document.createElement(n.type === 'notes' ? 'textarea' : 'input');
      if (n.type === 'search') el.type = 'search';
      el.className = n.type === 'notes' ? 'sp-textarea' : n.type === 'search' ? 'sp-search' : 'sp-input';
      const ph = rt.interpolate(rt.eval(n.placeholderExpr, locals), locals);
      el.placeholder = ph; el.setAttribute('aria-label', ph);
      if (n.required) el.required = true;
      el.value = String(rt.state[n.bind] ?? '');
      el.oninput = () => { rt.setState(n.bind, typeof rt.state[n.bind] === 'number' ? Number(el.value) || 0 : el.value); saveStore(); if (n.type === 'search') render(); };
      if (n.type === 'input' && n.onSubmit?.length) el.onkeydown = e => { if (e.key === 'Enter') runAction(n.onSubmit, locals); };
      parent.append(el); continue;
    }
    if (n.type === 'toggle') {
      const label = document.createElement('label'); label.className = 'sp-toggle';
      const span = document.createElement('span'); span.textContent = rt.interpolate(rt.eval(n.labelExpr, locals), locals);
      const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = Boolean(rt.state[n.bind]);
      cb.onchange = () => { rt.setState(n.bind, cb.checked); saveStore(); render(); };
      label.append(span, cb); parent.append(label); continue;
    }
    if (n.type === 'slider') {
      const inp = document.createElement('input'); inp.type = 'range'; inp.min = n.min; inp.max = n.max; inp.step = n.step; inp.value = rt.state[n.bind];
      inp.oninput = () => { rt.setState(n.bind, Number(inp.value)); saveStore(); render(); };
      parent.append(inp); continue;
    }
    if (n.type === 'picker') {
      const sel = document.createElement('select'); sel.className = 'sp-select';
      const opts = rt.eval(n.optionsExpr, locals) || [];
      for (const opt of opts) { const o = document.createElement('option'); o.value = String(opt); o.textContent = String(opt); if (String(rt.state[n.bind]) === String(opt)) o.selected = true; sel.append(o); }
      sel.onchange = () => { rt.setState(n.bind, sel.value); saveStore(); render(); };
      parent.append(sel); continue;
    }
  }
}
function renderTabs(){
  tabsRoot.replaceChildren();
  if (!AST.tabs || !AST.tabs.length) { tabsRoot.hidden = true; return; }
  tabsRoot.hidden = false;
  for (const t of AST.tabs) {
    const b = document.createElement('button');
    b.className = 'sp-tab' + (rt.route === t.screen ? ' active' : '');
    b.innerHTML = '<span class="sp-tab-icon">' + t.icon + '</span><span>' + t.label + '</span>';
    b.onclick = async () => { await rt.goAsync(t.screen); render(); };
    tabsRoot.append(b);
  }
}
function render(){
  root.replaceChildren();
  const screen = rt.getScreen(rt.route);
  const stack = document.createElement('div'); stack.className = 'sp-stack';
  renderNodes(screen?.children || [], stack, {});
  root.append(stack);
  renderTabs();
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') rt.foreground().then(render).catch(() => {});
  else rt.background().catch(() => {});
});
window.addEventListener('hashchange', () => {
  rt.handleDeepLink(location.href).then(() => { saveStore(); render(); }).catch(() => {});
});
applyTheme();
render();
rt.launch().then(() => { saveStore(); render(); }).catch(e => showToast(e.message));
${liveReloadVersion !== null ? `let lv=${Number(liveReloadVersion)};setInterval(async()=>{try{const r=await fetch('/__spark_version',{cache:'no-store'});if(!r.ok)return;const d=await r.json();if(d.version&&d.version!==lv)location.reload();}catch{}},1000);` : ''}
`;

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-status-bar-style" content="black-translucent"><meta name="theme-color" content="${htmlEscape(ast.theme.background)}"><title>${htmlEscape(ast.name)}</title><link rel="manifest" href="./manifest.webmanifest"><style>${SPARK_CSS}</style></head><body><main id="app"></main><nav id="tabs" class="sp-tabs" hidden></nav><div id="toast" class="sp-toast" role="status" hidden></div><script type="module">\n${capabilitiesCode}\n${networkCode}\n${stdlibCode}\n${runtimeCode}\n${browserAdapterCode}\n${mountScript}\n</script></body></html>`;

  const manifest = JSON.stringify({
    name: ast.name,
    short_name: ast.name.slice(0, 20),
    start_url: './',
    display: 'standalone',
    background_color: ast.theme.background,
    theme_color: ast.theme.background
  }, null, 2);

  return {
    ast,
    files: {
      'index.html': html,
      'manifest.webmanifest': manifest,
      'main.spark': source || ''
    }
  };
}
