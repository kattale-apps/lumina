import { describe, expect, test } from "vitest";
import { stripJpegMetadata } from "./shrinkImage";

const seg = (marker: number, body: number[]) => [0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 0xff, ...body];

describe("stripJpegMetadata", () => {
  test("drops EXIF (APP1) and IPTC (APP13) segments and keeps the image", () => {
    const exif = seg(0xe1, [0x45, 0x78, 0x69, 0x66, 0, 0, 1, 2, 3]);
    const jfif = seg(0xe0, [0x4a, 0x46, 0x49, 0x46, 0]);
    const iptc = seg(0xed, [9, 9, 9]);
    const table = seg(0xdb, [1, 2, 3, 4]);
    const scan = [0xff, 0xda, 0, 4, 7, 7, 0x11, 0x22, 0xff, 0xd9];
    const jpeg = new Uint8Array([0xff, 0xd8, ...jfif, ...exif, ...iptc, ...table, ...scan]);
    expect(Array.from(stripJpegMetadata(jpeg)!)).toEqual([0xff, 0xd8, ...jfif, ...table, ...scan]);
  });

  test("leaves anything that is not a well-formed JPEG alone", () => {
    expect(stripJpegMetadata(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBeNull();
    expect(stripJpegMetadata(new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff]))).toBeNull();
  });
});
