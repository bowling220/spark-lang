import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSparkProject } from '../src/manifest.js';
import { resolveSparkModules } from '../src/modules.js';
import { assertValidSpark, SparkRuntime } from '../src/index.js';
import { exportSparkWeb } from '../src/exporters/web.js';
import { exportSparkIos } from '../src/exporters/ios.js';

const examplesDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../examples');
const ALL_EXAMPLES = [
  'counter', 'calculator', 'todo-list', 'expense-tracker', 'habit-tracker', 'multi-screen',
  'weather-app', 'shopping-list', 'personal-budget', 'product-catalog', 'notes-app', 'dashboard',
  'photo-journal', 'gps-tracker', 'reminder-manager', 'secure-notes', 'voice-recorder',
  'device-diagnostics', 'motion-game', 'document-manager', 'native-showcase'
];

test('all 21 standalone Spark examples (v0.2 + v0.3 + v0.4 native) resolve, validate, boot, and export to Web & iOS', async () => {
  for (const name of ALL_EXAMPLES) {
    const project = await loadSparkProject(path.join(examplesDir, name));
    const { ast } = await resolveSparkModules(project.source, {
      entryPath: project.entryPath,
      rootDir: project.rootDir
    });
    const analysis = assertValidSpark(ast, project.source);
    assert.equal(analysis.ok, true, `${name} should pass semantic analysis`);

    const rt = new SparkRuntime(ast);
    assert.ok(rt.getVisibleText().length > 0, `${name} should render visible text`);

    const web = await exportSparkWeb(project.source, { ast, filename: project.entryPath });
    assert.ok(web.files['index.html'].includes('<!doctype html>'), `${name} web HTML`);

    const ios = exportSparkIos(project.source, { ast, filename: project.entryPath, bundleId: project.manifest.build.ios.bundleId });
    assert.ok(ios.files['Sources/ContentView.swift'].includes('struct ContentView: View'), `${name} SwiftUI`);
    assert.ok(ios.files['project.yml'].includes('iOS: "16.0"'), `${name} XcodeGen`);
  }
});
