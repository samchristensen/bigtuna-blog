import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { imageSize } from "./image-size";

type Part = number | string | number[] | Uint8Array;

function bytes(...parts: Part[]): Uint8Array {
  const out: number[] = [];
  for (const p of parts) {
    if (typeof p === "number") out.push(p);
    else if (typeof p === "string") for (const c of p) out.push(c.charCodeAt(0));
    else out.push(...p);
  }
  return Uint8Array.from(out);
}
const be16 = (n: number) => [(n >> 8) & 0xff, n & 0xff];
const le16 = (n: number) => [n & 0xff, (n >> 8) & 0xff];
const le24 = (n: number) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff];
const be32 = (n: number) => [(n >>> 24) & 0xff, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
const le32 = (n: number) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >>> 24) & 0xff];

const png = (w: number, h: number) =>
  bytes(0x89, "PNG\r\n\x1a\n", be32(13), "IHDR", be32(w), be32(h), [8, 6, 0, 0, 0], be32(0));

const gif = (w: number, h: number) => bytes("GIF89a", le16(w), le16(h), [0xf7, 0, 0]);

const seg = (marker: number, ...payload: Part[]) => {
  const body = bytes(...payload);
  return bytes(0xff, marker, be16(body.length + 2), body);
};
const sof = (marker: number, w: number, h: number) => seg(marker, 8, be16(h), be16(w), 3, [1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
const jfif = seg(0xe0, "JFIF\0", [1, 1, 0], be16(72), be16(72), [0, 0]);
const dqt = seg(0xdb, 0, new Array(64).fill(1));
const sos = seg(0xda, 1, [1, 0], [0, 63, 0]);
const jpeg = (...segments: Uint8Array[]) => bytes(0xff, 0xd8, ...segments, sos, [0x12, 0x34], 0xff, 0xd9);
const exif = (orientation: number, little: boolean) => {
  const r16 = little ? le16 : be16;
  const r32 = little ? le32 : be32;
  // TIFF header, IFD0 at offset 8 with one entry: Orientation (0x0112), SHORT, count 1
  return seg(0xe1, "Exif\0\0", little ? "II" : "MM", r16(42), r32(8), r16(1), r16(0x0112), r16(3), r32(1), r16(orientation), [0, 0], r32(0));
};

const riff = (chunk: Uint8Array) => bytes("RIFF", le32(chunk.length + 4), "WEBP", chunk);
const vp8 = (w: number, h: number) => riff(bytes("VP8 ", le32(10), [0x50, 0x02, 0x00], [0x9d, 0x01, 0x2a], le16(w), le16(h)));
const vp8l = (w: number, h: number) => riff(bytes("VP8L", le32(5), 0x2f, le32(((w - 1) | ((h - 1) << 14)) >>> 0)));
const vp8x = (w: number, h: number) => riff(bytes("VP8X", le32(10), [0x10, 0, 0, 0], le24(w - 1), le24(h - 1)));

const box = (type: string, ...payload: Part[]) => {
  const body = bytes(...payload);
  return bytes(be32(body.length + 8), type, body);
};
const fullBox = (type: string, version: number, flags: number, ...payload: Part[]) =>
  box(type, version, (flags >> 16) & 0xff, (flags >> 8) & 0xff, flags & 0xff, ...payload);
const ispe = (w: number, h: number) => fullBox("ispe", 0, 0, be32(w), be32(h));

/**
 * A grid AVIF: item 1 is the primary (1920x1080 grid), item 2 a 512x512 tile. The tile's `ispe` comes
 * first in `ipco` so a parser that takes the first `ispe` gets it wrong. `crop` adds a clean aperture
 * of 1919x1079 (an odd size padded to even), `rotate` an `irot`; both in the order HEIF requires.
 */
function avif({ rotate = 0, wide = false, crop = false } = {}): Uint8Array {
  const clap = box("clap", be32(1919), be32(1), be32(1079), be32(1), be32(0), be32(1), be32(0), be32(1));
  const props = [ispe(512, 512), box("av1C", [0x81, 0, 0x0c, 0]), ispe(1920, 1080), box("irot", rotate), clap];
  const index = (i: number, essential = false) => (wide ? be16((essential ? 0x8000 : 0) | i) : [(essential ? 0x80 : 0) | i]);
  const primary = [index(3), crop ? index(5, true) : [], rotate ? index(4, true) : []];
  const ipma = fullBox(
    "ipma",
    0,
    wide ? 1 : 0,
    be32(2),
    be16(2), 2, index(1), index(2, true),
    be16(1), 1 + Number(crop) + Number(rotate > 0), ...primary,
  );
  const meta = fullBox(
    "meta",
    0,
    0,
    fullBox("hdlr", 0, 0, be32(0), "pict", new Array(12).fill(0), 0),
    fullBox("pitm", 0, 0, be16(1)),
    box("iprp", box("ipco", ...props), ipma),
  );
  return bytes(box("ftyp", "avif", be32(0), "mif1", "avif"), meta, box("mdat", [1, 2, 3, 4]));
}

describe("imageSize", () => {
  test("PNG reads IHDR", () => {
    assert.deepEqual(imageSize(png(640, 480)), { width: 640, height: 480 });
    assert.deepEqual(imageSize(png(1, 70000)), { width: 1, height: 70000 });
  });

  test("GIF reads the logical screen", () => {
    assert.deepEqual(imageSize(gif(320, 200)), { width: 320, height: 200 });
    assert.deepEqual(imageSize(bytes("GIF87a", le16(10), le16(20))), { width: 10, height: 20 });
  });

  test("JPEG baseline and progressive frame headers, skipping DHT and other segments", () => {
    assert.deepEqual(imageSize(jpeg(jfif, dqt, sof(0xc0, 1024, 768))), { width: 1024, height: 768 });
    assert.deepEqual(imageSize(jpeg(jfif, sof(0xc2, 4032, 3024))), { width: 4032, height: 3024 });
    // DHT (C4) payload that would read as 0x0303 x 0x0303 if mistaken for a frame header
    const dht = seg(0xc4, 0, [3, 3, 3, 3], new Array(12).fill(0), [1, 2, 3, 4]);
    assert.deepEqual(imageSize(jpeg(dht, sof(0xc1, 50, 60))), { width: 50, height: 60 });
    // fill bytes before a marker
    assert.deepEqual(imageSize(bytes(0xff, 0xd8, jfif, 0xff, 0xff, sof(0xc0, 9, 8))), { width: 9, height: 8 });
  });

  test("JPEG EXIF orientation that turns a quarter swaps the size", () => {
    assert.deepEqual(imageSize(jpeg(exif(6, true), sof(0xc0, 4032, 3024))), { width: 3024, height: 4032 });
    assert.deepEqual(imageSize(jpeg(exif(8, false), sof(0xc2, 4032, 3024))), { width: 3024, height: 4032 });
    assert.deepEqual(imageSize(jpeg(exif(3, false), sof(0xc0, 4032, 3024))), { width: 4032, height: 3024 });
  });

  test("JPEG without a frame header before the scan is null", () => {
    assert.equal(imageSize(jpeg(jfif, dqt)), null);
    assert.equal(imageSize(bytes(0xff, 0xd8, 0xff, 0xd9)), null);
  });

  test("WebP lossy, lossless and extended", () => {
    assert.deepEqual(imageSize(vp8(800, 600)), { width: 800, height: 600 });
    assert.deepEqual(imageSize(vp8l(1, 16384)), { width: 1, height: 16384 });
    assert.deepEqual(imageSize(vp8l(333, 222)), { width: 333, height: 222 });
    assert.deepEqual(imageSize(vp8x(5000, 20)), { width: 5000, height: 20 });
  });

  test("AVIF uses the primary item's ispe, clap and irot", () => {
    assert.deepEqual(imageSize(avif()), { width: 1920, height: 1080 });
    assert.deepEqual(imageSize(avif({ wide: true })), { width: 1920, height: 1080 });
    assert.deepEqual(imageSize(avif({ rotate: 1 })), { width: 1080, height: 1920 });
    assert.deepEqual(imageSize(avif({ rotate: 2, wide: true })), { width: 1920, height: 1080 });
    assert.deepEqual(imageSize(avif({ crop: true })), { width: 1919, height: 1079 });
    assert.deepEqual(imageSize(avif({ crop: true, rotate: 3, wide: true })), { width: 1079, height: 1919 });
  });

  test("zero dimensions and unknown formats are null", () => {
    assert.equal(imageSize(png(0, 10)), null);
    assert.equal(imageSize(gif(10, 0)), null);
    assert.equal(imageSize(jpeg(sof(0xc0, 10, 0))), null);
    assert.equal(imageSize(new Uint8Array()), null);
    assert.equal(imageSize(bytes("<svg xmlns='http://www.w3.org/2000/svg'/>")), null);
    assert.equal(imageSize(bytes("RIFF", le32(4), "WAVE", "fmt ")), null);
  });

  const samples = [
    png(640, 480),
    gif(320, 200),
    jpeg(exif(6, true), jfif, sof(0xc2, 4032, 3024)),
    vp8(800, 600),
    vp8l(333, 222),
    vp8x(5000, 20),
    avif({ rotate: 1, crop: true }),
  ];

  test("every truncation is null or the full answer, never a wrong size", () => {
    for (const sample of samples) {
      const full = imageSize(sample);
      assert.ok(full);
      for (let n = 0; n < sample.length; n++) {
        const got = imageSize(sample.subarray(0, n));
        if (got !== null) assert.deepEqual(got, full, `prefix ${n} of a ${full.width}x${full.height} sample`);
      }
    }
    // cut inside the size fields
    assert.equal(imageSize(png(640, 480).subarray(0, 23)), null);
    assert.equal(imageSize(gif(320, 200).subarray(0, 9)), null);
    assert.equal(imageSize(vp8x(5000, 20).subarray(0, 29)), null);
  });

  test("garbage and corrupted headers never throw and never yield a non-positive size", () => {
    let seed = 0x2545f491;
    const rand = () => {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      return (seed >>> 0) / 2 ** 32;
    };
    const check = (b: Uint8Array) => {
      const got = imageSize(b);
      if (got) assert.ok(Number.isInteger(got.width) && got.width > 0 && Number.isInteger(got.height) && got.height > 0);
    };
    for (let k = 0; k < 2000; k++) check(Uint8Array.from({ length: Math.floor(rand() * 64) }, () => Math.floor(rand() * 256)));
    for (const sample of samples) {
      for (let k = 0; k < 500; k++) {
        const b = sample.slice();
        for (let flips = 1 + Math.floor(rand() * 4); flips > 0; flips--) b[Math.floor(rand() * b.length)] = Math.floor(rand() * 256);
        check(b);
      }
    }
  });
});
