#!/usr/bin/env node
// Standalone Spark v0.3.0 CLI — zero external dependencies, works independently of MobileForge.
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { SPARK_VERSION, SparkDiagnosticError, assertValidSpark, formatSpark, SparkRuntime } from '../src/index.js';
import { resolveSparkModules } from '../src/modules.js';
import { loadSparkProject, scaffoldSparkProject } from '../src/manifest.js';
import { exportSparkWeb } from '../src/exporters/web.js';
import { exportSparkIos } from '../src/exporters/ios.js';

const execFileAsync = promisify(execFile);

const HELP = `Spark v${SPARK_VERSION} — Mobile-first programming language

Usage:
  spark --version                   Print the Spark version
  spark --help                      Show this help message
  spark new <AppName>               Create a new Spark project
  spark check [path]                Validate syntax, imports, types, and screens
  spark run [path] [--port 4190]    Run a live local preview server
  spark build [path]                Build for web (default)
  spark build --target web          Build standalone HTML + PWA bundle
  spark build --target ios          Export native SwiftUI + XcodeGen iOS project
  spark format [path] [--check]     Format .spark source files consistently
  spark test [path]                 Run Spark project tests headlessly
  spark doctor [path]               Check environment, project config, and targets

Note: Native iOS .ipa compilation requires macOS Xcode (or cloud macOS CI).
      \`spark build --target ios\` generates the SwiftUI sources and XcodeGen project.
`;

function getOption(args, flag, fallback = null) {
  const idx = args.indexOf(flag);
  if (idx < 0) return fallback;
  if (!args[idx + 1] || args[idx + 1].startsWith('--')) throw new Error(`Option ${flag} requires a value.`);
  return args[idx + 1];
}

function getPositional(args) {
  const out = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--')) {
      if (['--target', '--out', '--port'].includes(args[i])) i++;
      continue;
    }
    out.push(args[i]);
  }
  return out;
}

function getWifiIp() {
  for (const [name, entries] of Object.entries(os.networkInterfaces())) {
    if (!entries || /virtual|vmware|vbox|wsl|docker|vethernet/i.test(name)) continue;
    for (const e of entries) {
      if (e.family === 'IPv4' && !e.internal && !e.address.startsWith('169.254.') && !e.address.startsWith('192.168.56.')) {
        return e.address;
      }
    }
  }
  return null;
}

async function resolveProject(targetPath) {
  const project = await loadSparkProject(targetPath || process.cwd());
  const { ast, files } = await resolveSparkModules(project.source, {
    entryPath: project.entryPath,
    rootDir: project.rootDir
  });
  const analysis = assertValidSpark(ast, project.source);
  return { project, ast, files, analysis };
}

async function cmdNew(args) {
  const pos = getPositional(args);
  const name = pos[0];
  if (!name) throw new Error('Usage: spark new <AppName>');
  const result = await scaffoldSparkProject(name);
  console.log(`Created Spark project at ${result.rootDir}`);
  console.log('  spark.json\n  src/main.spark\n  tests/main.test.json');
  console.log(`\nNext steps:\n  cd ${name}\n  spark check\n  spark run`);
}

async function cmdCheck(args) {
  const pos = getPositional(args);
  const { analysis, files } = await resolveProject(pos[0]);
  for (const w of analysis.warnings) {
    console.warn(`Warning [${w.code}] ${w.filename}:${w.line}: ${w.message}`);
  }
  console.log(`OK: "${analysis.summary.name}" (${files.length} file(s), ${analysis.summary.screens.length} screen(s), ${analysis.summary.components.length} component(s), ${analysis.summary.functions.length} function(s))`);
}

async function cmdFormat(args) {
  const pos = getPositional(args);
  const checkOnly = args.includes('--check');
  const project = await loadSparkProject(pos[0] || process.cwd());
  const formatted = formatSpark(project.source, project.entryPath);
  if (checkOnly) {
    if (formatted !== project.source) {
      console.error(`Formatting needed: ${project.entryPath}`);
      process.exitCode = 1;
    } else {
      console.log(`Formatted cleanly: ${project.entryPath}`);
    }
    return;
  }
  await writeFile(project.entryPath, formatted, 'utf8');
  console.log(`Formatted ${project.entryPath}`);
}

