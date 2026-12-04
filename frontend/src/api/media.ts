import { authApi, tokenStorage } from "./auth";
import { API_BASE } from "./baseUrl";
import { clientCache } from "@/utils/clientCache";

export interface MediaDestinationLink {
  id: string;
  name: string;
  slug: string;
}

export interface MediaVariantInfo {
  url: string;
  width: number;
  height: number;
}

export interface MediaVariantsMap {
  thumbnail?: MediaVariantInfo;
  medium?: MediaVariantInfo;
  viewer?: MediaVariantInfo;
}

export interface MediaAsset {
  id: string;
  destinationId?: string | null;
  destinationName?: string | null;
  destinationSlug?: string | null;
  destinations?: MediaDestinationLink[];
  destinationNames?: string[];
  category: string;
  categories?: string[];
  inGallery?: boolean;
  galleryItemId?: string | null;
  gallerySortOrder?: number | null;
  galleryCustomTitle?: string | null;
  galleryCaption?: string | null;
  label: string | null;
  altText: string | null;
  storageBucket: string | null;
  storageKey: string | null;
  externalUrl: string | null;
  url: string;
  thumbnailUrl?: string;
  mediumUrl?: string;
  viewerUrl?: string;
  placeholder?: string | null;
  variants?: MediaVariantsMap | null;
  mimeType: string | null;
  fileSizeBytes: number | null;
  width: number | null;
  height: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface MediaListParams {
  category?: string;
  destinationId?: string;
  search?: string;
  page?: number;
  limit?: number;
}

export interface MediaReferenceInfo {
  totalReferences: number;
  references: {
    entityType: "destination" | "trip" | "trip_instance" | "review" | "homepage_slide" | "gallery";
    entityId: string;
    entityName?: string;
    relationship: "cover" | "gallery" | "slide" | "review";
  }[];
}

async function authFetch(url: string, options: RequestInit = {}): Promise<Response> {
  const headers = new Headers(options.headers || {});
  let accessToken = tokenStorage.getAccessToken();

  if (accessToken) {
    headers.set("Authorization", `Bearer ${accessToken}`);
  }

  let res = await fetch(url, { ...options, headers });

  if (res.status === 401) {
    const refreshToken = tokenStorage.getRefreshToken();
    if (refreshToken) {
      try {
        const tokens = await authApi.refresh(refreshToken);
        headers.set("Authorization", `Bearer ${tokens.accessToken}`);
        res = await fetch(url, { ...options, headers });
      } catch {
        // Refresh failed, proceed with original response
      }
    }
  }

  return res;
}

export const mediaApi = {
  async list(params?: MediaListParams): Promise<{ media: MediaAsset[]; total: number }> {
    const query = new URLSearchParams();
    if (params?.category && params.category !== "all") query.set("category", params.category);
    if (params?.destinationId && params.destinationId !== "all") query.set("destinationId", params.destinationId);
    if (params?.search) query.set("search", params.search);
    if (params?.page) query.set("page", String(params.page));
    if (params?.limit) query.set("limit", String(params.limit));

    const qs = query.toString();
    const url = `${API_BASE}/api/v1/media${qs ? `?${qs}` : ""}`;

    const res = await authFetch(url, {
      method: "GET",
      headers: { "Content-Type": "application/json" }
    });

    const body = await res.json();
    if (!res.ok) {
      throw new Error(body?.error?.message || "Failed to load media assets");
    }

    return {
      media: Array.isArray(body.data) ? (body.data as MediaAsset[]) : [],
      total: body.total || 0
    };
  },

  async getOne(id: string): Promise<MediaAsset> {
    const url = `${API_BASE}/api/v1/media/${encodeURIComponent(id)}`;
    const res = await authFetch(url, {
      method: "GET",
      headers: { "Content-Type": "application/json" }
    });

    const body = await res.json();
    if (!res.ok) {
      throw new Error(body?.error?.message || "Media asset not found");
    }

    return body.data as MediaAsset;
  },

  async upload(
    file: File,
    options?: {
      category?: string;
      destinationId?: string;
      destinationSlug?: string;
      isReview?: boolean;
      label?: string;
      altText?: string;
      showInGallery?: boolean;
    }
  ): Promise<MediaAsset> {
    const url = `${API_BASE}/api/v1/media/upload`;
    const formData = new FormData();
    formData.append("file", file);
    if (options?.category) formData.append("category", options.category);
    if (options?.destinationId) formData.append("destinationId", options.destinationId);
    if (options?.destinationSlug) formData.append("destinationSlug", options.destinationSlug);
    if (options?.isReview) formData.append("isReview", "true");
    if (options?.label) formData.append("label", options.label);
    if (options?.altText) formData.append("altText", options.altText);
    if (options?.showInGallery) formData.append("showInGallery", "true");

    // Note: Do not set Content-Type header when sending FormData, let browser set boundary
    const headers = new Headers();
    const accessToken = tokenStorage.getAccessToken();
    if (accessToken) {
      headers.set("Authorization", `Bearer ${accessToken}`);
    }

    let res = await fetch(url, {
      method: "POST",
      headers,
      body: formData
    });

    if (res.status === 401) {
      const refreshToken = tokenStorage.getRefreshToken();
      if (refreshToken) {
        try {
          const tokens = await authApi.refresh(refreshToken);
          headers.set("Authorization", `Bearer ${tokens.accessToken}`);
          res = await fetch(url, { method: "POST", headers, body: formData });
        } catch {
          // ignore
        }
      }
    }

    const rawText = await res.text();
    let body: any = null;
    try {
      body = rawText ? JSON.parse(rawText) : null;
    } catch {
      body = null;
    }

    if (!res.ok) {
      if (body?.error?.message) {
        throw new Error(body.error.message);
      }
      if (res.status === 413) {
        throw new Error(`"${file.name}" exceeds the server upload size limit (max 10MB).`);
      }
      if (res.status === 401 || res.status === 403) {
        throw new Error("Your admin session expired or lacks permission. Please sign in again.");
      }
      if (res.status >= 500) {
        throw new Error(`Server error (${res.status}) while uploading "${file.name}". Please try again.`);
      }
      throw new Error(`Failed to upload "${file.name}" (HTTP ${res.status}).`);
    }

    if (!body?.data) {
      throw new Error(`Unexpected response from server while uploading "${file.name}".`);
    }

    if (options?.showInGallery) {
      clientCache.invalidate("gallery:public");
    }

    return body.data as MediaAsset;
  },

  async uploadBatch(
    files: File[],
    options?: {
      category?: string;
      destinationId?: string;
      destinationSlug?: string;
      isReview?: boolean;
      label?: string;
      labels?: string[];
      altText?: string;
      showInGallery?: boolean;
    },
    onProgress?: (completed: number, total: number) => void,
    onErrors?: (errors: { file: File; message: string }[]) => void
  ): Promise<MediaAsset[]> {
    if (!files.length) return [];
    const results: MediaAsset[] = new Array(files.length);
    const errors: { file: File; message: string }[] = [];
    let completed = 0;
    const concurrency = Math.min(3, files.length);
    let currentIndex = 0;

    const worker = async () => {
      while (currentIndex < files.length) {
        const index = currentIndex++;
        const file = files[index];
        try {
          const itemLabel = options?.labels?.[index]?.trim() || (options?.label ? `${options.label} (${index + 1})` : file.name.replace(/\.[^/.]+$/, ""));
          const asset = await this.upload(file, {
            ...options,
            label: itemLabel
          });
          results[index] = asset;
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : `Failed to upload "${file.name}"`;
          errors.push({ file, message: msg.includes(file.name) ? msg : `"${file.name}": ${msg}` });
        } finally {
          completed++;
          onProgress?.(completed, files.length);
        }
      }
    };

    const workers = Array.from({ length: concurrency }, () => worker());
    await Promise.all(workers);

    if (errors.length > 0) {
      if (onErrors) {
        onErrors(errors);
      } else if (errors.length === files.length) {
        throw new Error(errors.map((e) => e.message).join(" | "));
      }
    }

    return results.filter(Boolean);
  },

  async createExternal(params: {
    url: string;
    destinationId?: string;
    label?: string;
    altText?: string;
    category?: string;
    showInGallery?: boolean;
  }): Promise<MediaAsset> {
    const url = `${API_BASE}/api/v1/media/external`;
    const res = await authFetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params)
    });

    const body = await res.json();
    if (!res.ok) {
      throw new Error(body?.error?.message || "Failed to save external image");
    }

    if (params.showInGallery) {
      clientCache.invalidate("gallery:public");
    }

    return body.data as MediaAsset;
  },

  async delete(id: string, options?: { force?: boolean }): Promise<{ success: boolean; id: string }> {
    const url = `${API_BASE}/api/v1/media/${encodeURIComponent(id)}${options?.force ? "?force=true" : ""}`;
    const res = await authFetch(url, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" }
    });

    const body = await res.json();
    if (!res.ok) {
      throw new Error(body?.error?.message || "Failed to delete media asset");
    }

    clientCache.invalidate("gallery:public");
    return body.data;
  },

  async getReferences(id: string): Promise<MediaReferenceInfo> {
    const url = `${API_BASE}/api/v1/media/${encodeURIComponent(id)}/references`;
    const res = await authFetch(url, {
      method: "GET",
      headers: { "Content-Type": "application/json" }
    });

    const body = await res.json();
    if (!res.ok) {
      throw new Error(body?.error?.message || "Failed to fetch media references");
    }

    return body.data as MediaReferenceInfo;
  }
};
