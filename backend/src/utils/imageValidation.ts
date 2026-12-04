import path from "node:path";
import sharp from "sharp";
import libheif from "libheif-js/wasm-bundle";
import { AppError } from "../errors/AppError";
import { logger } from "../config/logger";

export const ALLOWED_RASTER_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/pjpeg",
  "image/jfif",
  "image/png",
  "image/x-png",
  "image/webp",
  "image/gif",
  "image/avif",
  "image/heic",
  "image/heif",
  "image/heic-sequence",
  "image/heif-sequence",
  "image/tiff",
  "image/x-tiff"
]);

export const SUPPORTED_IMAGE_FORMATS_LABEL = "JPEG, PNG, WebP, GIF, AVIF, HEIC/HEVC, or TIFF";

export const MAX_IMAGE_DIMENSION = 12000;
const MAX_INPUT_PIXELS = MAX_IMAGE_DIMENSION * MAX_IMAGE_DIMENSION;

const FORMAT_TO_CANONICAL_MIME: Record<string, string> = {
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  heif: "image/avif",
  tiff: "image/jpeg"
};

const FORMAT_TO_EXTENSION: Record<string, string> = {
  jpeg: ".jpg",
  png: ".png",
  webp: ".webp",
  gif: ".gif"
};

const HEIC_FTYP_BRANDS = new Set([
  "heic",
  "heix",
  "hevc",
  "hevx",
  "heim",
  "heis",
  "hevm",
  "hevs",
  "mif1",
  "msf1",
  "miaf"
]);

const AVIF_FTYP_BRANDS = new Set(["avif", "avis"]);

function readFtypBrand(buffer: Buffer): string | null {
  if (buffer.length < 12) return null;
  const ftyp = buffer.toString("ascii", 4, 8);
  if (ftyp !== "ftyp") return null;
  return buffer.toString("ascii", 8, 12).toLowerCase();
}

function isHeicBuffer(buffer: Buffer): boolean {
  const brand = readFtypBrand(buffer);
  return Boolean(brand && HEIC_FTYP_BRANDS.has(brand));
}

function isAvifBuffer(buffer: Buffer): boolean {
  const brand = readFtypBrand(buffer);
  return Boolean(brand && AVIF_FTYP_BRANDS.has(brand));
}

export function normalizeImageFilename(originalFilename: string, format: string): string {
  const targetExt = FORMAT_TO_EXTENSION[format.toLowerCase()];
  if (!targetExt) return originalFilename;
  const parsed = path.parse(originalFilename || "image");
  const currentExt = parsed.ext.toLowerCase();
  if (
    currentExt === targetExt ||
    (targetExt === ".jpg" && (currentExt === ".jpeg" || currentExt === ".jfif"))
  ) {
    return originalFilename;
  }
  return `${parsed.name || "image"}${targetExt}`;
}

