import { IMAGE_MAX_BYTES } from "@/lib/editor/schema";
import { imageSize } from "@/lib/image-size";
import { assertOwner, Unauthorized } from "@/lib/session";
import { isImageType, putImage, sniffImageType } from "@/lib/storage";

export async function POST(request: Request) {
  try {
    await assertOwner();
  } catch (e) {
    if (e instanceof Unauthorized) return Response.json({ error: "Not signed in" }, { status: 401 });
    throw e;
  }

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return Response.json({ error: "No file provided" }, { status: 400 });
  if (file.size > IMAGE_MAX_BYTES) return Response.json({ error: "Image is larger than 10 MB" }, { status: 413 });
  if (!isImageType(file.type)) return Response.json({ error: "Unsupported image type" }, { status: 415 });

  const bytes = new Uint8Array(await file.arrayBuffer());
  const sniffed = sniffImageType(bytes);
  if (!sniffed) return Response.json({ error: "File is not a valid image" }, { status: 415 });

  try {
    // width/height are omitted when the header cannot be read; the image still renders without them.
    return Response.json({ url: await putImage(bytes, sniffed), ...imageSize(bytes) });
  } catch (e) {
    console.error("media upload failed", e);
    return Response.json({ error: "Upload failed" }, { status: 502 });
  }
}
