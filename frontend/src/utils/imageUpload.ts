export const MAX_IMAGE_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10MB
export const MAX_IMAGE_FILE_SIZE_LABEL = "10MB";

export const SUPPORTED_IMAGE_FORMATS_LABEL =
  "JPG, PNG, WebP, GIF, AVIF, HEIC/HEVC, or TIFF";

export const ACCEPTED_IMAGE_INPUT =
  "image/jpeg,image/png,image/webp,image/gif,image/avif,image/heic,image/heif,image/tiff,.jpg,.jpeg,.jfif,.png,.webp,.gif,.avif,.heic,.heif,.hif,.tif,.tiff";

const ALLOWED_IMAGE_EXTENSIONS = new Set([
  "jpg",
  "jpeg",
  "jfif",
  "pjpeg",
  "png",
  "webp",
  "gif",
  "avif",
  "heic",
  "heif",
  "hif",
  "tif",
  "tiff"
]);

const ALLOWED_IMAGE_MIME_TYPES = new Set([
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

function getFileExtension(filename: string): string {
  const parts = filename.toLowerCase().split(".");
  return parts.length > 1 ? parts.pop() || "" : "";
}

function formatFileSizeMb(bytes: number): string {
  return (bytes / (1024 * 1024)).toFixed(2);
}

/**
 * Validates a single file before upload and returns a clear user-facing warning
 * if it cannot be uploaded, or null if it is eligible to upload.
 */
export function validateImageFileForUpload(file: File): string | null {
  const name = file.name || "Selected file";
  const mime = (file.type || "").toLowerCase().trim();
  const ext = getFileExtension(name);

  if (file.size === 0) {
    return `"${name}" is empty (0 bytes) and cannot be uploaded.`;
  }

  if (file.size > MAX_IMAGE_FILE_SIZE_BYTES) {
    return `"${name}" is ${formatFileSizeMb(file.size)} MB, which exceeds the ${MAX_IMAGE_FILE_SIZE_LABEL} upload limit. Please compress or resize the image.`;
  }

  if (mime === "image/svg+xml" || ext === "svg") {
    return `"${name}" is an SVG file, which is not allowed. Please upload ${SUPPORTED_IMAGE_FORMATS_LABEL}.`;
  }

  const isGenericOrEmptyMime = !mime || mime === "application/octet-stream";

  // Reject clear non-image MIME types (PDF, video, text, etc.)
  if (!isGenericOrEmptyMime && !ALLOWED_IMAGE_MIME_TYPES.has(mime)) {
    if (mime.startsWith("image/")) {
      return `"${name}" (${mime}) is not a supported image format. Supported formats: ${SUPPORTED_IMAGE_FORMATS_LABEL}.`;
    }
    return `"${name}" (${mime}) is not an image file. Supported formats: ${SUPPORTED_IMAGE_FORMATS_LABEL}.`;
  }

  // If the file has an extension, verify it is a supported image extension
  // (unless the browser already confirmed an allowed image MIME type).
  if (ext && !ALLOWED_IMAGE_EXTENSIONS.has(ext) && !ALLOWED_IMAGE_MIME_TYPES.has(mime)) {
    return `"${name}" has an unsupported file extension ".${ext}". Supported formats: ${SUPPORTED_IMAGE_FORMATS_LABEL}.`;
  }

  // Note: Files with empty/generic MIME and no extension (common on some mobile pickers)
  // are allowed through so the server can inspect actual file magic bytes.
  return null;
}

export function validateImageBatchForUpload(fileList: FileList | File[]): {
  validFiles: File[];
  warnings: string[];
} {
  const validFiles: File[] = [];
  const warnings: string[] = [];

  for (const file of Array.from(fileList)) {
    const warning = validateImageFileForUpload(file);
    if (warning) {
      warnings.push(warning);
    } else {
      validFiles.push(file);
    }
  }

  return { validFiles, warnings };
}