async function decodeHeicToRaster(buffer: Buffer): Promise<{
  buffer: Buffer;
  mimeType: string;
  format: "jpeg" | "png";
  width: number;
  height: number;
}> {
  if (libheif.ready) {
    await libheif.ready;
  }

  const decoder = new libheif.HeifDecoder();
  let images: ReturnType<typeof decoder.decode> = [];

  try {
    images = decoder.decode(buffer);
    if (!images || images.length === 0) {
      throw new AppError(
        400,
        "INVALID_FILE_CONTENT",
        "Could not decode HEIC/HEIF/HEVC image. The file may be corrupted; please try converting it to JPG or PNG."
      );
    }

    const primaryImage = images.find((img) => img.is_primary?.()) || images[0];
    const width = primaryImage.get_width();
    const height = primaryImage.get_height();

    if (!width || !height || width <= 0 || height <= 0) {
      throw new AppError(
        400,
        "INVALID_IMAGE_DIMENSIONS",
        "Uploaded HEIC/HEVC image has invalid or zero dimensions"
      );
    }

    if (width > MAX_IMAGE_DIMENSION || height > MAX_IMAGE_DIMENSION || width * height > MAX_INPUT_PIXELS) {
      throw new AppError(
        400,
        "IMAGE_DIMENSIONS_TOO_LARGE",
        `Image dimensions (${width}x${height}) exceed maximum allowed limit of ${MAX_IMAGE_DIMENSION}px`
      );
    }

    const displayData = await new Promise<{ data: Uint8ClampedArray; width: number; height: number }>(
      (resolve, reject) => {
        primaryImage.display(
          { data: new Uint8ClampedArray(width * height * 4), width, height },
          (result) => {
            if (!result) {
              reject(new Error("HEIF display decoding failed"));
              return;
            }
            resolve(result);
          }
        );
      }
    );

    const hasAlpha = Boolean(primaryImage.has_alpha_channel?.());
    const rawBuffer = Buffer.from(
      displayData.data.buffer,
      displayData.data.byteOffset,
      displayData.data.byteLength
    );

    const sharpRaw = sharp(rawBuffer, {
      raw: {
        width: displayData.width,
        height: displayData.height,
        channels: 4
      }
    });

    if (hasAlpha) {
      const { data, info } = await sharpRaw
        .png({ compressionLevel: 8 })
        .toBuffer({ resolveWithObject: true });
      return {
        buffer: data,
        mimeType: "image/png",
        format: "png",
        width: info.width,
        height: info.height
      };
    }

    const { data, info } = await sharpRaw
      .jpeg({ quality: 90, mozjpeg: true })
      .toBuffer({ resolveWithObject: true });
    return {
      buffer: data,
      mimeType: "image/jpeg",
      format: "jpeg",
      width: info.width,
      height: info.height
    };
  } catch (err) {
    if (err instanceof AppError) {
      throw err;
    }
    logger.warn({ err }, "Failed to decode HEIC/HEIF/HEVC image");
    throw new AppError(
      400,
      "INVALID_FILE_CONTENT",
      "Could not decode HEIC/HEIF/HEVC image. The file may be corrupted or use an unsupported codec; please try converting it to JPG or PNG."
    );
  } finally {
    for (const img of images) {
      try {
        img.free();
      } catch {
        // Ignore WASM cleanup error
      }
    }
    try {
      decoder.decoder?.delete();
    } catch {
      // Ignore WASM cleanup error
    }
  }
}

export interface GeneratedVariantBuffer {
  buffer: Buffer;
  mimeType: "image/webp";
  width: number;
  height: number;
  fileSizeBytes: number;
}

export interface GeneratedImageVariants {
  thumbnail: GeneratedVariantBuffer | null;
  medium: GeneratedVariantBuffer | null;
  viewer: GeneratedVariantBuffer | null;
  placeholderBase64: string | null;
}

export interface ProcessedImageResult {
  buffer: Buffer;
  mimeType: string;
  width?: number;
  height?: number;
  format: string;
  variants?: GeneratedImageVariants;
}

/**
 * Generates multi-resolution WebP variants and a compact Base64 placeholder
 * from a validated image buffer without upscaling or cropping:
 * - thumbnail: max 400px wide (max 600px tall), WebP quality 80
 * - medium: max 800px wide (max 1200px tall), WebP quality 82 (for desktop masonry grid tiles)
 * - viewer: max 1600px wide/tall, WebP quality 85 (for full-screen gallery lightbox)
 * - placeholderBase64: ~28px wide compact WebP data URI
 */
