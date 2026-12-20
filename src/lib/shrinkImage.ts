/**
 * Phone camera photos are often 4-10 MB. Before upload, scale them to at most 1600 px on the
 * long side and re-encode as JPEG, which keeps them sharp on a phone screen and well under
 * the 5 MB limit.
 *
 * Re-encoding also drops everything hidden in the file: the GPS location where it was taken,
 * the time and the phone model (data protection impact assessment, action 1). So the
 * re-encoded copy is always used, even when it is not smaller; if the browser cannot decode the
 * photo, a JPEG still has its metadata segments cut out before it is sent.
 */
export async function shrinkImage(file: File, maxSide = 1600, quality = 0.82): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const width = Math.round(bitmap.width * scale);
    const height = Math.round(bitmap.height * scale);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("canvas");
    context.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (!blob) throw new Error("encode");
    return blob;
  } catch {
    return await withoutMetadata(file);
  }
}

/** A JPEG without its EXIF/XMP (APP1) and Photoshop/IPTC (APP13) segments; other files as they are. */
export async function withoutMetadata(file: Blob): Promise<Blob> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const stripped = stripJpegMetadata(bytes);
  return stripped ? new Blob([stripped], { type: "image/jpeg" }) : file;
}

/** Null when the bytes are not a JPEG that can be walked safely. */
export function stripJpegMetadata(bytes: Uint8Array): Uint8Array<ArrayBuffer> | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  const parts: Uint8Array[] = [bytes.subarray(0, 2)];
  let i = 2;
  while (i + 4 <= bytes.length) {
    if (bytes[i] !== 0xff) return null;
    const marker = bytes[i + 1];
    // Start of scan: the image data follows to the end; copy the rest as it is.
    if (marker === 0xda) {
      parts.push(bytes.subarray(i));
      break;
    }
    const length = (bytes[i + 2] << 8) | bytes[i + 3];
    if (length < 2 || i + 2 + length > bytes.length) return null;
    const drop = marker === 0xe1 || marker === 0xed;
    if (!drop) parts.push(bytes.subarray(i, i + 2 + length));
    i += 2 + length;
  }
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
