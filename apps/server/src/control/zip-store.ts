import { crc32, inflateRawSync } from "node:zlib";

// shortcut: zip data descriptors are rejected, upgrade if an export is re-packed by another tool.

export type ZipEntry = { name: string; data: Buffer };

export type ZipLimits = { maxFiles: number; maxFileBytes: number; maxBytes: number };

export function zipStore(files: ZipEntry[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    if (!safeZipName(file.name)) {
      throw new Error("invalid zip name");
    }
    const name = Buffer.from(file.name, "utf8");
    const checksum = crc32(file.data) >>> 0;
    const local = Buffer.alloc(30 + name.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(file.data.length, 18);
    local.writeUInt32LE(file.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    name.copy(local, 30);
    locals.push(local, file.data);
    const central = Buffer.alloc(46 + name.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(file.data.length, 20);
    central.writeUInt32LE(file.data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    name.copy(central, 46);
    centrals.push(central);
    offset += local.length + file.data.length;
  }
  const centralDir = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralDir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralDir, end]);
}

export function unzipStore(buffer: Buffer, limits: ZipLimits): ZipEntry[] {
  const files: ZipEntry[] = [];
  let offset = 0;
  let total = 0;
  while (offset + 4 <= buffer.length) {
    const signature = buffer.readUInt32LE(offset);
    if (signature === 0x02014b50 || signature === 0x06054b50) {
      break;
    }
    if (signature !== 0x04034b50) {
      throw new Error("invalid zip");
    }
    if (offset + 30 > buffer.length) {
      throw new Error("truncated zip");
    }
    const flags = buffer.readUInt16LE(offset + 6);
    const method = buffer.readUInt16LE(offset + 8);
    const checksum = buffer.readUInt32LE(offset + 14);
    const compressed = buffer.readUInt32LE(offset + 18);
    const uncompressed = buffer.readUInt32LE(offset + 22);
    const nameLength = buffer.readUInt16LE(offset + 26);
    const extraLength = buffer.readUInt16LE(offset + 28);
    if ((flags & 0x1) !== 0) {
      throw new Error("encrypted zip");
    }
    if ((flags & 0x8) !== 0) {
      throw new Error("zip data descriptors are not supported");
    }
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLength + extraLength;
    if (dataStart + compressed > buffer.length) {
      throw new Error("truncated zip");
    }
    const name = buffer.toString("utf8", nameStart, nameStart + nameLength);
    if (!safeZipName(name)) {
      throw new Error("invalid zip name");
    }
    if (uncompressed > limits.maxFileBytes) {
      throw new Error("zip entry too large");
    }
    let data: Buffer;
    if (method === 0) {
      data = Buffer.from(buffer.subarray(dataStart, dataStart + compressed));
    } else if (method === 8) {
      data = inflateRawSync(buffer.subarray(dataStart, dataStart + compressed), {
        maxOutputLength: limits.maxFileBytes,
      });
    } else {
      throw new Error("unsupported zip method");
    }
    if (data.length !== uncompressed || (crc32(data) >>> 0) !== checksum) {
      throw new Error("zip checksum mismatch");
    }
    total += data.length;
    if (total > limits.maxBytes || files.length >= limits.maxFiles) {
      throw new Error("zip too large");
    }
    if (!name.endsWith("/")) {
      files.push({ name, data });
    }
    offset = dataStart + compressed;
  }
  return files;
}

export function isZip(buffer: Buffer): boolean {
  return buffer.length >= 4 && buffer.readUInt32LE(0) === 0x04034b50;
}

function safeZipName(name: string): boolean {
  if (name.length === 0 || name.length > 200 || name.includes("\\") || name.includes("\0")) {
    return false;
  }
  const parts = name.split("/");
  if (name.endsWith("/")) {
    parts.pop();
  }
  return parts.every((part) => part !== "" && part !== "." && part !== "..");
}