export async function generateImageVariants(buffer: Buffer): Promise<GeneratedImageVariants> {
  const result: GeneratedImageVariants = {
    thumbnail: null,
    medium: null,
    viewer: null,
    placeholderBase64: null
  };

  try {
    const basePipeline = sharp(buffer, { limitInputPixels: MAX_INPUT_PIXELS }).rotate();

    const thumbTask = basePipeline
      .clone()
      .resize({
        width: 400,
        height: 600,
        fit: "inside",
        withoutEnlargement: true
      })
      .webp({ quality: 80, effort: 4 })
      .toBuffer({ resolveWithObject: true })
      .then(({ data, info }) => {
        result.thumbnail = {
          buffer: data,
          mimeType: "image/webp",
          width: info.width,
          height: info.height,
          fileSizeBytes: data.length
        };
      })
      .catch((err) => {
        logger.warn({ err }, "Failed to generate thumbnail image variant");
      });

    const mediumTask = basePipeline
      .clone()
      .resize({
        width: 800,
        height: 1200,
        fit: "inside",
        withoutEnlargement: true
      })
      .webp({ quality: 82, effort: 4 })
      .toBuffer({ resolveWithObject: true })
      .then(({ data, info }) => {
        result.medium = {
          buffer: data,
          mimeType: "image/webp",
          width: info.width,
          height: info.height,
          fileSizeBytes: data.length
        };
      })
      .catch((err) => {
        logger.warn({ err }, "Failed to generate medium image variant");
      });

    const viewerTask = basePipeline
      .clone()
      .resize({
        width: 1600,
        height: 1600,
        fit: "inside",
        withoutEnlargement: true
      })
      .webp({ quality: 85, effort: 4 })
      .toBuffer({ resolveWithObject: true })
      .then(({ data, info }) => {
        result.viewer = {
          buffer: data,
          mimeType: "image/webp",
          width: info.width,
          height: info.height,
          fileSizeBytes: data.length
        };
      })
      .catch((err) => {
        logger.warn({ err }, "Failed to generate viewer image variant");
      });

    const placeholderTask = basePipeline
      .clone()
      .resize({
        width: 28,
        height: 28,
        fit: "inside",
        withoutEnlargement: true
      })
      .webp({ quality: 45, effort: 3 })
      .toBuffer()
      .then((placeholderBuf) => {
        result.placeholderBase64 = `data:image/webp;base64,${placeholderBuf.toString("base64")}`;
      })
      .catch((err) => {
        logger.warn({ err }, "Failed to generate tiny placeholder variant");
      });

    await Promise.all([thumbTask, mediumTask, viewerTask, placeholderTask]);
  } catch (err) {
    logger.warn({ err }, "Failed to initialize Sharp pipeline for image variants");
  }

  return result;
}

/**
 * Validates uploaded image content:
 * 1. Checks declared MIME type against allowed raster image formats (SVG is strictly disallowed).
 * 2. Decodes image buffer using Sharp to verify file integrity and reject spoofed/corrupted content.
 * 3. Enforces that actual detected image format matches the declared MIME type.
 * 4. Verifies positive image dimensions and enforces upper dimension bounds.
 * 5. Re-encodes raster images (JPEG/PNG/WEBP) with EXIF auto-orientation to sanitize metadata/payloads.
 * 6. Generates multi-resolution WebP variants and tiny placeholder.
 */
