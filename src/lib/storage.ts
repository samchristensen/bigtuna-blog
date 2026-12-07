import "server-only";
import { randomUUID } from "node:crypto";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { IMAGE_TYPES } from "./editor/schema";

type ImageType = (typeof IMAGE_TYPES)[number];

const EXT: Record<ImageType, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
};

let client: S3Client | undefined;
function s3() {
  // The S3_* names win; the AWS-standard names are a fallback for hosts that inject those.
  const env = process.env;
  const endpoint = env.S3_ENDPOINT || env.AWS_ENDPOINT_URL_S3;
  const accessKeyId = env.S3_ACCESS_KEY_ID || env.AWS_ACCESS_KEY_ID;
  const secretAccessKey = env.S3_SECRET_ACCESS_KEY || env.AWS_SECRET_ACCESS_KEY;
  if (!endpoint || !accessKeyId || !secretAccessKey) throw new Error("Object storage is not configured");
  return (client ??= new S3Client({
    endpoint,
    region: env.S3_REGION || env.AWS_REGION || "auto",
    credentials: { accessKeyId, secretAccessKey },
    forcePathStyle: true, // works on every S3-compatible store we have used (Railway buckets accept both styles)
  }));
}
const bucket = () => {
  const b = process.env.S3_BUCKET;
  if (!b) throw new Error("S3_BUCKET is not set");
  return b;
};

export const isImageType = (t: string): t is ImageType => (IMAGE_TYPES as readonly string[]).includes(t);

/** Verifies the bytes really are the declared image type (declared types are client-controlled). */
export function sniffImageType(b: Uint8Array): ImageType | null {
  const at = (i: number, s: string) => s.split("").every((c, j) => b[i + j] === c.charCodeAt(0));
  if (b[0] === 0x89 && at(1, "PNG")) return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (at(0, "GIF8")) return "image/gif";
  if (at(0, "RIFF") && at(8, "WEBP")) return "image/webp";
  if (at(4, "ftyp") && (at(8, "avif") || at(8, "avis"))) return "image/avif";
  return null;
}

/** Stores an image and returns its same-origin URL. */
export async function putImage(bytes: Uint8Array, type: ImageType): Promise<string> {
  const day = new Date().toISOString().slice(0, 7);
  const key = `${day}/${randomUUID()}.${EXT[type]}`;
  await s3().send(
    new PutObjectCommand({
      Bucket: bucket(),
      Key: (process.env.S3_KEY_PREFIX ?? "") + key,
      Body: bytes,
      ContentType: type,
      CacheControl: "public, max-age=31536000, immutable",
    }),
  );
  return `/media/${key}`;
}

export async function getImage(key: string) {
  const out = await s3().send(new GetObjectCommand({ Bucket: bucket(), Key: (process.env.S3_KEY_PREFIX ?? "") + key }));
  if (!out.Body) return null;
  return { body: out.Body.transformToWebStream(), contentType: out.ContentType ?? "application/octet-stream", length: out.ContentLength };
}