async function cmdBuild(args) {
  const pos = getPositional(args);
  const target = getOption(args, '--target', 'web');
  if (!['web', 'ios'].includes(target)) {
    throw new Error(`Unsupported build target "${target}". Supported targets: web, ios.`);
  }
  const { project, ast } = await resolveProject(pos[0]);
  const defaultOut = path.join(project.rootDir, project.manifest.build?.outDir || 'build', target);
  const outDir = path.resolve(getOption(args, '--out', defaultOut));
  await mkdir(outDir, { recursive: true });

  if (target === 'web') {
    const { files } = await exportSparkWeb(project.source, {
      ast,
      filename: project.entryPath,
      networkPermissions: project.manifest.permissions?.network
    });
    for (const [rel, content] of Object.entries(files)) {
      const dest = path.join(outDir, rel);
      await mkdir(path.dirname(dest), { recursive: true });
      await writeFile(dest, content);
    }
    console.log(`Built web target at ${outDir}`);
    return;
  }

  const { files, diagnostics } = exportSparkIos(project.source, {
    ast,
    filename: project.entryPath,
    bundleId: project.manifest.build?.ios?.bundleId || '',
    deploymentTarget: project.manifest.build?.ios?.deploymentTarget || '16.0'
  });
  for (const d of diagnostics) {
    console.warn(`Note [${d.code}] ${d.filename}:${d.line}: ${d.message}`);
  }
  for (const [rel, content] of Object.entries(files)) {
    const dest = path.join(outDir, rel);
    await mkdir(path.dirname(dest), { recursive: true });
    await writeFile(dest, content);
  }
  console.log(`Built iOS SwiftUI project at ${outDir}`);
  console.log('Note: Compile into an .ipa on macOS with XcodeGen + Xcode, or via cloud macOS CI.');
}