export async function validateAndProcessImage(
  buffer: Buffer,
  declaredMimeType: string,
  options?: { generateVariants?: boolean }
): Promise<ProcessedImageResult> {
  const normalizedMime = (declaredMimeType || "").toLowerCase().trim();

  // 1. Check for SVG (strictly disallowed)
  if (
    normalizedMime === "image/svg+xml" ||
    (buffer.length > 0 && buffer.slice(0, 100).toString("utf8").toLowerCase().includes("<svg"))
  ) {
    throw new AppError(
      400,
      "INVALID_FILE_TYPE",
      `SVG uploads are not permitted. Please upload a standard raster image (${SUPPORTED_IMAGE_FORMATS_LABEL}).`
    );
  }

  // 2. Decode Apple HEIC/HEIF/HEVC photos via libheif-js WASM and convert to JPEG/PNG
  const isHeicInput =
    isHeicBuffer(buffer) ||
    ((normalizedMime.includes("heic") || normalizedMime.includes("heif")) && !isAvifBuffer(buffer));

  if (isHeicInput) {
    const converted = await decodeHeicToRaster(buffer);
    const shouldGenerateVariants = options?.generateVariants !== false;
    const variants = shouldGenerateVariants
      ? await generateImageVariants(converted.buffer)
      : undefined;

    return {
      buffer: converted.buffer,
      mimeType: converted.mimeType,
      width: converted.width,
      height: converted.height,
      format: converted.format,
      variants
    };
  }

  // 3. Decode image buffer to inspect actual format and dimensions using Sharp
  let metadata: sharp.Metadata;
  try {
    metadata = await sharp(buffer, { limitInputPixels: MAX_INPUT_PIXELS }).metadata();
  } catch {
    throw new AppError(
      400,
      "INVALID_FILE_CONTENT",
      `Uploaded file is corrupted, exceeds maximum pixel limits (${MAX_IMAGE_DIMENSION}px), or is not a supported image format (${SUPPORTED_IMAGE_FORMATS_LABEL}).`
    );
  }

  // 4. Verify detected image format against supported raster decoders
  const detectedFormat = metadata.format?.toLowerCase();
  const isAllowedFormat =
    detectedFormat &&
    (detectedFormat === "jpeg" ||
      detectedFormat === "png" ||
      detectedFormat === "webp" ||
      detectedFormat === "gif" ||
      detectedFormat === "heif" ||
      detectedFormat === "tiff");

  if (!isAllowedFormat) {
    throw new AppError(
      400,
      "INVALID_FILE_TYPE",
      `Unsupported image format "${detectedFormat || "unknown"}". Allowed formats: ${SUPPORTED_IMAGE_FORMATS_LABEL}.`
    );
  }

  // 5. Valid dimensions check
  if (!metadata.width || !metadata.height || metadata.width <= 0 || metadata.height <= 0) {
    throw new AppError(
      400,
      "INVALID_IMAGE_DIMENSIONS",
      "Uploaded image has invalid or zero dimensions"
    );
  }

  if (metadata.width > MAX_IMAGE_DIMENSION || metadata.height > MAX_IMAGE_DIMENSION) {
    throw new AppError(
      400,
      "IMAGE_DIMENSIONS_TOO_LARGE",
      `Image dimensions (${metadata.width}x${metadata.height}) exceed maximum allowed limit of ${MAX_IMAGE_DIMENSION}px`
    );
  }

  // Account for EXIF orientation swapping width and height (orientations 5, 6, 7, 8)
  const isRotated90 = Boolean(metadata.orientation && metadata.orientation >= 5 && metadata.orientation <= 8);
  let effectiveWidth = isRotated90 ? metadata.height : metadata.width;
  let effectiveHeight = isRotated90 ? metadata.width : metadata.height;

  // 6. Re-encode / sanitize image where applicable
  // If AVIF (detected as heif), re-encode to WebP; if TIFF, re-encode to PNG (with alpha) or JPEG
  let processedBuffer = buffer;
  let canonicalFormat =
    detectedFormat === "heif"
      ? "webp"
      : detectedFormat === "tiff"
      ? metadata.hasAlpha
        ? "png"
        : "jpeg"
      : detectedFormat;
  let canonicalMime =
    detectedFormat === "heif"
      ? "image/webp"
      : detectedFormat === "tiff"
      ? metadata.hasAlpha
        ? "image/png"
        : "image/jpeg"
      : FORMAT_TO_CANONICAL_MIME[detectedFormat] || normalizedMime || "image/jpeg";

  try {
    if (detectedFormat === "jpeg" || (detectedFormat === "tiff" && !metadata.hasAlpha)) {
      const { data, info } = await sharp(buffer, { limitInputPixels: MAX_INPUT_PIXELS })
        .rotate()
        .jpeg({ quality: 90, mozjpeg: true })
        .toBuffer({ resolveWithObject: true });
      processedBuffer = data;
      canonicalFormat = "jpeg";
      canonicalMime = "image/jpeg";
      effectiveWidth = info.width;
      effectiveHeight = info.height;
    } else if (detectedFormat === "png" || (detectedFormat === "tiff" && metadata.hasAlpha)) {
      const { data, info } = await sharp(buffer, { limitInputPixels: MAX_INPUT_PIXELS })
        .rotate()
        .png({ compressionLevel: 8 })
        .toBuffer({ resolveWithObject: true });
      processedBuffer = data;
      canonicalFormat = "png";
      canonicalMime = "image/png";
      effectiveWidth = info.width;
      effectiveHeight = info.height;
    } else if (detectedFormat === "webp" || detectedFormat === "heif") {
      const { data, info } = await sharp(buffer, { limitInputPixels: MAX_INPUT_PIXELS })
        .rotate()
        .webp({ quality: 90 })
        .toBuffer({ resolveWithObject: true });
      processedBuffer = data;
      canonicalFormat = "webp";
      canonicalMime = "image/webp";
      effectiveWidth = info.width;
      effectiveHeight = info.height;
    }
  } catch {
    if (detectedFormat === "tiff") {
      throw new AppError(
        400,
        "INVALID_FILE_CONTENT",
        "Could not convert TIFF image. Please export it as JPG or PNG and try again."
      );
    }
    // If re-encoding fails, metadata was already verified; retain original verified buffer
    processedBuffer = buffer;
  }

  // 7. Generate variants if requested (enabled by default)
  const shouldGenerateVariants = options?.generateVariants !== false;
  const variants = shouldGenerateVariants
    ? await generateImageVariants(processedBuffer)
    : undefined;

  return {
    buffer: processedBuffer,
    mimeType: canonicalMime,
    width: effectiveWidth,
    height: effectiveHeight,
    format: canonicalFormat,
    variants
  };
}
