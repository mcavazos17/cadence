/** Conservative compressed PNG/JPEG header bounds, never pixel decoding. */
export function safeRaster(bytes: Uint8Array): boolean {
  const bounds = (w: number, h: number) => w > 0 && h > 0 && w <= 4096 && h <= 4096 && w * h <= 16_000_000;
  if (bytes.length < 24 || bytes.length > 2 * 1024 * 1024) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0) === 0x89504e47 && view.getUint32(4) === 0x0d0a1a0a && view.getUint32(12) === 0x49484452) return bounds(view.getUint32(16), view.getUint32(20));
  if (view.getUint16(0) !== 0xffd8) return false;
  let offset = 2;
  for (let count = 0; count < 4096 && offset + 4 <= bytes.length; count++) {
    if (bytes[offset++] !== 0xff) return false;
    while (bytes[offset] === 0xff) offset++;
    const type = bytes[offset++]!; if (type === 0xda || type === 0xd9) return false;
    if (type === 0x01 || type >= 0xd0 && type <= 0xd7) continue;
    if (offset + 2 > bytes.length) return false; const length = view.getUint16(offset);
    if (length < 2 || offset + length > bytes.length) return false;
    if ([0xc0,0xc1,0xc2].includes(type)) return length >= 8 && bounds(view.getUint16(offset + 5), view.getUint16(offset + 3));
    offset += length;
  }
  return false;
}
