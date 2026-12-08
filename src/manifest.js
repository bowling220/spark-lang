// Spark project manifest (spark.json) loader, validator, and project scaffolder.
import { access, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const MANIFEST_VERSION = 1;

export function defaultManifest(name) {
  const slug = String(name).toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 32) || 'sparkapp';
  return {
    manifestVersion: MANIFEST_VERSION,
    name,
    version: '0.1.0',
    entry: 'src/main.spark',
    dependencies: {},
    permissions: {
      network: {
        allowedHosts: ['*'],
        timeoutMs: 10000
      }
    },
    build: {
      outDir: 'build',
      web: { pwa: true },
      ios: {
        bundleId: `com.spark.${slug}`,
        deploymentTarget: '16.0'
      }
    }
  };
}

export function validateManifest(data, manifestPath = 'spark.json') {
  if (!data || typeof data !== 'object') throw new Error(`${manifestPath}: manifest must be a JSON object.`);
  if (data.manifestVersion !== MANIFEST_VERSION) {
    throw new Error(`${manifestPath}: unsupported manifestVersion "${data.manifestVersion}" (expected ${MANIFEST_VERSION}).`);
  }
  if (typeof data.name !== 'string' || !data.name.trim()) {
    throw new Error(`${manifestPath}: "name" must be a non-empty string.`);
  }
  if (typeof data.entry !== 'string' || !data.entry.endsWith('.spark')) {
    throw new Error(`${manifestPath}: "entry" must point to a .spark file (e.g. "src/main.spark").`);
  }
  return data;
}

export async function loadSparkProject(targetPath = process.cwd()) {
  const resolved = path.resolve(targetPath);
  const info = await stat(resolved);
  if (info.isFile()) {
    const source = await readFile(resolved, 'utf8');
    const name = path.basename(resolved, path.extname(resolved));
    return {
      rootDir: path.dirname(resolved),
      entryPath: resolved,
      manifestPath: null,
      manifest: defaultManifest(name),
      source
    };
  }
  const manifestPath = path.join(resolved, 'spark.json');
  const raw = await readFile(manifestPath, 'utf8');
  const manifest = validateManifest(JSON.parse(raw), manifestPath);
  const entryPath = path.resolve(resolved, manifest.entry);
  const source = await readFile(entryPath, 'utf8');
  return { rootDir: resolved, entryPath, manifestPath, manifest, source };
}

export async function scaffoldSparkProject(targetDir, displayName = null) {
  const rootDir = path.resolve(targetDir);
  const name = displayName || path.basename(rootDir);
  const manifestPath = path.join(rootDir, 'spark.json');
  try {
    await access(manifestPath);
    throw new Error(`Refusing to overwrite existing Spark project at ${rootDir}`);
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }

  await mkdir(path.join(rootDir, 'src'), { recursive: true });
  await mkdir(path.join(rootDir, 'assets'), { recursive: true });
  await mkdir(path.join(rootDir, 'tests'), { recursive: true });
  await mkdir(path.join(rootDir, 'build'), { recursive: true });

  const manifest = defaultManifest(name);
  const mainSpark = `# ${name} — built with Spark
app ${JSON.stringify(name)}
theme dark ocean

save count = 0
var greeting = "Welcome to ${name.replace(/["\\{}\n\r]/g, '')}!"

screen Home:
  badge "SPARK APP"
  title ${JSON.stringify(name)}
  note greeting

  card:
    subtitle "Count: {count}"
    row:
      ghost button "- 1":
        subtract 1 from count
      button "+ 1":
        add 1 to count
        toast "Count is {count}"

  ghost button "About →":
    open About

screen About:
  ghost button "← Back":
    back
  title "About"
  note "Created with the standalone Spark CLI."
`;

  const starterTest = {
    name: `${name} starter tests`,
    cases: [
      {
        name: 'increments count and navigates to About',
        steps: [
          { clickButton: '+ 1' },
          { clickButton: '+ 1' },
          { clickButton: 'About →' }
        ],
        expect: {
          route: 'About',
          state: { count: 2 }
        }
      }
    ]
  };

  await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
  await writeFile(path.join(rootDir, 'src', 'main.spark'), mainSpark);
  await writeFile(path.join(rootDir, 'tests', 'main.test.json'), JSON.stringify(starterTest, null, 2) + '\n');
  await writeFile(path.join(rootDir, 'assets', '.gitkeep'), '');
  await writeFile(path.join(rootDir, 'build', '.gitkeep'), '');

  return { rootDir, manifestPath, entryPath: path.join(rootDir, 'src', 'main.spark') };
}
