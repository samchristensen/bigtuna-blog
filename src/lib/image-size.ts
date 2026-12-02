/**
 * Pixel dimensions from an image's header bytes, for the `width`/`height` attrs of an `image` node.
 * Pure and dependency-free. Returns the size the browser displays: an AVIF's clean aperture (`clap`)
 * crop applies, and a JPEG's EXIF orientation or an AVIF's `irot` that turns the image a quarter turn
 * swaps width and height. Malformed or truncated input returns null; nothing here throws.
 */

export interface ImageSize {
  width: number;
  height: number;
}

const u16be = (b: Uint8Array, i: number) => (b[i] << 8) | b[i + 1];
const u16le = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8);
const u24le = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
const u32be = (b: Uint8Array, i: number) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
const u32le = (b: Uint8Array, i: number) => ((b[i + 3] << 24) | (b[i + 2] << 16) | (b[i + 1] << 8) | b[i]) >>> 0;

function ascii(b: Uint8Array, at: number, s: string): boolean {
  if (at + s.length > b.length) return false;
  for (let j = 0; j < s.length; j++) if (b[at + j] !== s.charCodeAt(j)) return false;
  return true;
}

const size = (width: number, height: number, swap = false): ImageSize | null =>
  width > 0 && height > 0 ? (swap ? { width: height, height: width } : { width, height }) : null;

export function imageSize(b: Uint8Array): ImageSize | null {
  if (b[0] === 0x89 && ascii(b, 1, "PNG\r\n\x1a\n")) {
    return b.length >= 24 && ascii(b, 12, "IHDR") ? size(u32be(b, 16), u32be(b, 20)) : null;
  }
  if (ascii(b, 0, "GIF87a") || ascii(b, 0, "GIF89a")) return b.length >= 10 ? size(u16le(b, 6), u16le(b, 8)) : null;
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return jpeg(b);
  if (ascii(b, 0, "RIFF") && ascii(b, 8, "WEBP")) return webp(b);
  if (ascii(b, 4, "ftyp")) return heif(b);
  return null;
}

/* ---------- JPEG ---------- */

// SOF0-SOF15 minus DHT (C4), JPG (C8) and DAC (CC).
const isSof = (m: number) => m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc;

function jpeg(b: Uint8Array): ImageSize | null {
  let quarterTurn = false;
  let i = 2;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1];
    if (marker === 0xff) {
      i++; // fill byte
      continue;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      i += 2; // standalone markers carry no length
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) return null; // EOI or scan data before any frame header
    const len = u16be(b, i + 2);
    if (len < 2) return null;
    const body = i + 4;
    const end = Math.min(i + 2 + len, b.length);
    if (isSof(marker)) {
      // precision(1) height(2) width(2)
      return body + 5 <= b.length ? size(u16be(b, body + 3), u16be(b, body + 1), quarterTurn) : null;
    }
    if (marker === 0xe1) quarterTurn ||= exifQuarterTurn(b, body, end);
    i += 2 + len;
  }
  return null;
}

/** True when an APP1 Exif segment's IFD0 orientation (5-8) rotates the image by 90 or 270 degrees. */
function exifQuarterTurn(b: Uint8Array, start: number, end: number): boolean {
  if (!ascii(b, start, "Exif\0\0")) return false;
  const tiff = start + 6;
  if (tiff + 8 > end) return false;
  const le = ascii(b, tiff, "II");
  if (!le && !ascii(b, tiff, "MM")) return false;
  const r16 = (i: number) => (le ? u16le(b, i) : u16be(b, i));
  const ifd = tiff + (le ? u32le(b, tiff + 4) : u32be(b, tiff + 4));
  if (ifd + 2 > end) return false;
  const count = r16(ifd);
  for (let k = 0; k < count; k++) {
    const entry = ifd + 2 + k * 12;
    if (entry + 12 > end) return false;
    if (r16(entry) === 0x0112) {
      const orientation = r16(entry + 8);
      return orientation >= 5 && orientation <= 8;
    }
  }
  return false;
}

/* ---------- WebP ---------- */

