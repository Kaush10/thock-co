// Turns the original photos in photos/<build>/<name>.<ext> into web-sized
// copies at public/builds/<build>/<name>-<width>.webp. Runs before every
// build and skips anything already up to date.
//
// To add photos: drop them in photos/<build-slug>/ (cover.jpg, 1.jpg, ...)
// and reference them in src/data/builds.ts as "<build-slug>/<name>".
// A sound test goes in as photos/<build-slug>/sound.mp3 and is copied as-is.

import { randomBytes } from 'node:crypto';
import { copyFile, mkdir, readdir, readFile, rename, stat, unlink } from 'node:fs/promises';
import { join, parse, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

export const WIDTHS = [640, 1600, 2560];
const SOURCE = 'photos';
const OUTPUT = 'public/builds';
const IMAGE = /\.(jpe?g|png|webp|heic|avif|tiff?)$/i;

async function newer(source, target) {
  try {
    const [srcStat, dstStat] = await Promise.all([stat(source), stat(target)]);
    if (!dstStat.isFile() || dstStat.size === 0) return true;
    return srcStat.mtimeMs > dstStat.mtimeMs;
  } catch {
    return true;
  }
}

// sharp keeps a .webp it opened by path open, and Windows refuses to replace
// an open file. A stale copy is replaced right after this read, so sharp gets
// the bytes instead of the path.
async function widthOf(file) {
  try {
    return (await sharp(await readFile(file)).metadata()).width;
  } catch {
    return undefined;
  }
}

async function writeAtomically(target, writer) {
  const tempPath = `${target}.tmp-${process.pid}-${randomBytes(6).toString('hex')}`;
  try {
    await writer(tempPath);
    await rename(tempPath, target);
  } catch (err) {
    await unlink(tempPath).catch(() => {});
    throw err;
  }
}

export async function buildPhotos({
  sourceDir = SOURCE,
  outputDir = OUTPUT,
  widths = WIDTHS,
} = {}) {
  await mkdir(outputDir, { recursive: true });

  let written = 0;
  let skipped = 0;

  const builds = (await readdir(sourceDir)).sort();
  for (const build of builds) {
    const dir = join(sourceDir, build);
    if (!(await stat(dir)).isDirectory()) continue;

    const entries = (await readdir(dir)).sort();
    const seenStems = new Map();
    const imageFiles = [];
    let hasSound = false;

    for (const file of entries) {
      if (file === 'sound.mp3') {
        hasSound = true;
        continue;
      }
      if (!IMAGE.test(file)) continue;
      const { name } = parse(file);
      const stemKey = name.toLowerCase();
      const existing = seenStems.get(stemKey);
      if (existing) {
        throw new Error(
          `Duplicate image stem "${name}" in ${dir}: "${existing}" and "${file}" collide on output`,
        );
      }
      seenStems.set(stemKey, file);
      imageFiles.push({ file, name });
    }

    const buildOutDir = join(outputDir, build);
    await mkdir(buildOutDir, { recursive: true });

    if (hasSound) {
      const source = join(dir, 'sound.mp3');
      const target = join(buildOutDir, 'sound.mp3');
      if (await newer(source, target)) {
        await writeAtomically(target, (tempPath) => copyFile(source, tempPath));
        written++;
      } else {
        skipped++;
      }
    }

    for (const { file, name } of imageFiles) {
      const source = join(dir, file);
      const sourceWidth = (await sharp(source).metadata()).autoOrient.width;
      for (const width of widths) {
        const target = join(buildOutDir, `${name}-${width}.webp`);
        const targetWidth = Math.min(width, sourceWidth);
        if (!(await newer(source, target)) && (await widthOf(target)) === targetWidth) {
          skipped++;
          continue;
        }
        await writeAtomically(target, (tempPath) =>
          sharp(source)
            .rotate() // respect the camera's orientation flag
            .resize({ width: targetWidth })
            .webp({ quality: width > 1000 ? 80 : 74 })
            .toFile(tempPath),
        );
        written++;
      }
    }
  }

  return { written, skipped };
}

function isDirectRun() {
  if (!process.argv[1]) return false;
  const entry = resolve(process.argv[1]);
  const self = fileURLToPath(import.meta.url);
  return process.platform === 'win32'
    ? entry.toLowerCase() === self.toLowerCase()
    : entry === self;
}

if (isDirectRun()) {
  const { written } = await buildPhotos();
  console.log(`photos: ${written} file${written === 1 ? '' : 's'} written`);
}
