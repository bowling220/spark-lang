import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseSpark, analyzeSpark, assertValidSpark, SparkRuntime,
  compileSpark, createDefaultCapabilityAdapter, evalSparkExpr,
  CAPABILITIES, PERMISSION_TYPES, IOS_PERMISSION_PLIST_KEYS
} from '../src/index.js';
import { exportSparkWeb } from '../src/exporters/web.js';
import { exportSparkIos } from '../src/exporters/ios.js';

test('v0.4.0 native API parser and analyzer validate permissions, lifecycle hooks, and warnings', () => {
  const src = `
app "Native Check"
permission camera "Take photos."
permission location "Get GPS."

var pic = null
var pos = null
var lastLink = ""
var lastNote = ""

on deeplink(link):
  set lastLink to link

on notification(note):
  set lastNote to note.title

screen Home:
  button "Go":
    capture photo rear -> pic
    get location -> pos
    authenticate "Unlock" -> pic
`;
  const ast = parseSpark(src, 'native.spark');
  assert.equal(ast.permissions.length, 2);
  assert.equal(ast.lifecycle.deeplink.param, 'link');
  assert.equal(ast.lifecycle.notification.param, 'note');
  const analysis = analyzeSpark(ast, src);
  assert.equal(analysis.errors.length, 0);
  // Missing `permission biometrics` triggers warning
  assert.ok(analysis.warnings.some(w => w.code === 'SPARK_WARN_MISSING_PERMISSION' && w.message.includes('biometrics')));
});

test('v0.4.0 default headless adapter never fakes hardware access and enforces sandboxed file security', async () => {
  const adapter = createDefaultCapabilityAdapter();
  assert.equal(adapter.hasCapability('files'), true);
  assert.equal(adapter.hasCapability('deviceInfo'), true);
  assert.equal(adapter.hasCapability('biometrics'), false);
  assert.equal(adapter.hasCapability('secureStorage'), false);
  assert.equal(adapter.hasCapability('camera'), false);

  await assert.rejects(async () => adapter.authenticate({ reason: 'test' }), err => err.code === 'UNSUPPORTED' && err.capability === 'biometrics');
  await assert.rejects(async () => adapter.secureSave('k', 'v'), err => err.code === 'UNSUPPORTED' && err.capability === 'secureStorage');
  await assert.rejects(async () => adapter.capturePhoto(), err => err.code === 'UNSUPPORTED' && err.capability === 'camera');
  await assert.rejects(async () => adapter.getLocation(), err => err.code === 'UNSUPPORTED' && err.capability === 'location');

  // Sandboxed files work and block traversal
  await adapter.writeFile('notes/hello.txt', 'Spark v0.4');
  assert.equal(await adapter.readFile('notes/hello.txt'), 'Spark v0.4');
  assert.deepEqual(await adapter.listFiles(), ['notes/hello.txt']);
  await assert.rejects(async () => adapter.readFile('../escape.txt'), err => err.code === 'INVALID_PATH');
  await assert.rejects(async () => adapter.writeFile('/etc/passwd', 'nope'), err => err.code === 'INVALID_PATH');
  await assert.rejects(async () => adapter.writeFile('big.txt', 'a'.repeat(5 * 1024 * 1024 + 1)), err => err.code === 'FILE_TOO_LARGE');
  await adapter.deleteFile('notes/hello.txt');
  assert.deepEqual(await adapter.listFiles(), []);

  // Haversine distanceKm builtin
  const dist = evalSparkExpr('distanceKm(37.7749, -122.4194, 34.0522, -118.2437)', {});
  assert.ok(dist > 550 && dist < 570, `Expected SF->LA ~559 km, got ${dist}`);
});

