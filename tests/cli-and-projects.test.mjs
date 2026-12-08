import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const sparkBin = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../bin/spark.mjs');

const runCli = (args, cwd) => execFileAsync(process.execPath, [sparkBin, ...args], { cwd });

test('Spark CLI supports --version, --help, new, check, format, test, and build (web + ios)', async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'spark-cli-'));
  try {
    const ver = await runCli(['--version'], tmp);
    assert.match(ver.stdout.trim(), /^spark \d+\.\d+\.\d+(-[a-z0-9.]+)?$/);

    const help = await runCli(['--help'], tmp);
    assert.ok(help.stdout.includes('spark build --target ios'));

    // spark new MyApp
    const projectDir = path.join(tmp, 'MyApp');
    const created = await runCli(['new', 'MyApp'], tmp);
    assert.ok(created.stdout.includes('Created Spark project'));
    const manifest = JSON.parse(await readFile(path.join(projectDir, 'spark.json'), 'utf8'));
    assert.equal(manifest.manifestVersion, 1);
    assert.equal(manifest.entry, 'src/main.spark');

    // spark check
    const checked = await runCli(['check'], projectDir);
    assert.ok(checked.stdout.includes('OK: "MyApp"'));

    // spark format --check
    const formatted = await runCli(['format', '--check'], projectDir);
    assert.ok(formatted.stdout.includes('Formatted cleanly'));

    // spark test
    const tested = await runCli(['test'], projectDir);
    assert.ok(tested.stdout.includes('2 passed, 0 failed'));

    // spark build --target web
    const webOut = await runCli(['build', '--target', 'web'], projectDir);
    assert.ok(webOut.stdout.includes('Built web target'));
    const html = await readFile(path.join(projectDir, 'build', 'web', 'index.html'), 'utf8');
    assert.ok(html.includes('SparkRuntime'));

    // spark build --target ios
    const iosOut = await runCli(['build', '--target', 'ios'], projectDir);
    assert.ok(iosOut.stdout.includes('Built iOS SwiftUI project'));
    const swift = await readFile(path.join(projectDir, 'build', 'ios', 'Sources', 'ContentView.swift'), 'utf8');
    assert.ok(swift.includes('struct ContentView: View'));
    const yml = await readFile(path.join(projectDir, 'build', 'ios', 'project.yml'), 'utf8');
    assert.ok(yml.includes('com.spark.myapp'));
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test('spark run serves live preview HTTP server independently of MobileForge', async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'spark-run-'));
  let proc;
  try {
    await runCli(['new', 'LiveApp'], tmp);
    const projectDir = path.join(tmp, 'LiveApp');
    proc = spawn(process.execPath, [sparkBin, 'run', '--port', '0'], { cwd: projectDir, stdio: ['ignore', 'pipe', 'pipe'] });
    const url = await new Promise((resolve, reject) => {
      let buf = '';
      const timer = setTimeout(() => reject(new Error('Timed out waiting for spark run')), 8000);
      proc.stdout.on('data', chunk => {
        buf += chunk.toString('utf8');
        const m = buf.match(/http:\/\/localhost:(\d+)\//);
        if (m) { clearTimeout(timer); resolve(m[0]); }
      });
      proc.once('exit', code => { clearTimeout(timer); reject(new Error(`spark run exited (${code})`)); });
    });
    const res = await fetch(url);
    assert.equal(res.status, 200);
    const body = await res.text();
    assert.ok(body.includes('LiveApp'));
    assert.ok(body.includes('/__spark_version'));
  } finally {
    if (proc && proc.exitCode === null) {
      const exited = new Promise(r => proc.once('exit', r));
      proc.kill();
      await exited;
    }
    await rm(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});