function webp(b: Uint8Array): ImageSize | null {
  if (ascii(b, 12, "VP8 ")) {
    // frame tag(3), start code 9d 01 2a, then 14-bit width and height (top 2 bits are scaling)
    if (b.length < 30 || b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) return null;
    return size(u16le(b, 26) & 0x3fff, u16le(b, 28) & 0x3fff);
  }
  if (ascii(b, 12, "VP8L")) {
    // signature 0x2f, then 14 bits width-1 and 14 bits height-1, little-endian
    if (b.length < 25 || b[20] !== 0x2f) return null;
    const bits = u32le(b, 21);
    return size((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
  }
  if (ascii(b, 12, "VP8X")) {
    // flags(4), then 24-bit canvas width-1 and height-1
    return b.length >= 30 ? size(u24le(b, 24) + 1, u24le(b, 27) + 1) : null;
  }
  return null;
}

/* ---------- AVIF (any HEIF/ISO-BMFF still image) ---------- */

interface Box {
  type: string;
  body: number;
  end: number;
}

/** The well-formed boxes in [from, to), stopping at the first one that does not fit. */
function boxes(b: Uint8Array, from: number, to: number): Box[] {
  const out: Box[] = [];
  let i = from;
  while (i + 8 <= to) {
    let len = u32be(b, i);
    let body = i + 8;
    if (len === 1) {
      if (i + 16 > to) break;
      len = u32be(b, i + 8) * 2 ** 32 + u32be(b, i + 12);
      body = i + 16;
    } else if (len === 0) {
      len = to - i;
    }
    const end = i + len;
    if (end < body || end > to) break;
    out.push({ type: String.fromCharCode(b[i + 4], b[i + 5], b[i + 6], b[i + 7]), body, end });
    i = end;
  }
  return out;
}

/** Size of the primary item: its `ispe` property, cropped by its `clap` and turned by its `irot`. */
function heif(b: Uint8Array): ImageSize | null {
  const meta = boxes(b, 0, b.length).find((x) => x.type === "meta");
  if (!meta) return null;
  const metaKids = boxes(b, meta.body + 4, meta.end); // FullBox: version + flags first
  const pitm = metaKids.find((x) => x.type === "pitm");
  const iprp = metaKids.find((x) => x.type === "iprp");
  if (!pitm || !iprp) return null;
  const v0 = b[pitm.body] === 0;
  if (pitm.body + (v0 ? 6 : 8) > pitm.end) return null;
  const primary = v0 ? u16be(b, pitm.body + 4) : u32be(b, pitm.body + 4);

  const iprpKids = boxes(b, iprp.body, iprp.end);
  const ipco = iprpKids.find((x) => x.type === "ipco");
  if (!ipco) return null;
  const props = boxes(b, ipco.body, ipco.end);

  let width = 0;
  let height = 0;
  let cropWidth = 0;
  let cropHeight = 0;
  let quarterTurn = false;
  for (const ipma of iprpKids) {
    if (ipma.type !== "ipma" || ipma.body + 8 > ipma.end) continue;
    const version = b[ipma.body];
    const wideIndex = (b[ipma.body + 3] & 1) === 1; // flags bit 0, the low byte of the 24-bit flags
    const entries = u32be(b, ipma.body + 4);
    let p = ipma.body + 8;
    for (let e = 0; e < entries; e++) {
      const idLen = version < 1 ? 2 : 4;
      if (p + idLen + 1 > ipma.end) return null;
      const id = version < 1 ? u16be(b, p) : u32be(b, p);
      const count = b[p + idLen];
      p += idLen + 1;
      const assocLen = wideIndex ? 2 : 1;
      if (p + count * assocLen > ipma.end) return null;
      if (id === primary) {
        for (let a = 0; a < count; a++) {
          const index = wideIndex ? u16be(b, p + a * 2) & 0x7fff : b[p + a] & 0x7f;
          const prop = props[index - 1]; // 1-based; 0 means "no property"
          if (prop?.type === "ispe" && prop.body + 12 <= prop.end) {
            width = u32be(b, prop.body + 4);
            height = u32be(b, prop.body + 8);
          } else if (prop?.type === "clap" && prop.body + 16 <= prop.end) {
            // Clean aperture: encoders pad odd sizes to even (e.g. ispe 518x334, clap 517/1 x 333/1).
            const w = u32be(b, prop.body) / u32be(b, prop.body + 4);
            const h = u32be(b, prop.body + 8) / u32be(b, prop.body + 12);
            if (Number.isInteger(w) && Number.isInteger(h)) {
              cropWidth = w;
              cropHeight = h;
            }
          } else if (prop?.type === "irot" && prop.body < prop.end) {
            quarterTurn = (b[prop.body] & 1) === 1;
          }
        }
      }
      p += count * assocLen;
    }
  }
  // clap and irot both apply to the ispe size in that order (HEIF mandates clap before irot).
  return cropWidth && cropHeight ? size(cropWidth, cropHeight, quarterTurn) : size(width, height, quarterTurn);
}
