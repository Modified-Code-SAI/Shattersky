#!/usr/bin/env node
/**
 * Pull completed Shattersky 2.0 Colab 3D Hero Pass outputs from Google Drive.
 *
 * Queries `3D_Asset_Pipeline/outputs/` via the `gdrive` CLI, downloads any
 * completed `<asset_name>.glb` and `<asset_name>_manifest.json` matching
 * `tools/assets/colab_queue/manifest.json`, validates GLB header, file size
 * (< 10 MB), and triangle budgets, and installs them into
 * `apps/client/public/models/units/` or `apps/client/public/models/bosses/`.
 *
 * Usage:
 *   node tools/assets/pull_colab_outputs.mjs [--dry-run] [--force] [--outputs-folder <id>] [--gdrive-bin <path>]
 */
import { execFile } from 'node:child_process';
import { constants as fsConstants } from 'node:fs';
import { access, copyFile, mkdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..', '..');
const QUEUE_DIR = path.join(SCRIPT_DIR, 'colab_queue');
const MANIFEST_PATH = path.join(QUEUE_DIR, 'manifest.json');
const TMP_OUTPUTS_DIR = path.join(QUEUE_DIR, 'tmp', 'outputs');
const DEFAULT_OUTPUTS_FOLDER_ID = '1p2SM1thjXLQKp2XWN-vD8g_7YzoAQrj3';
const DEFAULT_MAX_BYTES = 10 * 1024 * 1024;
const GLB_MAGIC_ASCII = 'glTF';

function parseArgs(argv) {
  const opts = {
    dryRun: false,
    force: false,
    outputsFolderId: null,
    gdriveBin: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--force') opts.force = true;
    else if (arg === '--outputs-folder' && argv[i + 1]) opts.outputsFolderId = argv[++i];
    else if (arg === '--gdrive-bin' && argv[i + 1]) opts.gdriveBin = argv[++i];
    else if (arg === '--help' || arg === '-h') {
      console.log(
        'Usage: node tools/assets/pull_colab_outputs.mjs [--dry-run] [--force] [--outputs-folder <id>] [--gdrive-bin <path>]',
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }
  return opts;
}

async function resolveGdriveBin(override) {
  if (override) return override;
  const preferred = '/opt/antigravity/bin/gdrive';
  try {
    await access(preferred, fsConstants.X_OK);
    return preferred;
  } catch {
    return 'gdrive';
  }
}

async function runGdrive(gdriveBin, args) {
  const { stdout } = await execFileAsync(gdriveBin, args, {
    maxBuffer: 16 * 1024 * 1024,
  });
  return stdout;
}

function extractTriCount(outputManifest) {
  if (!outputManifest || typeof outputManifest !== 'object') return null;
  for (const key of ['tri_count', 'triangles', 'triangle_count', 'polycount']) {
    const value = outputManifest[key];
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return value;
  }
  if (outputManifest.mesh && typeof outputManifest.mesh.tri_count === 'number') {
    return outputManifest.mesh.tri_count;
  }
  return null;
}

async function validateGlbFile(filePath, maxBytes) {
  const info = await stat(filePath);
  if (info.size === 0) {
    return { ok: false, bytes: 0, reason: 'GLB file is empty (0 bytes)' };
  }
  if (info.size >= maxBytes) {
    const mb = (info.size / (1024 * 1024)).toFixed(2);
    const limitMb = (maxBytes / (1024 * 1024)).toFixed(2);
    return {
      ok: false,
      bytes: info.size,
      reason: `GLB size ${mb} MB exceeds < ${limitMb} MB budget`,
    };
  }
  const bytes = await readFile(filePath);
  const magic = bytes.subarray(0, 4).toString('ascii');
  if (magic !== GLB_MAGIC_ASCII) {
    return {
      ok: false,
      bytes: info.size,
      reason: `Invalid GLB header magic "${magic}" (expected "glTF")`,
    };
  }
  return { ok: true, bytes: info.size };
}

function validateTriangleBudget(asset, outputManifest, budgets) {
  const triCount = extractTriCount(outputManifest);
  if (triCount === null) {
    return { ok: true, triCount: null, warning: 'No tri_count field found in _manifest.json' };
  }
  const isRigged = asset.asset_type === 'character' || asset.asset_type === 'creature';
  const factor = isRigged
    ? (budgets?.riggedTriOvershootFactor ?? 2.0)
    : (budgets?.staticTriOvershootFactor ?? 1.25);
  const hardLimit = Math.ceil(asset.target_tris * factor);
  if (triCount > hardLimit) {
    return {
      ok: false,
      triCount,
      reason: `tri_count ${triCount} exceeds hard limit ${hardLimit} (${factor}x target_tris=${asset.target_tris})`,
    };
  }
  const warning =
    triCount > asset.target_tris
      ? `tri_count ${triCount} is above target_tris ${asset.target_tris} (within ${factor}x ${isRigged ? 'rigged weight-preservation' : 'static'} allowance)`
      : null;
  return { ok: true, triCount, warning };
}

async function fileExists(targetPath) {
  try {
    await access(targetPath, fsConstants.F_OK);
    return true;
  } catch {
    return false;
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const queueManifest = JSON.parse(await readFile(MANIFEST_PATH, 'utf8'));
  const outputsFolderId =
    opts.outputsFolderId ?? queueManifest.drive?.outputsFolderId ?? DEFAULT_OUTPUTS_FOLDER_ID;
  const gdriveBin = await resolveGdriveBin(opts.gdriveBin);

  console.log(`[colab-pull] Listing Google Drive outputs folder ${outputsFolderId} ...`);
  const rawListing = await runGdrive(gdriveBin, ['readonly', 'ls', outputsFolderId, '--json']);
  const driveFiles = JSON.parse(rawListing);
  if (!Array.isArray(driveFiles)) {
    throw new Error(`Expected array from gdrive readonly ls --json, got ${typeof driveFiles}`);
  }

  const byName = new Map();
  for (const item of driveFiles) {
    if (item && typeof item.name === 'string' && typeof item.id === 'string') {
      byName.set(item.name, item);
    }
  }

  await mkdir(TMP_OUTPUTS_DIR, { recursive: true });

  const installed = [];
  const skipped = [];
  const pending = [];
  const failed = [];

  for (const asset of queueManifest.assets ?? []) {
    const glbName = `${asset.name}.glb`;
    const manifestName = `${asset.name}_manifest.json`;
    const glbEntry = byName.get(glbName);
    const manifestEntry = byName.get(manifestName);

    if (!glbEntry) {
      pending.push(asset.name);
      continue;
    }

    const destDir = path.resolve(REPO_ROOT, asset.dest_dir);
    const destGlb = path.join(destDir, glbName);
    const destManifest = path.join(destDir, manifestName);

    if (!opts.force && (await fileExists(destGlb))) {
      skipped.push(asset.name);
      console.log(
        `[colab-pull] SKIP ${asset.name} (already exists at ${path.relative(REPO_ROOT, destGlb)}; use --force to overwrite)`,
      );
      continue;
    }

    const maxBytes = asset.max_bytes ?? queueManifest.budgets?.maxGlbBytes ?? DEFAULT_MAX_BYTES;
    const advertisedSize = Number(glbEntry.size ?? 0);
    if (Number.isFinite(advertisedSize) && advertisedSize >= maxBytes) {
      const reason = `Drive size ${(advertisedSize / (1024 * 1024)).toFixed(2)} MB exceeds < ${(maxBytes / (1024 * 1024)).toFixed(2)} MB budget`;
      failed.push({ name: asset.name, reason });
      console.error(`[colab-pull] FAIL ${asset.name}: ${reason}`);
      continue;
    }

    if (opts.dryRun) {
      console.log(
        `[colab-pull] DRY-RUN would pull ${glbName} (${glbEntry.id})${manifestEntry ? ` + ${manifestName}` : ''} -> ${path.relative(REPO_ROOT, destGlb)}`,
      );
      installed.push(asset.name);
      continue;
    }

    const tmpGlb = path.join(TMP_OUTPUTS_DIR, glbName);
    const tmpManifest = path.join(TMP_OUTPUTS_DIR, manifestName);

    try {
      await runGdrive(gdriveBin, ['readonly', 'download', glbEntry.id, '--out', tmpGlb]);
      const glbCheck = await validateGlbFile(tmpGlb, maxBytes);
      if (!glbCheck.ok) {
        failed.push({ name: asset.name, reason: glbCheck.reason });
        console.error(`[colab-pull] FAIL ${asset.name}: ${glbCheck.reason}`);
        continue;
      }

      let parsedOutputManifest = null;
      if (manifestEntry) {
        await runGdrive(gdriveBin, [
          'readonly',
          'download',
          manifestEntry.id,
          '--out',
          tmpManifest,
        ]);
        parsedOutputManifest = JSON.parse(await readFile(tmpManifest, 'utf8'));
        const triCheck = validateTriangleBudget(asset, parsedOutputManifest, queueManifest.budgets);
        if (!triCheck.ok) {
          failed.push({ name: asset.name, reason: triCheck.reason });
          console.error(`[colab-pull] FAIL ${asset.name}: ${triCheck.reason}`);
          continue;
        }
        if (triCheck.warning) {
          console.warn(`[colab-pull] WARN ${asset.name}: ${triCheck.warning}`);
        }
      } else {
        console.warn(
          `[colab-pull] WARN ${asset.name}: ${manifestName} not found in outputs/; skipping triangle-count check`,
        );
      }

      await mkdir(destDir, { recursive: true });
      await copyFile(tmpGlb, destGlb);
      if (manifestEntry && parsedOutputManifest !== null) {
        await copyFile(tmpManifest, destManifest);
      }

      const mb = (glbCheck.bytes / (1024 * 1024)).toFixed(2);
      const tris = extractTriCount(parsedOutputManifest);
      console.log(
        `[colab-pull] OK ${asset.name} (${mb} MB${tris !== null ? `, ${tris} tris` : ''}) -> ${path.relative(REPO_ROOT, destGlb)}`,
      );
      installed.push(asset.name);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      failed.push({ name: asset.name, reason });
      console.error(`[colab-pull] FAIL ${asset.name}: ${reason}`);
    }
  }

  console.log(
    `[colab-pull] Summary: installed=${installed.length}, skipped=${skipped.length}, pending=${pending.length}, failed=${failed.length}`,
  );
  if (pending.length > 0) {
    console.log(`[colab-pull] Still pending in Colab pipeline: ${pending.join(', ')}`);
  }
  if (failed.length > 0) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error('[colab-pull] Fatal error:', error instanceof Error ? error.message : error);
  process.exit(1);
});