async function cmdTest(args) {
  const pos = getPositional(args);
  const { project, ast } = await resolveProject(pos[0]);
  const testsDir = path.join(project.rootDir, 'tests');
  let files = [];
  try {
    files = (await readdir(testsDir)).filter(f => f.endsWith('.test.json'));
  } catch {}

  let passed = 0;
  let failed = 0;

  const bootRt = new SparkRuntime(ast);
  bootRt.getVisibleText();
  passed++;
  console.log(`  PASS  app compiles and boots on "${bootRt.route}"`);

  for (const file of files) {
    const spec = JSON.parse(await readFile(path.join(testsDir, file), 'utf8'));
    for (const tc of spec.cases || []) {
      try {
        const rt = new SparkRuntime(ast);
        for (const step of tc.steps || []) {
          if (step.setState) rt.setState(step.setState.key, step.setState.value);
          else if (step.clickButton) await rt.clickButtonAsync(step.clickButton);
          else if (step.submitInput) rt.submitInput(step.submitInput);
          else if (step.go) await rt.goAsync(step.go);
          else if (step.back) rt.back();
        }
        if (tc.expect?.route && rt.route !== tc.expect.route) {
          throw new Error(`Expected screen "${tc.expect.route}", got "${rt.route}"`);
        }
        if (tc.expect?.state) {
          for (const [k, expected] of Object.entries(tc.expect.state)) {
            if (JSON.stringify(rt.state[k]) !== JSON.stringify(expected)) {
              throw new Error(`Expected state.${k} = ${JSON.stringify(expected)}, got ${JSON.stringify(rt.state[k])}`);
            }
          }
        }
        passed++;
        console.log(`  PASS  ${tc.name}`);
      } catch (err) {
        failed++;
        console.error(`  FAIL  ${tc.name}: ${err.message}`);
      }
    }
  }
  console.log(`\nTests: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
}

async function cmdDoctor(args) {
  const pos = getPositional(args);
  const target = pos[0] || process.cwd();
  const nodeMajor = Number(process.versions.node.split('.')[0]);
  console.log(`Spark Doctor (v${SPARK_VERSION})\n`);
  console.log(`  [${nodeMajor >= 20 ? 'OK' : 'FAIL'}] Node.js ${process.version} (requires >=20.0.0)`);
  console.log(`  [OK] Platform: ${process.platform} (${process.arch})`);
  console.log('  [OK] Target "web": Ready (standalone HTML + PWA)');
  console.log(`  [${process.platform === 'darwin' ? 'OK' : 'INFO'}] Target "ios": SwiftUI + XcodeGen export ready${process.platform === 'darwin' ? '' : ' (compiling .ipa requires macOS Xcode or cloud macOS CI)'}`);

  const checkTool = async (name, flag = '--version') => {
    try { await execFileAsync(name, [flag]); return true; } catch { return false; }
  };
  const hasGit = await checkTool('git');
  const hasGh = await checkTool('gh');
  console.log(`  [${hasGit ? 'OK' : 'WARN'}] git CLI: ${hasGit ? 'installed' : 'not found'}`);
  console.log(`  [${hasGh ? 'OK' : 'INFO'}] GitHub CLI (gh): ${hasGh ? 'installed (cloud macOS iOS builds supported)' : 'not found (optional)'}`);

  try {
    const { project, files, analysis } = await resolveProject(target);
    console.log(`  [OK] Project: "${project.manifest.name}" (${files.length} .spark file(s), ${analysis.summary.screens.length} screen(s))`);
  } catch (err) {
    console.log(`  [INFO] No valid Spark project in ${path.resolve(target)} (${err.message})`);
  }
}

async function cmdRun(args) {
  const pos = getPositional(args);
  const port = Number(getOption(args, '--port', '4190'));
  const target = pos[0] || process.cwd();
  let version = 1;
  let lastStamp = '';
  let cached = null;

  async function refresh() {
    const { project, ast, files } = await resolveProject(target);
    const stamps = await Promise.all(files.map(async f => `${f}:${(await stat(f)).mtimeMs}`));
    const stamp = stamps.join('|');
    if (!cached || stamp !== lastStamp) {
      lastStamp = stamp;
      version++;
      cached = await exportSparkWeb(project.source, {
        ast,
        filename: project.entryPath,
        networkPermissions: project.manifest.permissions?.network,
        liveReloadVersion: version
      });
    }
    return cached;
  }

  await refresh();
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      const data = await refresh();
      if (url.pathname === '/__spark_version') {
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        return res.end(JSON.stringify({ version }));
      }
      if (url.pathname === '/manifest.webmanifest') {
        res.writeHead(200, { 'Content-Type': 'application/manifest+json' });
        return res.end(data.files['manifest.webmanifest']);
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(data.files['index.html']);
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(err instanceof SparkDiagnosticError ? err.format() : err.message);
    }
  });

  await new Promise(resolve => server.listen(port, '0.0.0.0', resolve));
  const actualPort = server.address().port;
  const wifi = getWifiIp();
  console.log(`Spark dev server running for "${cached.ast.name}"`);
  console.log(`  Local:   http://localhost:${actualPort}/`);
  if (wifi) console.log(`  Network: http://${wifi}:${actualPort}/`);
  console.log('Press Ctrl+C to stop.');
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  if (!cmd || cmd === '--help' || cmd === '-h' || cmd === 'help') { console.log(HELP); return; }
  if (cmd === '--version' || cmd === '-v') { console.log(`spark ${SPARK_VERSION}`); return; }
  switch (cmd) {
    case 'new': return await cmdNew(rest);
    case 'check': return await cmdCheck(rest);
    case 'format': return await cmdFormat(rest);
    case 'build': return await cmdBuild(rest);
    case 'test': return await cmdTest(rest);
    case 'run': return await cmdRun(rest);
    case 'doctor': return await cmdDoctor(rest);
    default:
      throw new Error(`Unknown command "${cmd}". Run \`spark --help\` to see available commands.`);
  }
}

main().catch(err => {
  console.error(err instanceof SparkDiagnosticError ? err.format() : `Error: ${err.message}`);
  process.exitCode = 1;
});