test('v0.4.0 SparkRuntime executes native actions via capability adapter and cleans up subscriptions', async () => {
  let locStopped = false;
  let motionStopped = false;
  let locCallback = null;
  let motionCallback = null;
  const secureMap = new Map();
  const haptics = [];

  const mockAdapter = {
    ...createDefaultCapabilityAdapter(),
    supported: new Set(CAPABILITIES),
    hasCapability(c) { return this.supported.has(c); },
    async requestPermission(p) { return p === 'camera' ? 'granted' : 'denied'; },
    async capturePhoto({ camera }) { return { uri: `file://photo-${camera}.jpg`, width: 1080, height: 1920 }; },
    async getLocation() { return { latitude: 37.7749, longitude: -122.4194, accuracy: 5 }; },
    async watchLocation(cb) { locCallback = cb; return () => { locStopped = true; }; },
    async watchMotion(cb) { motionCallback = cb; return () => { motionStopped = true; }; },
    async vibrate(style) { haptics.push(style); },
    async authenticate() { return true; },
    async secureSave(k, v) { secureMap.set(k, v); },
    async secureRead(k) { return secureMap.get(k) || ''; },
    async secureDelete(k) { secureMap.delete(k); },
    async copyClipboard(t) { secureMap.set('__clip', t); },
    async readClipboard() { return secureMap.get('__clip') || ''; }
  };

  const src = `
app "Runtime Native Test"
permission camera "Take photos."
permission location "Track GPS."
permission biometrics "Unlock."
permission motion "Tilt."

var photo = null
var pos = null
var accel = null
var unlocked = false
var secret = ""
var clip = ""
var camPerm = ""
var hasBio = false
var lastLink = ""
var lastNote = ""

on deeplink(link):
  set lastLink to link

on notification(note):
  set lastNote to note.title

screen Home:
  button "Run All":
    check capability biometrics -> hasBio
    request permission camera -> camPerm
    capture photo front -> photo
    get location -> pos
    watch location -> pos
    watch motion rate 50 -> accel
    vibrate success
    authenticate "Unlock" -> unlocked
    secure save "token" = "abc-123"
    secure read "token" -> secret
    copy "hello-clip"
    read clipboard -> clip
`;
  const ast = parseSpark(src, 'rt.spark');
  assertValidSpark(ast, src);
  const rt = new SparkRuntime(ast, { capabilities: mockAdapter });

  await rt.clickButtonAsync('Run All');
  assert.equal(rt.state.hasBio, true);
  assert.equal(rt.state.camPerm, 'granted');
  assert.equal(rt.state.photo.uri, 'file://photo-front.jpg');
  assert.equal(rt.state.pos.latitude, 37.7749);
  assert.equal(rt.state.unlocked, true);
  assert.equal(rt.state.secret, 'abc-123');
  assert.equal(rt.state.clip, 'hello-clip');
  assert.deepEqual(haptics, ['success']);

  // Live subscription updates state
  locCallback({ latitude: 40.7128, longitude: -74.006, accuracy: 8 });
  motionCallback({ x: 0.25, y: -0.5, z: 0.9 });
  assert.equal(rt.state.pos.latitude, 40.7128);
  assert.equal(rt.state.accel.x, 0.25);

  // Deep link and notification tap handlers
  await rt.handleDeepLink('spark://open/item/42');
  await rt.handleNotificationTap({ title: 'Stand up!' });
  assert.equal(rt.state.lastLink, 'spark://open/item/42');
  assert.equal(rt.state.lastNote, 'Stand up!');

  // Background automatically cancels active location & motion subscriptions
  await rt.background();
  assert.equal(locStopped, true);
  assert.equal(motionStopped, true);
});

test('v0.4.0 Web and SwiftUI exporters generate real native bridges and Info.plist keys', async () => {
  const src = `
app "Bridge Check"
permission camera "Scan documents."
permission biometrics "Unlock vault."

var unlocked = false
var linkUrl = ""

on deeplink(link):
  set linkUrl to link

screen Home:
  button "Unlock":
    try:
      authenticate "Unlock" -> unlocked
    catch error:
      toast error.message
`;
  const web = await exportSparkWeb(src, { filename: 'bridge.spark' });
  assert.ok(web.files['index.html'].includes('createBrowserCapabilityAdapter'));
  assert.ok(web.files['index.html'].includes("capabilityError('biometrics', 'UNSUPPORTED'"));
  assert.ok(web.files['index.html'].includes("capabilityError('secureStorage', 'UNSUPPORTED'"));

  const ios = exportSparkIos(src, { filename: 'bridge.spark' });
  assert.ok(ios.files['Sources/SparkNativeBridge.swift'].includes('import LocalAuthentication'));
  assert.ok(ios.files['Sources/SparkNativeBridge.swift'].includes('import Security'));
  assert.ok(ios.files['Sources/SparkNativeBridge.swift'].includes('import CoreLocation'));
  assert.ok(ios.files['Sources/ContentView.swift'].includes('.onOpenURL'));
  assert.ok(ios.files['project.yml'].includes(`INFOPLIST_KEY_${IOS_PERMISSION_PLIST_KEYS.camera}`));
  assert.ok(ios.files['project.yml'].includes(`INFOPLIST_KEY_${IOS_PERMISSION_PLIST_KEYS.biometrics}`));

  // Legacy Forge IR compiler rejects hardware-only actions clearly
  assert.throws(() => compileSpark(src, 'bridge.spark'), err => err.code === 'SPARK_FORGE_NATIVE_ONLY');
});
