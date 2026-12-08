// Standardized Spark v0.4.0 Platform Capability Interface.
// Completely separated from the parser. Never simulates successful hardware access on unsupported platforms.

export const CAPABILITIES = [
  'camera', 'photoLibrary', 'location', 'notifications', 'haptics',
  'biometrics', 'secureStorage', 'audio', 'files', 'deviceInfo',
  'sensors', 'share', 'clipboard', 'openUrl', 'deepLinks'
];

export const PERMISSION_TYPES = new Set([
  'camera', 'location', 'microphone', 'photos', 'notifications', 'biometrics', 'motion'
]);

export const PERMISSION_STATUSES = new Set([
  'not_determined', 'granted', 'denied', 'restricted', 'unsupported'
]);

export const IOS_PERMISSION_PLIST_KEYS = {
  camera: 'NSCameraUsageDescription',
  location: 'NSLocationWhenInUseUsageDescription',
  microphone: 'NSMicrophoneUsageDescription',
  photos: 'NSPhotoLibraryUsageDescription',
  biometrics: 'NSFaceIDUsageDescription',
  motion: 'NSMotionUsageDescription'
};

export function capabilityError(capability, code, message) {
  const err = new Error(message);
  err.name = 'SparkCapabilityError';
  err.capability = capability;
  err.code = code;
  err.status = 0;
  return err;
}

export function validateSandboxPath(relPath) {
  const clean = String(relPath ?? '').trim();
  if (!clean || clean.includes('\0') || /^[/\\]|^[A-Za-z]:|(^|[/\\])\.\.([/\\]|$)/.test(clean)) {
    throw capabilityError('files', 'INVALID_PATH', `File path "${clean}" is outside the app sandbox.`);
  }
  return clean.replace(/\\/g, '/');
}

// Default headless / Node adapter: honestly reports unsupported for device hardware,
// supports sandboxed in-memory/map files and real OS deviceInfo metadata.
export function createDefaultCapabilityAdapter({ fileStore = null, platform = null } = {}) {
  const files = fileStore || Object.create(null);
  const unsupported = (cap, label) => () => {
    throw capabilityError(cap, 'UNSUPPORTED', `${label} is not supported on this platform.`);
  };

  return {
    name: 'headless',
    supported: new Set(['files', 'deviceInfo']),
    hasCapability(cap) { return this.supported.has(cap); },
    async permissionStatus(perm) {
      return perm === 'files' ? 'granted' : 'unsupported';
    },
    async requestPermission(perm) {
      return 'unsupported';
    },
    capturePhoto: unsupported('camera', 'Camera capture'),
    pickPhoto: unsupported('photoLibrary', 'Photo library picker'),
    captureVideo: unsupported('camera', 'Video capture'),
    getLocation: unsupported('location', 'GPS location'),
    watchLocation: unsupported('location', 'Location updates'),
    notify: unsupported('notifications', 'Local notifications'),
    scheduleNotification: unsupported('notifications', 'Scheduled notifications'),
    cancelNotifications: unsupported('notifications', 'Cancel notifications'),
    vibrate: unsupported('haptics', 'Haptic feedback'),
    authenticate: unsupported('biometrics', 'Biometric authentication (Face ID / Touch ID)'),
    secureSave: unsupported('secureStorage', 'Hardware-backed secure storage (Keychain)'),
    secureRead: unsupported('secureStorage', 'Hardware-backed secure storage (Keychain)'),
    secureDelete: unsupported('secureStorage', 'Hardware-backed secure storage (Keychain)'),
    recordAudio: unsupported('audio', 'Audio recording'),
    stopRecording: unsupported('audio', 'Stop recording'),
    playAudio: unsupported('audio', 'Audio playback'),
    pauseAudio: unsupported('audio', 'Pause audio'),
    resumeAudio: unsupported('audio', 'Resume audio'),
    stopAudio: unsupported('audio', 'Stop audio'),
    watchMotion: unsupported('sensors', 'Motion sensors'),
    share: unsupported('share', 'Native share sheet'),
    copyClipboard: unsupported('clipboard', 'Clipboard copy'),
    readClipboard: unsupported('clipboard', 'Clipboard read'),
    openUrl: unsupported('openUrl', 'Open external URL'),

    async readFile(relPath) {
      const safe = validateSandboxPath(relPath);
      if (!Object.hasOwn(files, safe)) throw capabilityError('files', 'NOT_FOUND', `File "${safe}" was not found.`);
      return files[safe];
    },
    async writeFile(relPath, content) {
      const safe = validateSandboxPath(relPath);
      const text = typeof content === 'string' ? content : JSON.stringify(content);
      if (text.length > 5 * 1024 * 1024) throw capabilityError('files', 'FILE_TOO_LARGE', 'Files are limited to 5 MB.');
      files[safe] = text;
      return { path: safe, bytes: text.length };
    },
    async deleteFile(relPath) {
      const safe = validateSandboxPath(relPath);
      delete files[safe];
      return { deleted: true, path: safe };
    },
    async listFiles() {
      return Object.keys(files).sort();
    },
    async getDeviceInfo() {
      const isNode = typeof process !== 'undefined' && process.versions?.node;
      return {
        platform: platform || (isNode ? process.platform : 'unknown'),
        osVersion: isNode ? process.version : 'unknown',
        screenWidth: 0,
        screenHeight: 0,
        batteryLevel: -1,
        charging: false,
        online: true,
        orientation: 'portrait'
      };
    }
  };
}
