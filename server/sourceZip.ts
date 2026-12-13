import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const EXCLUDED_DIRS = new Set([
  'node_modules',
  'dist',
  'dist-electron',
  'dev-dist',
  'release',
  '.git',
]);

const EXCLUDED_FILES = new Set([
  '.env',
  '.env.local',
  '.env.production',
  '.einvoice-credentials.json',
  '.hardware-secrets.json',
  '.DS_Store',
]);

function shouldExcludeFile(relPath: string, name: string): boolean {
  if (EXCLUDED_FILES.has(name)) return true;
  if (name.startsWith('.einvoice-credentials.json')) return true;
  if (name.startsWith('.hardware-secrets.json')) return true;
  if (name.startsWith('.env.') && name !== '.env.example') return true;
  const lower = name.toLowerCase();
  if (
    lower.endsWith('.pfx') ||
    lower.endsWith('.key') ||
    lower.endsWith('.pem') ||
    lower.endsWith('.enc')
  ) {
    return true;
  }
  if (relPath.startsWith('node_modules/')) return true;
  return false;
}

function collectFiles(rootDir: string, currentDir = rootDir, baseRel = ''): Array<{ abs: string; rel: string }> {
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  const results: Array<{ abs: string; rel: string }> = [];

  for (const entry of entries) {
    const abs = path.join(currentDir, entry.name);
    const rel = baseRel ? `${baseRel}/${entry.name}` : entry.name;

    if (entry.isDirectory()) {
      if (EXCLUDED_DIRS.has(entry.name)) continue;
      results.push(...collectFiles(rootDir, abs, rel));
    } else if (entry.isFile()) {
      if (shouldExcludeFile(rel, entry.name)) continue;
      results.push({ abs, rel });
    }
  }

  return results;
}

function dosTimeDate(mtime: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, mtime.getFullYear());
  const dosDate =
    ((year - 1980) << 9) | ((mtime.getMonth() + 1) << 5) | mtime.getDate();
  const dosTime =
    (mtime.getHours() << 11) |
    (mtime.getMinutes() << 5) |
    Math.floor(mtime.getSeconds() / 2);
  return { dosTime, dosDate };
}

export function createProjectSourceZip(rootDir: string): Buffer {
  const files = collectFiles(rootDir);
  const localChunks: Buffer[] = [];
  const centralChunks: Buffer[] = [];
  let offset = 0;

  for (const file of files) {
    const data = fs.readFileSync(file.abs);
    const stat = fs.statSync(file.abs);
    const { dosTime, dosDate } = dosTimeDate(stat.mtime);
    const crc = zlib.crc32(data) >>> 0;
    const compressed = zlib.deflateRawSync(data);
    const nameBuf = Buffer.from(file.rel.replace(/\\/g, '/'), 'utf8');

    // Local file header (30 bytes + filename)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 flag
    localHeader.writeUInt16LE(8, 8); // deflate
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(data.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localChunks.push(localHeader, nameBuf, compressed);

    // Central directory header (46 bytes + filename)
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(data.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralChunks.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralDirSize = centralChunks.reduce((sum, b) => sum + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralDirSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localChunks, ...centralChunks, eocd]);
}
