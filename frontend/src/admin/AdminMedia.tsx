import { useState, useEffect, useRef, useMemo } from "react";
import { createPortal } from "react-dom";
import { mediaApi, type MediaAsset, type MediaReferenceInfo } from "@/api/media";
import { galleryApi } from "@/api/gallery";
import { useApp } from "@/context/AppContext";
import { ACCEPTED_IMAGE_INPUT, validateImageBatchForUpload } from "@/utils/imageUpload";

const CATEGORY_TABS: { id: string; label: string }[] = [
  { id: "all", label: "All Media" },
  { id: "gallery", label: "Public Gallery" },
  { id: "destinations", label: "Destinations" },
  { id: "trips", label: "Trips" },
  { id: "reviews", label: "Reviews" },
  { id: "homepage", label: "Homepage" },
  { id: "general", label: "General" }
];

function isSafeHttpUrl(url?: string | null): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

interface UploadModalProps {
  onClose: () => void;
  onUploaded: (asset?: MediaAsset | MediaAsset[]) => void;
  initialDestinationId?: string;
  defaultInGallery?: boolean;
}

function SimpleUploadModal({ onClose, onUploaded, initialDestinationId, defaultInGallery = false }: UploadModalProps) {
  const { showToast, destinations } = useApp();
  const [tab, setTab] = useState<"file" | "url">("file");

  // Destination context
  const [selectedDestId, setSelectedDestId] = useState(
    initialDestinationId && initialDestinationId !== "all" ? initialDestinationId : ""
  );

  // File upload state (Multiple files supported)
  const [files, setFiles] = useState<File[]>([]);
  const [previews, setPreviews] = useState<string[]>([]);
  const [fileTitles, setFileTitles] = useState<string[]>([]);
  const [label, setLabel] = useState("");
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{ completed: number; total: number } | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadWarnings, setUploadWarnings] = useState<string[]>([]);
  const [showInGallery, setShowInGallery] = useState(defaultInGallery);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // URL state
  const [url, setUrl] = useState("");

  const addFiles = (newFiles: FileList | File[]) => {
    setUploadWarnings([]);
    const { validFiles: valid, warnings } = validateImageBatchForUpload(newFiles);
    if (warnings.length > 0) {
      setUploadWarnings(warnings);
      showToast(warnings.join(" "), "error");
    }
    if (valid.length === 0) return;
    setFiles((prev) => [...prev, ...valid]);
    const newPreviews = valid.map((f) => URL.createObjectURL(f));
    setPreviews((prev) => [...prev, ...newPreviews]);
    const newTitles = valid.map((f) => f.name.replace(/\.[^/.]+$/, ""));
    setFileTitles((prev) => [...prev, ...newTitles]);
  };

  const removeFileAtIndex = (idx: number) => {
    setFiles((prev) => prev.filter((_, i) => i !== idx));
    setPreviews((prev) => prev.filter((_, i) => i !== idx));
    setFileTitles((prev) => prev.filter((_, i) => i !== idx));
  };

  const updateFileTitle = (idx: number, newTitle: string) => {
    setFileTitles((prev) => {
      const next = [...prev];
      next[idx] = newTitle;
      return next;
    });
  };

  const handleApplyLabelToAll = () => {
    if (!label.trim() || files.length === 0) return;
    setFileTitles(files.map((_, i) => (files.length > 1 ? `${label.trim()} (${i + 1})` : label.trim())));
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      addFiles(e.target.files);
    }
    e.target.value = "";
  };

  const handleFileUpload = async (e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (files.length === 0) return;
    setUploadWarnings([]);
    setIsUploading(true);
    setUploadProgress({ completed: 0, total: files.length });

    try {
      const destObj = destinations.find((d) => d.id === selectedDestId);
      const category = destObj ? "destinations" : "general";
      const serverErrors: string[] = [];

      const uploadedAssets = await mediaApi.uploadBatch(
        files,
        {
          category,
          destinationId: destObj?.id,
          destinationSlug: destObj?.slug,
          labels: fileTitles,
          label: label.trim() || undefined,
          showInGallery
        },
        (completed, total) => {
          setUploadProgress({ completed, total });
        },
        (errs) => {
          for (const err of errs) {
            serverErrors.push(err.message);
          }
        }
      );

      if (uploadedAssets.length > 0) {
        showToast(`Uploaded ${uploadedAssets.length} image${uploadedAssets.length > 1 ? "s" : ""} to storage successfully.`, "success");
        onUploaded(uploadedAssets);
      }

      if (serverErrors.length > 0) {
        setUploadWarnings(serverErrors);
        showToast(serverErrors.join(" "), "error");
      } else {
        onClose();
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to upload file";
      setUploadWarnings([msg]);
      showToast(msg, "error");
    } finally {
      setIsUploading(false);
      setUploadProgress(null);
    }
  };

  const handleUrlUpload = async (e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (!url.trim()) return;
    setIsUploading(true);
    try {
      const destObj = destinations.find((d) => d.id === selectedDestId);
      const asset = await mediaApi.createExternal({
        url: url.trim(),
        destinationId: destObj?.id,
        label: label.trim() || undefined,
        category: destObj ? "destinations" : "general",
        showInGallery
      });
      showToast("External image registered successfully.", "success");
      onUploaded(asset);
      onClose();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to register image URL";
      showToast(msg, "error");
    } finally {
      setIsUploading(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center p-4"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <div className="absolute inset-0 bg-black/60 backdrop-blur-xs" />
      <div
        className="relative bg-white rounded-2xl shadow-2xl w-full max-w-lg z-10 flex flex-col overflow-hidden max-h-[90vh] border border-[#e2e8f0]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-[#0f2922] px-6 py-4 flex items-center justify-between shrink-0">
          <div>
            <div className="text-[#e8622a] text-[10px] uppercase tracking-widest font-bold">
              MEDIA STORAGE
            </div>
            <h3 className="text-lg font-bold text-white" style={{ fontFamily: "var(--font-serif, serif)" }}>
              Upload Images to Library
            </h3>
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onClose();
            }}
            className="text-white/70 hover:text-white transition p-1 cursor-pointer"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Tab switch */}
        <div className="flex border-b border-[#e2e8f0] bg-[#f7f8f5]">
          <button
            type="button"
            onClick={() => setTab("file")}
            className={`flex-1 py-2.5 text-xs font-semibold border-b-2 -mb-px transition cursor-pointer ${
              tab === "file" ? "border-[#e8622a] text-[#0f2922] bg-white" : "border-transparent text-[#718096]"
            }`}
          >
            Upload Files from Device
          </button>
          <button
            type="button"
            onClick={() => setTab("url")}
            className={`flex-1 py-2.5 text-xs font-semibold border-b-2 -mb-px transition cursor-pointer ${
              tab === "url" ? "border-[#e8622a] text-[#0f2922] bg-white" : "border-transparent text-[#718096]"
            }`}
          >
            Register External URL
          </button>
        </div>

        <div className="p-6 space-y-4 overflow-y-auto">
          {/* Destination assignment (optional & simple) */}
          <div>
            <label className="block text-xs uppercase tracking-wider font-semibold text-[#0f2922] mb-1">
              Associate with Destination (optional)
            </label>
            <select
              value={selectedDestId}
              onChange={(e) => setSelectedDestId(e.target.value)}
              className="w-full border border-[#e2e8f0] rounded-lg px-3 py-2 text-xs bg-white text-[#0f2922] focus:outline-none focus:border-[#0f2922] cursor-pointer"
            >
              <option value="">None / General Library</option>
              {destinations.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
            <p className="text-[11px] text-[#718096] mt-1">
              Selected destination will be assigned to all photos in this upload batch.
            </p>
          </div>

          {tab === "file" ? (
            <div className="space-y-3">
              {uploadWarnings.length > 0 && (
                <div className="bg-red-50 border border-red-200 rounded-lg px-3 py-2 text-xs text-red-700 flex items-start justify-between gap-2">
                  <ul className="list-disc list-inside space-y-0.5">
                    {uploadWarnings.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                  <button
                    type="button"
                    onClick={() => setUploadWarnings([])}
                    className="text-red-500 hover:text-red-700 font-bold shrink-0 cursor-pointer"
                    aria-label="Dismiss warnings"
                  >
                    ✕
                  </button>
                </div>
              )}
              <label className="block text-xs uppercase tracking-wider font-semibold text-[#0f2922]">
                Image Files <span className="text-red-500">*</span>
              </label>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept={ACCEPTED_IMAGE_INPUT}
                onChange={handleFileChange}
                className="hidden"
              />

              {/* Multi-preview Grid with Individual Title Editing */}
              {previews.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs text-[#718096]">
                    <span>
                      {files.length} file{files.length > 1 ? "s" : ""} selected (you can customize each title below)
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setFiles([]);
                        setPreviews([]);
                        setFileTitles([]);
                      }}
                      className="text-rose-600 hover:underline font-semibold cursor-pointer"
                    >
                      Clear all
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 max-h-52 overflow-y-auto p-2 border border-[#e2e8f0] rounded-xl bg-[#fafbfa]">
                    {previews.map((p, idx) => (
                      <div key={idx} className="relative rounded-lg overflow-hidden border border-[#cbd5e1] bg-white p-1.5 flex flex-col justify-between group shadow-2xs">
                        <div className="relative aspect-video rounded overflow-hidden bg-gray-100">
                          <img src={p} alt={`Preview ${idx + 1}`} className="w-full h-full object-cover" />
                          <button
                            type="button"
                            onClick={() => removeFileAtIndex(idx)}
                            className="absolute top-1 right-1 bg-black/70 hover:bg-rose-600 text-white rounded-full p-0.5 shadow transition cursor-pointer"
                            title="Remove file"
                          >
                            <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M6 18L18 6M6 6l12 12" />
                            </svg>
                          </button>
                        </div>
                        <input
                          type="text"
                          value={fileTitles[idx] || ""}
                          onChange={(e) => updateFileTitle(idx, e.target.value)}
                          placeholder="Image title..."
                          className="mt-1.5 w-full text-[10px] px-1.5 py-0.5 border border-[#e2e8f0] rounded focus:outline-none focus:border-[#0f2922] text-[#0f2922]"
                          title="Custom title for this specific image"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                    addFiles(e.dataTransfer.files);
                  }
                }}
                onClick={() => fileInputRef.current?.click()}
                className={`border-2 border-dashed rounded-xl p-4 flex flex-col items-center justify-center cursor-pointer transition ${
                  isDragging
                    ? "border-[#e8622a] bg-[#fffaf8]"
                    : "border-[#cbd5e1] hover:border-[#0f2922] bg-[#f7f8f5]"
                }`}
              >
                <div className="w-10 h-10 rounded-full bg-[#f0f9f4] text-[#0f2922] flex items-center justify-center mb-1.5">
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                  </svg>
                </div>
                <p className="text-xs font-semibold text-[#0f2922]">Click or drop multiple images here</p>
                <p className="text-[10px] text-[#718096] mt-0.5">JPG, PNG, WebP, GIF, AVIF, HEIC/HEVC, or TIFF up to 10MB each</p>
              </div>
            </div>
          ) : (
            <div>
              <label className="block text-xs uppercase tracking-wider font-semibold text-[#0f2922] mb-1">
                Image URL <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://example.com/image.jpg"
                className="w-full border border-[#e2e8f0] rounded-lg px-3 py-2 text-xs text-[#0f2922] focus:outline-none focus:border-[#0f2922]"
              />
            </div>
          )}

          {/* Optional Common Title */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs uppercase tracking-wider font-semibold text-[#0f2922]">
                {files.length > 1 ? "Common Title / Base Prefix (optional)" : "Asset Name / Label (optional)"}
              </label>
              {files.length > 1 && label.trim() && (
                <button
                  type="button"
                  onClick={handleApplyLabelToAll}
                  className="text-[11px] text-[#e8622a] hover:underline font-semibold cursor-pointer"
                >
                  Apply to all files
                </button>
              )}
            </div>
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder={files.length > 1 ? "e.g. Kedarnath Valley View (auto-numbers 1, 2, ...)" : "e.g. Kedarnath Temple Valley Sunrise"}
              className="w-full border border-[#e2e8f0] rounded-lg px-3 py-2 text-xs text-[#0f2922] focus:outline-none focus:border-[#0f2922]"
            />
            <p className="text-[11px] text-[#718096] mt-1">
              {files.length > 1
                ? "Applies this base title to all photos, or edit individual titles in the list above. Leave blank to keep original filenames."
                : "Leave blank to automatically use the file name."}
            </p>
          </div>

          {/* Public Gallery toggle checkbox */}
          <div className="flex items-center gap-2.5 bg-[#f0f9f4] p-3 rounded-xl border border-[#bbf7d0]">
            <input
              type="checkbox"
              id="upload-show-in-gallery"
              checked={showInGallery}
              onChange={(e) => setShowInGallery(e.target.checked)}
              className="rounded text-[#e8622a] focus:ring-[#e8622a] h-4 w-4 cursor-pointer"
            />
            <label htmlFor="upload-show-in-gallery" className="text-xs text-[#0f2922] font-semibold cursor-pointer select-none">
              Include in Public Gallery (shows on website's /gallery page)
            </label>
          </div>

          {/* Upload Progress */}
          {/* Upload progress */}
          {isUploading && uploadProgress && (
            <div className="p-3.5 bg-[#f0f9f4] border border-[#bbf7d0] rounded-xl space-y-2 text-xs text-[#0f2922]">
              <div className="flex items-center justify-between font-semibold">
                <div className="flex items-center gap-2">
                  <svg className="animate-spin h-4 w-4 text-[#e8622a] shrink-0" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                  </svg>
                  <span>Uploading & processing {uploadProgress.completed} of {uploadProgress.total} images...</span>
                </div>
                <span className="text-[#e8622a] font-bold">
                  {Math.round((uploadProgress.completed / uploadProgress.total) * 100)}%
                </span>
              </div>
              <div className="w-full bg-[#dcfce7] h-2 rounded-full overflow-hidden">
                <div
                  className="bg-[#38d39f] h-full transition-all duration-300 ease-out rounded-full"
                  style={{ width: `${Math.round((uploadProgress.completed / uploadProgress.total) * 100)}%` }}
                />
              </div>
              <p className="text-[10px] text-[#718096]">
                Generating 4 multi-resolution WebP variants and saving to cloud storage.
              </p>
            </div>
          )}

          <div className="flex gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isUploading}
              className="flex-1 border border-[#e2e8f0] text-[#4a5568] text-xs font-semibold py-2.5 rounded-lg hover:bg-[#f7f8f5] transition cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={tab === "file" ? handleFileUpload : handleUrlUpload}
              disabled={tab === "file" ? files.length === 0 || isUploading : !url.trim() || isUploading}
              className="flex-1 bg-[#e8622a] hover:bg-[#d4541f] disabled:opacity-50 text-white text-xs font-semibold py-2.5 rounded-lg transition cursor-pointer flex items-center justify-center gap-1.5 shadow-xs"
            >
              {isUploading
                ? "Uploading..."
                : tab === "file" && files.length > 1
                ? `Save ${files.length} Images`
                : "Save Image"}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

interface AddToGalleryModalProps {
  onClose: () => void;
  onAdded: () => void;
}

function AddToGalleryModal({ onClose, onAdded }: AddToGalleryModalProps) {
  const { showToast, destinations } = useApp();
  const [modalTab, setModalTab] = useState<"library" | "upload">("library");

  // Library Tab State (Multiple selection enabled)
  const [items, setItems] = useState<MediaAsset[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [destSelect, setDestSelect] = useState("all");
  const [selectedMediaIds, setSelectedMediaIds] = useState<Set<string>>(new Set());
  const [isAddingBatch, setIsAddingBatch] = useState(false);
  const [addProgress, setAddProgress] = useState<{ completed: number; total: number } | null>(null);

  // Upload Tab State (Multiple file uploads enabled)
  const [uploadType, setUploadType] = useState<"file" | "url">("file");
  const [uploadFiles, setUploadFiles] = useState<File[]>([]);
  const [uploadFileTitles, setUploadFileTitles] = useState<string[]>([]);
  const [previews, setPreviews] = useState<string[]>([]);
  const [externalUrl, setExternalUrl] = useState("");
  const [titleInput, setTitleInput] = useState("");
  const [selectedDestId, setSelectedDestId] = useState("");
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{ completed: number; total: number } | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadWarnings, setUploadWarnings] = useState<string[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;
    if (modalTab === "library") {
      setLoading(true);
      mediaApi
        .list({
          search: searchQuery.trim() || undefined,
          destinationId: destSelect !== "all" ? destSelect : undefined,
          limit: 100
        })
        .then((res) => {
          if (active) {
            setItems((res.media || []).filter((m) => !m.inGallery));
          }
        })
        .catch(() => {
          if (active) showToast("Failed to load library items", "error");
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }
    return () => {
      active = false;
    };
  }, [modalTab, searchQuery, destSelect]);

  const toggleSelectAsset = (id: string) => {
    setSelectedMediaIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const selectAllVisible = () => {
    setSelectedMediaIds(new Set(items.map((m) => m.id)));
  };

  const deselectAll = () => {
    setSelectedMediaIds(new Set());
  };

  const handleAddSelectedFromLibrary = async () => {
    if (selectedMediaIds.size === 0) return;
    setIsAddingBatch(true);
    setAddProgress({ completed: 0, total: selectedMediaIds.size });

    try {
      const idsArray = Array.from(selectedMediaIds);
      await galleryApi.addBatch(idsArray, (completed, total) => {
        setAddProgress({ completed, total });
      });
      showToast(`Added ${idsArray.length} image${idsArray.length > 1 ? "s" : ""} to Public Gallery!`, "success");
      onAdded();
      onClose();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to add items to gallery";
      showToast(msg, "error");
    } finally {
      setIsAddingBatch(false);
      setAddProgress(null);
    }
  };

  const addUploadFiles = (newFiles: FileList | File[]) => {
    setUploadWarnings([]);
    const { validFiles: valid, warnings } = validateImageBatchForUpload(newFiles);
    if (warnings.length > 0) {
      setUploadWarnings(warnings);
      showToast(warnings.join(" "), "error");
    }
    if (valid.length === 0) {
      return;
    }
    setUploadFiles((prev) => [...prev, ...valid]);
    const newPreviews = valid.map((f) => URL.createObjectURL(f));
    setPreviews((prev) => [...prev, ...newPreviews]);
    const newTitles = valid.map((f) => f.name.replace(/\.[^/.]+$/, ""));
    setUploadFileTitles((prev) => [...prev, ...newTitles]);
  };

  const removeUploadFileAtIndex = (idx: number) => {
    setUploadFiles((prev) => prev.filter((_, i) => i !== idx));
    setPreviews((prev) => prev.filter((_, i) => i !== idx));
    setUploadFileTitles((prev) => prev.filter((_, i) => i !== idx));
  };

  const updateUploadFileTitle = (idx: number, newTitle: string) => {
    setUploadFileTitles((prev) => {
      const next = [...prev];
      next[idx] = newTitle;
      return next;
    });
  };

  const handleApplyTitleToAll = () => {
    if (!titleInput.trim() || uploadFiles.length === 0) return;
    setUploadFileTitles(uploadFiles.map((_, i) => (uploadFiles.length > 1 ? `${titleInput.trim()} (${i + 1})` : titleInput.trim())));
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setUploadWarnings([]);
    setIsUploading(true);
    try {
      const destObj = destinations.find((d) => d.id === selectedDestId);
      if (uploadType === "file") {
        if (uploadFiles.length === 0) {
          showToast("Please choose image files to upload", "error");
          setIsUploading(false);
          return;
        }

        setUploadProgress({ completed: 0, total: uploadFiles.length });
        const serverErrors: string[] = [];
        const uploadedAssets = await mediaApi.uploadBatch(
          uploadFiles,
          {
            category: destObj ? "destinations" : "general",
            destinationId: destObj?.id,
            destinationSlug: destObj?.slug,
            labels: uploadFileTitles,
            label: titleInput.trim() || undefined,
            showInGallery: true
          },
          (completed, total) => {
            setUploadProgress({ completed, total });
          },
          (errs) => {
            for (const err of errs) {
              serverErrors.push(err.message);
            }
          }
        );

        if (uploadedAssets.length > 0) {
          showToast(`Uploaded ${uploadedAssets.length} image${uploadedAssets.length > 1 ? "s" : ""} directly to Public Gallery!`, "success");
          onAdded();
        }
        if (serverErrors.length > 0) {
          setUploadWarnings(serverErrors);
          showToast(serverErrors.join(" "), "error");
          setIsUploading(false);
          setUploadProgress(null);
          return;
        }
      } else {
        if (!externalUrl.trim()) {
          showToast("Please enter an image URL", "error");
          setIsUploading(false);
          return;
        }
        await mediaApi.createExternal({
          url: externalUrl.trim(),
          category: destObj ? "destinations" : "general",
          destinationId: destObj?.id,
          label: titleInput.trim() || undefined,
          showInGallery: true
        });
        showToast("New image registered and added to Public Gallery!", "success");
        onAdded();
      }
      onClose();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to upload image";
      setUploadWarnings([msg]);
      showToast(msg, "error");
    } finally {
      setIsUploading(false);
      setUploadProgress(null);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div className="absolute inset-0 bg-black/60 backdrop-blur-xs" />
      <div
        className="relative bg-white rounded-2xl shadow-2xl w-full max-w-3xl z-10 flex flex-col overflow-hidden max-h-[88vh] border border-[#e2e8f0]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-[#0f2922] px-6 py-4 flex items-center justify-between shrink-0">
          <div>
            <div className="text-[#e8622a] text-[10px] uppercase tracking-widest font-bold">
              PUBLIC GALLERY
            </div>
            <h3 className="text-lg font-bold text-white" style={{ fontFamily: "var(--font-serif, serif)" }}>
              Add Images to Public Gallery
            </h3>
            <p className="text-white/70 text-xs mt-0.5">
              Select multiple photos from library or upload multiple files directly from your device.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-white/70 hover:text-white transition p-1 cursor-pointer"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Tab Switcher: Choose from Library vs Upload New Media */}
        <div className="flex border-b border-[#e2e8f0] bg-[#f7f8f5] shrink-0">
          <button
            type="button"
            onClick={() => setModalTab("library")}
            className={`flex-1 py-3 text-xs font-semibold border-b-2 -mb-px transition cursor-pointer flex items-center justify-center gap-1.5 ${
              modalTab === "library"
                ? "border-[#e8622a] text-[#0f2922] bg-white"
                : "border-transparent text-[#718096] hover:text-[#0f2922]"
            }`}
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
            </svg>
            <span>Choose Multiple from Library</span>
          </button>
          <button
            type="button"
            onClick={() => setModalTab("upload")}
            className={`flex-1 py-3 text-xs font-semibold border-b-2 -mb-px transition cursor-pointer flex items-center justify-center gap-1.5 ${
              modalTab === "upload"
                ? "border-[#e8622a] text-[#0f2922] bg-white"
                : "border-transparent text-[#718096] hover:text-[#0f2922]"
            }`}
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
            </svg>
            <span>Upload Multiple from Device</span>
          </button>
        </div>

        {modalTab === "library" ? (
          <>
            {/* Search & Destination filter with Select All controls */}
            <div className="p-3.5 border-b border-[#e2e8f0] bg-[#f7f8f5] space-y-2.5 shrink-0">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search library images..."
                  className="flex-1 bg-white border border-[#e2e8f0] rounded-lg px-3 py-1.5 text-xs text-[#0f2922] focus:outline-none focus:border-[#0f2922]"
                />
                <select
                  value={destSelect}
                  onChange={(e) => setDestSelect(e.target.value)}
                  className="bg-white border border-[#e2e8f0] rounded-lg px-2.5 py-1.5 text-xs text-[#0f2922] focus:outline-none focus:border-[#0f2922]"
                >
                  <option value="all">All Destinations</option>
                  {destinations.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-[#0f2922]">
                    Selected: {selectedMediaIds.size} of {items.length} available
                  </span>
                  {items.length > 0 && (
                    <>
                      <span>•</span>
                      <button
                        type="button"
                        onClick={selectAllVisible}
                        className="text-[#0f2922] hover:underline font-semibold cursor-pointer"
                      >
                        Select All
                      </button>
                      <span>•</span>
                      <button
                        type="button"
                        onClick={deselectAll}
                        className="text-rose-600 hover:underline font-semibold cursor-pointer"
                      >
                        Clear
                      </button>
                    </>
                  )}
                </div>

                {isAddingBatch && addProgress && (
                  <div className="text-[#e8622a] font-semibold flex items-center gap-1.5">
                    <svg className="animate-spin h-3.5 w-3.5 text-[#e8622a]" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                    </svg>
                    <span>Adding {addProgress.completed} of {addProgress.total}...</span>
                  </div>
                )}
              </div>
            </div>

            {/* Image Grid with Checkboxes */}
            <div className="p-4 overflow-y-auto flex-1">
              {loading ? (
                <div className="py-12 text-center text-xs text-[#718096]">Loading available images...</div>
              ) : items.length === 0 ? (
                <div className="py-12 text-center text-xs text-[#a0aec0]">
                  No available images found. All images matching filter are already in the gallery or none found.
                </div>
              ) : (
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
                  {items.map((m) => {
                    const isSelected = selectedMediaIds.has(m.id);
                    return (
                      <div
                        key={m.id}
                        onClick={() => toggleSelectAsset(m.id)}
                        className={`group relative rounded-xl border-2 overflow-hidden transition cursor-pointer flex flex-col select-none ${
                          isSelected
                            ? "border-[#e8622a] ring-2 ring-[#e8622a]/30 bg-[#fffaf8] shadow-md"
                            : "border-[#e2e8f0] hover:border-[#0f2922] bg-[#f7f8f5]"
                        }`}
                      >
                        <div className="aspect-square bg-gray-100 overflow-hidden relative">
                          <img
                            src={m.thumbnailUrl || m.url}
                            alt={m.label || ""}
                            loading="lazy"
                            decoding="async"
                            className="w-full h-full object-cover group-hover:scale-105 transition duration-200"
                          />
                          <span className="absolute bottom-1 right-1 bg-black/60 text-white text-[9px] px-1 rounded capitalize">
                            {m.category}
                          </span>

                          {/* Checkbox badge */}
                          <div className="absolute top-1.5 right-1.5">
                            {isSelected ? (
                              <div className="bg-[#e8622a] text-white p-1 rounded-full shadow-md">
                                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                                </svg>
                              </div>
                            ) : (
                              <div className="w-5 h-5 rounded-full border-2 border-white/90 bg-black/30 shadow-xs flex items-center justify-center group-hover:border-white" />
                            )}
                          </div>
                        </div>

                        <div className="p-2 text-[11px] truncate font-medium text-[#0f2922] bg-white flex items-center justify-between">
                          <span className="truncate">{m.label || "Untitled"}</span>
                          {isSelected && <span className="text-[#e8622a] font-bold text-[10px] ml-1">✓</span>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Footer with Bulk Add Button */}
            <div className="p-3.5 bg-[#f7f8f5] border-t border-[#e2e8f0] flex items-center justify-between text-xs text-[#718096] shrink-0">
              <span>{selectedMediaIds.size} images selected</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={isAddingBatch}
                  className="px-4 py-2 border border-[#e2e8f0] text-[#718096] hover:bg-white rounded-lg text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleAddSelectedFromLibrary}
                  disabled={selectedMediaIds.size === 0 || isAddingBatch}
                  className="bg-[#0f2922] hover:bg-[#1a4a39] disabled:opacity-50 text-white px-5 py-2 rounded-lg text-xs font-semibold transition cursor-pointer shadow-xs flex items-center gap-1.5"
                >
                  <svg className="w-3.5 h-3.5 text-[#38d39f]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                  </svg>
                  <span>
                    {isAddingBatch
                      ? "Adding to Gallery..."
                      : selectedMediaIds.size > 0
                      ? `Add ${selectedMediaIds.size} Selected to Gallery`
                      : "Add to Gallery"}
                  </span>
                </button>
              </div>
            </div>
          </>
        ) : (
          /* Upload Multiple New Media Tab */
          <form onSubmit={handleUploadSubmit} className="p-6 space-y-4 overflow-y-auto flex-1">
            <div className="flex border-b border-[#e2e8f0] bg-[#f7f8f5] rounded-lg overflow-hidden p-1 gap-1">
              <button
                type="button"
                onClick={() => setUploadType("file")}
                className={`flex-1 py-1.5 text-xs font-semibold rounded-md transition cursor-pointer ${
                  uploadType === "file" ? "bg-white text-[#0f2922] shadow-2xs" : "text-[#718096]"
                }`}
              >
                Upload Files from Device
              </button>
              <button
                type="button"
                onClick={() => setUploadType("url")}
                className={`flex-1 py-1.5 text-xs font-semibold rounded-md transition cursor-pointer ${
                  uploadType === "url" ? "bg-white text-[#0f2922] shadow-2xs" : "text-[#718096]"
                }`}
              >
                External URL
              </button>
            </div>

            {uploadType === "file" ? (
              <div className="space-y-3">
                {uploadWarnings.length > 0 && (
                  <div className="bg-red-50 border border-red-200 rounded-lg px-3 py-2 text-xs text-red-700 flex items-start justify-between gap-2">
                    <ul className="list-disc list-inside space-y-0.5">
                      {uploadWarnings.map((w, i) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                    <button
                      type="button"
                      onClick={() => setUploadWarnings([])}
                      className="text-red-500 hover:text-red-700 font-bold shrink-0 cursor-pointer"
                      aria-label="Dismiss warnings"
                    >
                      ✕
                    </button>
                  </div>
                )}
                <label className="block text-xs uppercase tracking-wider font-semibold text-[#0f2922]">
                  Image Files <span className="text-red-500">*</span>
                </label>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept={ACCEPTED_IMAGE_INPUT}
                  onChange={(e) => {
                    if (e.target.files && e.target.files.length > 0) {
                      addUploadFiles(e.target.files);
                    }
                    e.target.value = "";
                  }}
                  className="hidden"
                />

                {/* Previews Grid with Individual Title Editing */}
                {previews.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs text-[#718096]">
                      <span>
                        {uploadFiles.length} file{uploadFiles.length > 1 ? "s" : ""} selected for public gallery (customize individual titles below)
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setUploadFiles([]);
                          setPreviews([]);
                          setUploadFileTitles([]);
                        }}
                        className="text-rose-600 hover:underline font-semibold cursor-pointer"
                      >
                        Clear all
                      </button>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 max-h-52 overflow-y-auto p-2 border border-[#e2e8f0] rounded-xl bg-[#fafbfa]">
                      {previews.map((p, idx) => (
                        <div key={idx} className="relative rounded-lg overflow-hidden border border-[#cbd5e1] bg-white p-1.5 flex flex-col justify-between group shadow-2xs">
                          <div className="relative aspect-video rounded overflow-hidden bg-gray-100">
                            <img src={p} alt={`Upload ${idx + 1}`} className="w-full h-full object-cover" />
                            <button
                              type="button"
                              onClick={() => removeUploadFileAtIndex(idx)}
                              className="absolute top-1 right-1 bg-black/70 hover:bg-rose-600 text-white rounded-full p-0.5 shadow transition cursor-pointer"
                              title="Remove file"
                            >
                              <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M6 18L18 6M6 6l12 12" />
                              </svg>
                            </button>
                          </div>
                          <input
                            type="text"
                            value={uploadFileTitles[idx] || ""}
                            onChange={(e) => updateUploadFileTitle(idx, e.target.value)}
                            placeholder="Public title..."
                            className="mt-1.5 w-full text-[10px] px-1.5 py-0.5 border border-[#e2e8f0] rounded focus:outline-none focus:border-[#0f2922] text-[#0f2922]"
                            title="Public title for this specific image"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragging(false);
                    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                      addUploadFiles(e.dataTransfer.files);
                    }
                  }}
                  onClick={() => fileInputRef.current?.click()}
                  className={`border-2 border-dashed rounded-xl p-4 flex flex-col items-center justify-center cursor-pointer transition ${
                    isDragging
                      ? "border-[#e8622a] bg-[#fffaf8]"
                      : "border-[#cbd5e1] hover:border-[#0f2922] bg-[#f7f8f5]"
                  }`}
                >
                  <div className="w-10 h-10 rounded-full bg-[#f0f9f4] text-[#0f2922] flex items-center justify-center mb-1.5">
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                    </svg>
                  </div>
                  <p className="text-xs font-semibold text-[#0f2922]">Click or drop multiple images here</p>
                  <p className="text-[10px] text-[#718096] mt-0.5">JPG, PNG, WebP, GIF, AVIF, HEIC/HEVC, or TIFF up to 10MB each</p>
                </div>
              </div>
            ) : (
              <div>
                <label className="block text-xs uppercase tracking-wider font-semibold text-[#0f2922] mb-1">
                  Image URL <span className="text-red-500">*</span>
                </label>
                <input
                  type="url"
                  value={externalUrl}
                  onChange={(e) => setExternalUrl(e.target.value)}
                  placeholder="https://images.unsplash.com/photo-..."
                  className="w-full border border-[#e2e8f0] rounded-lg px-3 py-2 text-xs bg-white text-[#0f2922] focus:outline-none focus:border-[#0f2922]"
                />
              </div>
            )}

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs uppercase tracking-wider font-semibold text-[#0f2922]">
                  {uploadFiles.length > 1 ? "Common Title / Base Prefix (Optional)" : "Public Title (Optional)"}
                </label>
                {uploadFiles.length > 1 && titleInput.trim() && (
                  <button
                    type="button"
                    onClick={handleApplyTitleToAll}
                    className="text-[11px] text-[#e8622a] hover:underline font-semibold cursor-pointer"
                  >
                    Apply to all files
                  </button>
                )}
              </div>
              <input
                type="text"
                value={titleInput}
                onChange={(e) => setTitleInput(e.target.value)}
                placeholder={uploadFiles.length > 1 ? "e.g. Kedarnath Valley View (auto-numbers 1, 2, ...)" : "e.g. Kedarnath Valley View"}
                className="w-full border border-[#e2e8f0] rounded-lg px-3 py-2 text-xs bg-white text-[#0f2922] focus:outline-none focus:border-[#0f2922]"
              />
              <p className="text-[11px] text-[#718096] mt-1">
                {uploadFiles.length > 1
                  ? "Applies this base title to all photos, or edit individual titles in the list above. Leave blank to keep original filenames."
                  : "Displayed as the title in the public gallery. Leave blank to keep filename."}
              </p>
            </div>

            <div>
              <label className="block text-xs uppercase tracking-wider font-semibold text-[#0f2922] mb-1">
                Associate with Destination (Optional)
              </label>
              <select
                value={selectedDestId}
                onChange={(e) => setSelectedDestId(e.target.value)}
                className="w-full border border-[#e2e8f0] rounded-lg px-3 py-2 text-xs bg-white text-[#0f2922] focus:outline-none focus:border-[#0f2922] cursor-pointer"
              >
                <option value="">None / Pure Gallery Photo</option>
                {destinations.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-[#718096] mt-1">
                Selected destination will be associated with all images in this upload batch.
              </p>
            </div>

            <div className="bg-[#f0f9f4] border border-[#bbf7d0] rounded-lg p-2.5 text-[11px] text-[#0f2922] flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-[#38d39f] shrink-0" />
              <span>These media assets will belong to <strong>Public Gallery</strong> and display immediately on the public website.</span>
            </div>

            {/* Upload progress */}
            {isUploading && uploadProgress && (
              <div className="p-3.5 bg-[#f0f9f4] border border-[#bbf7d0] rounded-xl space-y-2 text-xs text-[#0f2922]">
                <div className="flex items-center justify-between font-semibold">
                  <div className="flex items-center gap-2">
                    <svg className="animate-spin h-4 w-4 text-[#e8622a] shrink-0" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                    </svg>
                    <span>Uploading & processing {uploadProgress.completed} of {uploadProgress.total} images...</span>
                  </div>
                  <span className="text-[#e8622a] font-bold">
                    {Math.round((uploadProgress.completed / uploadProgress.total) * 100)}%
                  </span>
                </div>
                <div className="w-full bg-[#dcfce7] h-2 rounded-full overflow-hidden">
                  <div
                    className="bg-[#38d39f] h-full transition-all duration-300 ease-out rounded-full"
                    style={{ width: `${Math.round((uploadProgress.completed / uploadProgress.total) * 100)}%` }}
                  />
                </div>
                <p className="text-[10px] text-[#718096]">
                  Generating 4 multi-resolution WebP variants and saving to cloud storage. Large camera photos take a few seconds per image.
                </p>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-[#e2e8f0]">
              <button
                type="button"
                onClick={onClose}
                disabled={isUploading}
                className="px-4 py-2 border border-[#e2e8f0] text-[#718096] hover:bg-[#f7f8f5] rounded-lg text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={uploadType === "file" ? uploadFiles.length === 0 || isUploading : !externalUrl.trim() || isUploading}
                className="bg-[#0f2922] hover:bg-[#1a4a39] text-white px-5 py-2 rounded-lg text-xs font-semibold transition cursor-pointer disabled:opacity-50 shadow-xs"
              >
                {isUploading
                  ? "Uploading..."
                  : uploadType === "file" && uploadFiles.length > 1
                  ? `Upload & Add ${uploadFiles.length} Images`
                  : "Upload & Add to Gallery"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>,
    document.body
  );
}

interface MediaConflict {
  item: MediaAsset;
  externalRefs: MediaReferenceInfo["references"];
}

interface ConflictResolutionModalProps {
  conflicts: MediaConflict[];
  safeCount: number;
  currentIndex: number;
  applyToAll: boolean;
  onApplyToAllChange: (val: boolean) => void;
  onSkipCurrent: () => void;
  onDeleteAnywayCurrent: () => void;
  onDeleteAllAnyway: () => void;
  onDeleteSafeOnly: () => void;
  onCancel: () => void;
  isDeleting: boolean;
}

function ConflictResolutionModal({
  conflicts,
  safeCount,
  currentIndex,
  applyToAll,
  onApplyToAllChange,
  onSkipCurrent,
  onDeleteAnywayCurrent,
  onDeleteAllAnyway,
  onDeleteSafeOnly,
  onCancel,
  isDeleting
}: ConflictResolutionModalProps) {
  const current = conflicts[currentIndex];
  if (!current) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center p-4"
      onClick={onCancel}
    >
      <div className="absolute inset-0 bg-black/65 backdrop-blur-xs" />
      <div
        className="relative bg-white rounded-2xl shadow-2xl w-full max-w-xl z-10 flex flex-col overflow-hidden border border-[#e2e8f0]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-[#1f160e] text-white px-5 py-4 flex items-center justify-between border-b border-amber-900/40">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
              </svg>
            </div>
            <div>
              <h3 className="text-sm font-bold text-white">Media Asset In-Use Conflict</h3>
              <p className="text-[11px] text-amber-200/80">
                Conflict {currentIndex + 1} of {conflicts.length} in-use items
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={isDeleting}
            className="text-white/60 hover:text-white p-1 text-sm font-bold cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-5 space-y-4 text-xs">
          {/* Overall Warning Banner */}
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-amber-950 flex items-start gap-2.5">
            <span className="text-base leading-none shrink-0">⚠️</span>
            <div>
              <p className="font-semibold text-xs">
                {conflicts.length} of your selected images {conflicts.length > 1 ? "are" : "is"} actively referenced on the website.
              </p>
              <p className="text-[11px] text-amber-900 mt-0.5">
                Deleting an in-use image permanently removes it from storage and will cause empty spots or missing images on those live pages.
              </p>
            </div>
          </div>

          {/* Current Problematic Image Preview Card */}
          <div className="border border-[#e2e8f0] rounded-xl p-3.5 bg-[#fafbfa] space-y-3">
            <div className="flex gap-3 items-center">
              <div className="w-20 h-16 rounded-lg bg-gray-100 overflow-hidden shrink-0 border border-[#cbd5e1] relative">
                <img
                  src={current.item.thumbnailUrl || current.item.url}
                  alt={current.item.label || ""}
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="flex-1 min-w-0">
                <h4 className="font-bold text-[#0f2922] text-xs truncate">
                  {current.item.label || "Untitled Asset"}
                </h4>
                <p className="text-[10px] text-[#718096] truncate mt-0.5">
                  Category: <span className="capitalize font-semibold text-[#0f2922]">{current.item.category}</span>
                </p>
                <p className="text-[10px] text-rose-600 font-semibold mt-1">
                  Active references ({current.externalRefs.length}):
                </p>
              </div>
            </div>

            {/* List of locations where it is used */}
            <div className="max-h-28 overflow-y-auto space-y-1 p-2 bg-white rounded-lg border border-[#e2e8f0] text-[11px]">
              {current.externalRefs.map((ref, idx) => (
                <div key={idx} className="flex items-center justify-between text-[#0f2922] py-1 border-b border-[#f0f4f1] last:border-0">
                  <span className="font-medium truncate mr-2">
                    {ref.entityName || ref.entityId}
                  </span>
                  <span className="text-[10px] uppercase font-bold text-amber-800 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200 shrink-0">
                    {ref.entityType} ({ref.relationship})
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Windows-style "Do this for all remaining" checkbox */}
          <label className="flex items-center gap-2.5 p-2.5 bg-[#f7f8f5] hover:bg-[#edf2f7] rounded-lg cursor-pointer transition select-none border border-[#e2e8f0]">
            <input
              type="checkbox"
              checked={applyToAll}
              onChange={(e) => onApplyToAllChange(e.target.checked)}
              className="w-4 h-4 rounded text-rose-600 focus:ring-rose-500 border-gray-300 cursor-pointer"
            />
            <span className="text-xs font-semibold text-[#0f2922]">
              Do this for all remaining {conflicts.length - currentIndex} conflict{conflicts.length - currentIndex > 1 ? "s" : ""}
            </span>
          </label>
        </div>

        {/* Footer Actions */}
        <div className="p-4 bg-[#f7f8f5] border-t border-[#e2e8f0] flex flex-wrap items-center justify-between gap-2 text-xs">
          <button
            type="button"
            onClick={onCancel}
            disabled={isDeleting}
            className="px-3.5 py-2 border border-[#cbd5e1] text-[#4a5568] hover:bg-white rounded-lg font-semibold transition cursor-pointer"
          >
            Cancel
          </button>

          <div className="flex items-center gap-2 ml-auto">
            {/* Option: Delete only safe ones (preserves in-use images) */}
            <button
              type="button"
              onClick={onDeleteSafeOnly}
              disabled={isDeleting}
              className="px-3.5 py-2 border border-amber-400 bg-amber-50 hover:bg-amber-100 text-amber-900 rounded-lg font-semibold transition cursor-pointer"
              title="Skip all in-use images and delete safe/gallery images only"
            >
              {safeCount > 0 ? `Delete Safe Only (${safeCount})` : "Don't Delete In-Use"}
            </button>

            {!applyToAll ? (
              <>
                {/* Step by step: Skip this one */}
                <button
                  type="button"
                  onClick={onSkipCurrent}
                  disabled={isDeleting}
                  className="px-3.5 py-2 bg-slate-200 hover:bg-slate-300 text-slate-800 rounded-lg font-semibold transition cursor-pointer"
                >
                  Skip This Image
                </button>
                {/* Step by step: Delete this one anyway */}
                <button
                  type="button"
                  onClick={onDeleteAnywayCurrent}
                  disabled={isDeleting}
                  className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg font-semibold transition cursor-pointer shadow-xs"
                >
                  Delete Anyway
                </button>
              </>
            ) : (
              /* Bulk: Force delete all */
              <button
                type="button"
                onClick={onDeleteAllAnyway}
                disabled={isDeleting}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg font-semibold transition cursor-pointer shadow-xs"
              >
                Delete All Anyway
              </button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

interface SafeBatchDeleteModalProps {
  items: MediaAsset[];
  onConfirm: () => void;
  onCancel: () => void;
  isDeleting: boolean;
}

function SafeBatchDeleteModal({
  items,
  onConfirm,
  onCancel,
  isDeleting
}: SafeBatchDeleteModalProps) {
  if (items.length === 0) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center p-4"
      onClick={onCancel}
    >
      <div className="absolute inset-0 bg-black/65 backdrop-blur-xs" />
      <div
        className="relative bg-white rounded-2xl shadow-2xl w-full max-w-lg z-10 flex flex-col overflow-hidden border border-[#e2e8f0]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-5 border-b border-[#f0f4f1] flex items-center justify-between bg-red-50/50">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-red-100 text-rose-600 flex items-center justify-center shrink-0">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
              </svg>
            </div>
            <div>
              <h3 className="font-bold text-[#0f2922] text-base">
                Confirm Permanent Deletion
              </h3>
              <p className="text-xs text-[#718096]">
                You are about to permanently delete {items.length} image{items.length > 1 ? "s" : ""}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={isDeleting}
            className="text-[#718096] hover:text-[#0f2922] p-1.5 rounded-lg hover:bg-slate-100 transition cursor-pointer"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 flex items-start gap-2.5 text-xs text-amber-900">
            <svg className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
            <div>
              <span className="font-semibold block">Warning: This action cannot be undone!</span>
              <span>
                These {items.length} file{items.length > 1 ? "s" : ""} will be permanently removed from cloud storage and the database.
              </span>
            </div>
          </div>

          {/* Thumbnail preview list of selected images */}
          <div>
            <span className="text-[10px] uppercase font-bold tracking-wider text-[#718096] mb-2 block">
              Images to be deleted ({items.length}):
            </span>
            <div className="max-h-48 overflow-y-auto space-y-2 border border-[#e2e8f0] rounded-xl p-2 bg-[#f8faf9]">
              {items.map((item) => (
                <div key={item.id} className="flex items-center gap-2.5 bg-white p-2 rounded-lg border border-[#e2e8f0]">
                  <img
                    src={item.thumbnailUrl || item.url}
                    alt={item.label || ""}
                    className="w-10 h-10 object-cover rounded-md bg-[#f7f8f5] shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-[#0f2922] truncate">
                      {item.label || "Untitled Image"}
                    </p>
                    <p className="text-[10px] text-[#718096] capitalize">
                      {item.category} {item.inGallery ? "• In Public Gallery" : ""}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 bg-slate-50 border-t border-[#f0f4f1] flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            disabled={isDeleting}
            className="px-4 py-2 border border-[#cbd5e1] hover:bg-slate-100 text-[#0f2922] rounded-lg text-xs font-semibold transition cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isDeleting}
            className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-semibold transition cursor-pointer shadow-xs disabled:opacity-50 flex items-center gap-1.5"
          >
            {isDeleting ? (
              <>
                <svg className="animate-spin h-3.5 w-3.5 text-white" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                </svg>
                <span>Deleting...</span>
              </>
            ) : (
              <>
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                </svg>
                <span>Permanently Delete ({items.length})</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

export default function AdminMedia() {
  const { showToast, destinations } = useApp();
  const [mediaList, setMediaList] = useState<MediaAsset[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [catFilter, setCatFilter] = useState<string>("all");
  const [destFilter, setDestFilter] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [addExistingModalOpen, setAddExistingModalOpen] = useState(false);

  // Selection mode & Batch Delete State
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [isCheckingReferences, setIsCheckingReferences] = useState(false);
  const [isDeletingBatch, setIsDeletingBatch] = useState(false);

  // Safe Batch Delete Modal State (Always confirms before deleting)
  const [safeBatchModalOpen, setSafeBatchModalOpen] = useState(false);
  const [safeBatchCandidateItems, setSafeBatchCandidateItems] = useState<MediaAsset[]>([]);

  // Conflict Resolution Modal State (Windows-style)
  const [conflictModalOpen, setConflictModalOpen] = useState(false);
  const [problematicConflicts, setProblematicConflicts] = useState<MediaConflict[]>([]);
  const [safeCandidateIds, setSafeCandidateIds] = useState<string[]>([]);
  const [conflictIndex, setConflictIndex] = useState(0);
  const [applyToAllConflicts, setApplyToAllConflicts] = useState(false);
  const [approvedForceDeleteIds, setApprovedForceDeleteIds] = useState<Set<string>>(new Set());

  // Inspector & detail drawer state
  const [selectedAsset, setSelectedAsset] = useState<MediaAsset | null>(null);
  const [assetRefs, setAssetRefs] = useState<MediaReferenceInfo | null>(null);
  const [loadingRefs, setLoadingRefs] = useState(false);

  // Gallery settings editing state
  const [galleryOrderInput, setGalleryOrderInput] = useState<number>(1);
  const [galleryTitleInput, setGalleryTitleInput] = useState<string>("");
  const [galleryCaptionInput, setGalleryCaptionInput] = useState<string>("");
  const [isTogglingGallery, setIsTogglingGallery] = useState(false);
  const [togglingGalleryAssetId, setTogglingGalleryAssetId] = useState<string | null>(null);
  const [isSavingGallerySettings, setIsSavingGallerySettings] = useState(false);
  const [isEditingGalleryDetails, setIsEditingGalleryDetails] = useState(false);
  const [previewModalOpen, setPreviewModalOpen] = useState(false);

  // Total items currently in public gallery
  const galleryItemsCount = useMemo(
    () => mediaList.filter((m) => m.inGallery).length,
    [mediaList]
  );

  // Delete modal state
  const [isDeleting, setIsDeleting] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  const loadMedia = async (silent = false) => {
    if (!silent) setIsLoading(true);
    try {
      const res = await mediaApi.list({
        category: catFilter !== "all" ? catFilter : undefined,
        destinationId: destFilter !== "all" ? destFilter : undefined,
        search: search.trim() || undefined,
        limit: 100
      });
      const freshList = Array.isArray(res.media) ? res.media : [];
      setMediaList(freshList);
      setSelectedAsset((prev) => (prev ? freshList.find((m) => m.id === prev.id) || prev : null));
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to load media assets";
      showToast(msg, "error");
    } finally {
      if (!silent) setIsLoading(false);
    }
  };

  useEffect(() => {
    setIsSelectionMode(false);
    setSelectedIds(new Set());
    void loadMedia(false);
  }, [catFilter, destFilter, search]);

  // Load references & initialize gallery fields when an asset is inspected
  const handleInspectAsset = async (asset: MediaAsset) => {
    setSelectedAsset(asset);
    setIsEditingGalleryDetails(false);
    setGalleryOrderInput(asset.gallerySortOrder ?? 1);
    setGalleryTitleInput(asset.galleryCustomTitle ?? "");
    setGalleryCaptionInput(asset.galleryCaption ?? "");
    setLoadingRefs(true);
    try {
      const refs = await mediaApi.getReferences(asset.id);
      setAssetRefs(refs);
    } catch {
      setAssetRefs({ totalReferences: 0, references: [] });
    } finally {
      setLoadingRefs(false);
    }
  };

  const handleToggleGalleryMembership = async (targetAsset?: MediaAsset) => {
    const target = targetAsset || selectedAsset;
    if (!target) return;
    setTogglingGalleryAssetId(target.id);
    setIsTogglingGallery(true);
    try {
      if (target.inGallery) {
        await galleryApi.remove(target.galleryItemId || target.id);
        showToast("Removed from Public Gallery.", "success");
        const updated: MediaAsset = {
          ...target,
          inGallery: false,
          galleryItemId: null,
          gallerySortOrder: null,
          galleryCustomTitle: null,
          galleryCaption: null
        };
        if (selectedAsset?.id === target.id) {
          setSelectedAsset(updated);
          setIsEditingGalleryDetails(false);
        }
        if (catFilter === "gallery") {
          setMediaList((prev) => prev.filter((m) => m.id !== updated.id));
        } else {
          setMediaList((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
        }
        void loadMedia(true);
        if (selectedAsset?.id === target.id) {
          const refs = await mediaApi.getReferences(updated.id);
          setAssetRefs(refs);
        }
      } else {
        const maxOrder = mediaList.reduce((max, m) => Math.max(max, m.gallerySortOrder || 0), 0);
        const customTitleToUse =
          selectedAsset?.id === target.id && galleryTitleInput.trim()
            ? galleryTitleInput.trim()
            : target.galleryCustomTitle || undefined;

        const added = await galleryApi.add({
          mediaId: target.id,
          sortOrder: maxOrder + 1,
          customTitle: customTitleToUse
        });
        showToast("Added to Public Gallery.", "success");
        const updated: MediaAsset = {
          ...target,
          inGallery: true,
          galleryItemId: added.id,
          gallerySortOrder: added.sortOrder,
          galleryCustomTitle: added.customTitle,
          galleryCaption: added.caption
        };
        if (selectedAsset?.id === target.id) {
          setSelectedAsset(updated);
          setIsEditingGalleryDetails(false);
        }
        setMediaList((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
        void loadMedia(true);
        if (selectedAsset?.id === target.id) {
          const refs = await mediaApi.getReferences(updated.id);
          setAssetRefs(refs);
        }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to toggle gallery membership";
      showToast(msg, "error");
    } finally {
      setIsTogglingGallery(false);
      setTogglingGalleryAssetId(null);
    }
  };

  const handleSaveGallerySettings = async () => {
    if (!selectedAsset || !selectedAsset.inGallery) return;
    setIsSavingGallerySettings(true);
    try {
      const targetPos = Math.max(1, Math.min(Number(galleryOrderInput) || 1, Math.max(1, galleryItemsCount)));
      await galleryApi.update(selectedAsset.galleryItemId || selectedAsset.id, {
        sortOrder: targetPos,
        customTitle: galleryTitleInput.trim() || null
      });
      showToast("Gallery settings updated successfully.", "success");
      setIsEditingGalleryDetails(false);
      // Silently update media list in-place without unmounting or shifting UI
      await loadMedia(true);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to update gallery settings";
      showToast(msg, "error");
    } finally {
      setIsSavingGallerySettings(false);
    }
  };

  const handleDeleteAsset = async () => {
    if (!selectedAsset) return;
    setIsDeleting(true);
    try {
      const deletedId = selectedAsset.id;
      const hasNonGalleryRefs = assetRefs && assetRefs.references.some((r) => r.entityType !== "gallery");
      await mediaApi.delete(deletedId, { force: hasNonGalleryRefs });
      showToast("Media asset deleted permanently from storage.", "success");
      setMediaList((prev) => prev.filter((m) => m.id !== deletedId));
      setSelectedAsset(null);
      setConfirmDeleteOpen(false);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to delete media asset";
      showToast(msg, "error");
    } finally {
      setIsDeleting(false);
    }
  };

  // Multi-selection helper functions
  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllVisible = () => {
    setSelectedIds(new Set(mediaList.map((m) => m.id)));
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
  };

  const exitSelectionMode = () => {
    setIsSelectionMode(false);
    setSelectedIds(new Set());
  };

  // Windows-style smart batch deletion
  const handleInitiateBatchDelete = async () => {
    if (selectedIds.size === 0) return;
    setIsCheckingReferences(true);

    try {
      const selectedItems = mediaList.filter((m) => selectedIds.has(m.id));

      // Analyze references for all selected items in parallel
      const analyzed = await Promise.all(
        selectedItems.map(async (item) => {
          try {
            const refInfo = await mediaApi.getReferences(item.id);
            // Public gallery membership does NOT block deletion
            const externalRefs = refInfo.references.filter((r) => r.entityType !== "gallery");
            return { item, externalRefs };
          } catch {
            return { item, externalRefs: [] };
          }
        })
      );

      const safe: string[] = [];
      const conflicts: MediaConflict[] = [];

      for (const a of analyzed) {
        if (a.externalRefs.length > 0) {
          conflicts.push(a);
        } else {
          safe.push(a.item.id);
        }
      }

      // Case 1: No problematic conflicts (all are unused or only in public gallery)
      // ALWAYS require explicit confirmation before deleting any images!
      if (conflicts.length === 0) {
        const safeItems = mediaList.filter((m) => safe.includes(m.id));
        setSafeBatchCandidateItems(safeItems);
        setSafeBatchModalOpen(true);
        return;
      }

      // Case 2: There are in-use conflicts! Open the Windows-style conflict resolution modal
      setProblematicConflicts(conflicts);
      setSafeCandidateIds(safe);
      setConflictIndex(0);
      setApplyToAllConflicts(false);
      setApprovedForceDeleteIds(new Set());
      setConflictModalOpen(true);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to verify image usage";
      showToast(msg, "error");
    } finally {
      setIsCheckingReferences(false);
    }
  };

  const handleConfirmSafeBatchDelete = async () => {
    setIsDeletingBatch(true);
    try {
      const ids = safeBatchCandidateItems.map((m) => m.id);
      await Promise.all(ids.map((id) => mediaApi.delete(id)));
      showToast(
        `Deleted ${ids.length} image${ids.length > 1 ? "s" : ""} permanently.`,
        "success"
      );
      const deletedSet = new Set(ids);
      setMediaList((prev) => prev.filter((m) => !deletedSet.has(m.id)));
      if (selectedAsset && deletedSet.has(selectedAsset.id)) {
        setSelectedAsset(null);
      }
      exitSelectionMode();
      setSafeBatchModalOpen(false);
      setSafeBatchCandidateItems([]);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to delete images";
      showToast(msg, "error");
    } finally {
      setIsDeletingBatch(false);
    }
  };

  const executeDeletion = async (safeIds: string[], forceIds: Set<string>) => {
    setIsDeletingBatch(true);
    try {
      const deleteTasks: Promise<unknown>[] = [];

      // Safe deletes (normal delete, safe because either unused or only in public gallery)
      for (const id of safeIds) {
        deleteTasks.push(mediaApi.delete(id));
      }

      // Force deletes (for in-use items that user confirmed to delete anyway)
      for (const id of Array.from(forceIds)) {
        deleteTasks.push(mediaApi.delete(id, { force: true }));
      }

      await Promise.all(deleteTasks);

      const totalDeleted = safeIds.length + forceIds.size;
      const totalSkipped = problematicConflicts.length - forceIds.size;

      if (totalSkipped > 0) {
        showToast(
          `Deleted ${totalDeleted} image${totalDeleted > 1 ? "s" : ""}; preserved ${totalSkipped} in-use image${totalSkipped > 1 ? "s" : ""}.`,
          "success"
        );
      } else {
        showToast(`Deleted ${totalDeleted} image${totalDeleted > 1 ? "s" : ""} permanently.`, "success");
      }

      const allDeletedSet = new Set([...safeIds, ...Array.from(forceIds)]);
      setMediaList((prev) => prev.filter((m) => !allDeletedSet.has(m.id)));
      if (selectedAsset && allDeletedSet.has(selectedAsset.id)) {
        setSelectedAsset(null);
      }
      exitSelectionMode();
      setConflictModalOpen(false);
      setProblematicConflicts([]);
      setSafeCandidateIds([]);
      setApprovedForceDeleteIds(new Set());
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to execute batch deletion";
      showToast(msg, "error");
    } finally {
      setIsDeletingBatch(false);
    }
  };

  return (
    <div className="p-6 max-w-[1400px] mx-auto w-full space-y-6">
      {uploadModalOpen && (
        <SimpleUploadModal
          onClose={() => setUploadModalOpen(false)}
          onUploaded={() => {
            void loadMedia(true);
          }}
          initialDestinationId={destFilter}
          defaultInGallery={catFilter === "gallery"}
        />
      )}

      {addExistingModalOpen && (
        <AddToGalleryModal
          onClose={() => setAddExistingModalOpen(false)}
          onAdded={() => {
            void loadMedia(true);
          }}
        />
      )}

      {/* Windows-style Conflict Resolution Modal for In-Use Media Assets */}
      {conflictModalOpen && problematicConflicts.length > 0 && (
        <ConflictResolutionModal
          conflicts={problematicConflicts}
          safeCount={safeCandidateIds.length}
          currentIndex={conflictIndex}
          applyToAll={applyToAllConflicts}
          onApplyToAllChange={setApplyToAllConflicts}
          onSkipCurrent={() => {
            if (conflictIndex + 1 < problematicConflicts.length) {
              setConflictIndex((prev) => prev + 1);
            } else {
              void executeDeletion(safeCandidateIds, approvedForceDeleteIds);
            }
          }}
          onDeleteAnywayCurrent={() => {
            const nextApproved = new Set(approvedForceDeleteIds);
            nextApproved.add(problematicConflicts[conflictIndex].item.id);
            setApprovedForceDeleteIds(nextApproved);
            if (conflictIndex + 1 < problematicConflicts.length) {
              setConflictIndex((prev) => prev + 1);
            } else {
              void executeDeletion(safeCandidateIds, nextApproved);
            }
          }}
          onDeleteAllAnyway={() => {
            const allProblematicIds = new Set(problematicConflicts.map((c) => c.item.id));
            void executeDeletion(safeCandidateIds, allProblematicIds);
          }}
          onDeleteSafeOnly={() => {
            void executeDeletion(safeCandidateIds, approvedForceDeleteIds);
          }}
          onCancel={() => {
            setConflictModalOpen(false);
            setProblematicConflicts([]);
            setSafeCandidateIds([]);
            setApprovedForceDeleteIds(new Set());
          }}
          isDeleting={isDeletingBatch}
        />
      )}

      {/* Safe Batch Delete Confirmation Modal (Protects against accidental deletion) */}
      {safeBatchModalOpen && (
        <SafeBatchDeleteModal
          items={safeBatchCandidateItems}
          onConfirm={handleConfirmSafeBatchDelete}
          onCancel={() => {
            setSafeBatchModalOpen(false);
            setSafeBatchCandidateItems([]);
          }}
          isDeleting={isDeletingBatch}
        />
      )}

      {/* Public Gallery Lightbox Preview Modal */}
      {previewModalOpen && selectedAsset && createPortal(
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/85 backdrop-blur-xs"
          onClick={() => setPreviewModalOpen(false)}
        >
          <div
            className="relative max-w-2xl w-full bg-[#0a1813] text-white rounded-2xl overflow-hidden shadow-2xl border border-white/10"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 flex items-center justify-between border-b border-white/10 bg-[#0f2922]">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-[#38d39f]" />
                <span className="text-xs uppercase font-bold tracking-widest text-[#e8622a]">
                  Public Gallery Preview
                </span>
              </div>
              <button
                type="button"
                onClick={() => setPreviewModalOpen(false)}
                className="text-white/70 hover:text-white p-1 text-sm font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>
            <div className="max-h-[60vh] bg-black/90 flex items-center justify-center p-2">
              <img
                src={selectedAsset.viewerUrl || selectedAsset.mediumUrl || selectedAsset.url}
                alt={galleryTitleInput || selectedAsset.label || ""}
                decoding="async"
                className="max-h-[55vh] w-auto max-w-full object-contain rounded-lg"
              />
            </div>
            <div className="p-4 bg-[#0f2922] text-center">
              <h4 className="font-bold text-base text-white" style={{ fontFamily: "var(--font-serif, serif)" }}>
                {galleryTitleInput.trim() || selectedAsset.label || "Untitled Moment"}
              </h4>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="text-[#e8622a] text-[10px] uppercase tracking-widest font-bold">
            CENTRAL ASSET REPOSITORY
          </div>
          <h1 className="text-2xl font-bold text-[#0f2922]" style={{ fontFamily: "var(--font-serif, serif)" }}>
            Media Library
          </h1>
          <p className="text-xs text-[#718096] mt-0.5">
            Visual repository of all destination images, trip photos, review uploads, public gallery, and system media.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          {catFilter === "gallery" ? (
            <button
              type="button"
              onClick={() => setAddExistingModalOpen(true)}
              className="bg-[#0f2922] hover:bg-[#1a4a39] text-white text-xs font-semibold px-4 py-2.5 rounded-lg transition flex items-center gap-1.5 shadow-xs cursor-pointer"
            >
              <svg className="w-4 h-4 text-[#38d39f]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
              </svg>
              <span>Add to Public Gallery</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setUploadModalOpen(true)}
              className="bg-[#e8622a] hover:bg-[#d4541f] text-white text-xs font-semibold px-4 py-2.5 rounded-lg transition flex items-center gap-1.5 shadow-xs cursor-pointer"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
              </svg>
              <span>Upload Image</span>
            </button>
          )}
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white rounded-xl border border-[#e2e8f0] p-3.5 shadow-2xs space-y-3">
        <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center">
          {/* Search */}
          <div className="relative flex-1">
            <svg className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#a0aec0]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
            <input
              type="text"
              value={search}
              onChange={(e) => {
                if (isSelectionMode) {
                  setIsSelectionMode(false);
                  setSelectedIds(new Set());
                }
                setSearch(e.target.value);
              }}
              placeholder="Search images by title, filename, or destination..."
              className="w-full pl-9 pr-8 py-2 border border-[#e2e8f0] rounded-lg text-xs focus:outline-none focus:border-[#0f2922] text-[#0f2922] bg-[#fcfdfd]"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#a0aec0] hover:text-[#0f2922] text-xs p-0.5 rounded cursor-pointer"
                title="Clear search"
              >
                ✕
              </button>
            )}
          </div>

          {/* Destination Filter */}
          <select
            value={destFilter}
            onChange={(e) => {
              setIsSelectionMode(false);
              setSelectedIds(new Set());
              setDestFilter(e.target.value);
            }}
            className="border border-[#e2e8f0] rounded-lg px-3 py-2 text-xs bg-[#fcfdfd] text-[#0f2922] focus:outline-none focus:border-[#0f2922] cursor-pointer min-w-[170px]"
          >
            <option value="all">All Destinations</option>
            {destinations.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </div>

        {/* Category Pills & Selection Action Bar */}
        <div className="flex items-center justify-between gap-3 pt-2.5 border-t border-[#f0f4f1] flex-wrap sm:flex-nowrap">
          <div className="flex gap-1.5 flex-wrap items-center">
            {CATEGORY_TABS.map((tab) => {
              const isActive = catFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setIsSelectionMode(false);
                    setSelectedIds(new Set());
                    setCatFilter(tab.id);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer flex items-center gap-1.5 ${
                    isActive
                      ? "bg-[#0f2922] text-white shadow-xs"
                      : "bg-[#f8faf9] text-[#4a5568] hover:bg-[#edf2f0] hover:text-[#0f2922] border border-[#e2e8f0]/60"
                  }`}
                >
                  {tab.id === "gallery" && (
                    <span className={`w-1.5 h-1.5 rounded-full ${isActive ? "bg-[#38d39f]" : "bg-[#e8622a]"}`} />
                  )}
                  <span>{tab.label}</span>
                  {isActive && (
                    <span className="text-[10px] py-0.2 px-1 rounded bg-white/20 text-white font-normal ml-0.5">
                      {mediaList.length}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Selection controls right-aligned below Destination Filter */}
          <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
            {!isSelectionMode ? (
              <button
                type="button"
                onClick={() => setIsSelectionMode(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-[#0f2922] bg-white hover:bg-[#f7f8f5] border border-[#e2e8f0] hover:border-[#0f2922] transition cursor-pointer shadow-2xs"
                title="Select multiple images"
              >
                <svg className="w-3.5 h-3.5 text-[#0f2922]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
                </svg>
                <span>Select</span>
              </button>
            ) : (
              <div className="inline-flex items-center gap-2 bg-[#f8faf9] border border-[#cbd5e1] rounded-lg px-2.5 py-1 text-xs shadow-2xs">
                <span className="font-semibold text-[#0f2922] text-[11px] whitespace-nowrap">
                  {selectedIds.size > 0 ? `${selectedIds.size} selected` : "Select images"}
                </span>

                <span className="text-[#cbd5e1] text-[10px]">|</span>

                <button
                  type="button"
                  onClick={selectedIds.size === mediaList.length && mediaList.length > 0 ? clearSelection : selectAllVisible}
                  disabled={mediaList.length === 0}
                  className="text-[11px] font-semibold text-[#0f2922] hover:underline disabled:opacity-40 cursor-pointer"
                >
                  {selectedIds.size === mediaList.length && mediaList.length > 0 ? "Deselect All" : "Select All"}
                </button>

                {selectedIds.size > 0 && (
                  <>
                    <span className="text-[#cbd5e1] text-[10px]">|</span>
                    <button
                      type="button"
                      onClick={handleInitiateBatchDelete}
                      disabled={isCheckingReferences || isDeletingBatch}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold text-white bg-rose-600 hover:bg-rose-700 transition cursor-pointer shadow-xs disabled:opacity-50"
                    >
                      {isCheckingReferences ? (
                        <svg className="animate-spin h-3 w-3 text-white" fill="none" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                        </svg>
                      ) : (
                        <svg className="w-3 w-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                        </svg>
                      )}
                      <span>Delete ({selectedIds.size})</span>
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={exitSelectionMode}
                  className="text-[11px] font-medium text-[#718096] hover:text-[#0f2922] ml-0.5 px-1 py-0.5 rounded hover:bg-white transition cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Media Grid & Inspector Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Main Gallery Cards (2 columns on lg) */}
        <div className="lg:col-span-2">
          {isLoading ? (
            <div className="bg-white rounded-xl border border-[#e2e8f0] p-16 text-center text-[#718096]">
              <svg className="animate-spin h-7 w-7 text-[#0f2922] mx-auto mb-2" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
              </svg>
              <p className="text-xs">Loading media library...</p>
            </div>
          ) : mediaList.length === 0 ? (
            <div className="bg-white rounded-xl border border-[#e2e8f0] p-16 text-center text-[#a0aec0] space-y-2">
              <p className="text-sm font-semibold text-[#4a5568]">
                {catFilter === "gallery" ? "No images currently in Public Gallery." : "No media assets found."}
              </p>
              <p className="text-xs">
                {catFilter === "gallery"
                  ? "Select existing images from the library or click 'Add From Library' above to show images on /gallery."
                  : "Click 'Upload Image' above to add images to the library."}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3.5">
              {mediaList.map((img) => {
                const isInspecting = selectedAsset?.id === img.id;
                const isSelected = selectedIds.has(img.id);
                const isTogglingThis = togglingGalleryAssetId === img.id;
                const formattedDate = img.createdAt
                  ? new Date(img.createdAt).toLocaleDateString("en-IN", {
                      day: "numeric",
                      month: "short"
                    })
                  : "";

                return (
                  <div
                    key={img.id}
                    onClick={() => {
                      if (isSelectionMode) {
                        toggleSelect(img.id);
                      } else {
                        void handleInspectAsset(img);
                      }
                    }}
                    className={`group bg-white rounded-xl border overflow-hidden shadow-2xs hover:shadow-md transition-all duration-200 cursor-pointer flex flex-col relative ${
                      isSelectionMode && isSelected
                        ? "border-rose-500 ring-2 ring-rose-500/25 bg-rose-50/10"
                        : isInspecting
                        ? "border-[#0f2922] ring-2 ring-[#0f2922]/20"
                        : "border-[#e2e8f0] hover:border-[#a0aec0]"
                    }`}
                  >
                    {/* Thumbnail with overlay badges */}
                    <div
                      className="aspect-[4/3] bg-[#f7f8f5] overflow-hidden relative bg-cover bg-center"
                      style={
                        img.placeholder
                          ? { backgroundImage: `url(${img.placeholder})` }
                          : undefined
                      }
                    >
                      <img
                        src={img.thumbnailUrl || img.url}
                        alt={img.label ?? ""}
                        loading="lazy"
                        decoding="async"
                        width={img.width || 400}
                        height={img.height || 300}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        onError={(e) => {
                          (e.target as HTMLImageElement).style.opacity = "0.3";
                        }}
                      />

                      {/* Top-Right: Selection Checkbox (in selection mode) OR Category Badge (in normal mode) */}
                      {isSelectionMode ? (
                        <div
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleSelect(img.id);
                          }}
                          className="absolute top-2 right-2 z-20 cursor-pointer"
                        >
                          {isSelected ? (
                            <div className="w-5 h-5 rounded-md bg-rose-600 text-white flex items-center justify-center shadow-md">
                              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                              </svg>
                            </div>
                          ) : (
                            <div className="w-5 h-5 rounded-md border-2 border-white/90 bg-black/40 hover:bg-black/60 shadow-xs flex items-center justify-center transition" />
                          )}
                        </div>
                      ) : (
                        <span className="absolute top-2 right-2 bg-black/55 text-white/95 text-[9px] font-medium capitalize px-1.5 py-0.5 rounded backdrop-blur-xs shadow-2xs">
                          {img.category}
                        </span>
                      )}

                      {/* Top-Left: Public Gallery Status & Quick Toggle Shortcut */}
                      <div className="absolute top-2 left-2 z-10 flex items-center">
                        {img.inGallery ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleToggleGalleryMembership(img);
                            }}
                            disabled={isTogglingThis}
                            title="In Public Gallery. Click to remove."
                            className="group/gal inline-flex items-center gap-1 bg-[#0f2922]/90 hover:bg-rose-900/90 text-[#38d39f] hover:text-white border border-[#38d39f]/40 hover:border-rose-400/50 text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-full backdrop-blur-xs shadow-xs transition-all cursor-pointer"
                          >
                            {isTogglingThis ? (
                              <svg className="animate-spin h-2.5 w-2.5 text-white" fill="none" viewBox="0 0 24 24">
                                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                              </svg>
                            ) : (
                              <>
                                <span className="w-1.5 h-1.5 rounded-full bg-[#38d39f] group-hover/gal:bg-rose-400" />
                                <span className="group-hover/gal:hidden">Gallery</span>
                                <span className="hidden group-hover/gal:inline">Remove</span>
                              </>
                            )}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleToggleGalleryMembership(img);
                            }}
                            disabled={isTogglingThis}
                            title="Click to add directly to Public Gallery"
                            className="opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity duration-150 inline-flex items-center gap-1 bg-black/60 hover:bg-[#0f2922] text-white hover:text-[#38d39f] border border-white/20 hover:border-[#38d39f]/40 text-[9px] font-semibold px-1.5 py-0.5 rounded-full backdrop-blur-xs shadow-xs cursor-pointer"
                          >
                            {isTogglingThis ? (
                              <svg className="animate-spin h-2.5 w-2.5 text-white" fill="none" viewBox="0 0 24 24">
                                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                              </svg>
                            ) : (
                              <>
                                <svg className="w-2.5 h-2.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 4v16m8-8H4" />
                                </svg>
                                <span>Gallery</span>
                              </>
                            )}
                          </button>
                        )}
                      </div>

                      {/* Bottom-Left: Gallery Display Order Position */}
                      {img.inGallery && (
                        <span className="absolute bottom-2 left-2 bg-[#0f2922]/85 text-white text-[9px] font-bold px-1.5 py-0.5 rounded-md border border-[#38d39f]/30 backdrop-blur-xs flex items-center gap-0.5 shadow-2xs">
                          <span className="text-[#38d39f]">#</span>
                          {img.gallerySortOrder ?? 1}
                        </span>
                      )}
                    </div>

                    {/* Card Body */}
                    <div className="p-2.5 text-xs flex-1 flex flex-col justify-between">
                      <div>
                        <p className="font-semibold text-[#0f2922] truncate text-[11px]" title={img.label || img.url}>
                          {img.label || "Untitled Image"}
                        </p>
                        {img.inGallery && img.galleryCustomTitle && (
                          <p className="text-[10px] text-[#e8622a] font-medium truncate mt-0.5" title={img.galleryCustomTitle}>
                            Title: {img.galleryCustomTitle}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center justify-between text-[10px] text-[#718096] mt-2 pt-1.5 border-t border-[#f0f4f1]">
                        <span>{formattedDate}</span>
                        <span className="text-[#0f2922] font-semibold group-hover:text-[#e8622a] transition flex items-center gap-0.5">
                          Inspect
                          <svg className="w-2.5 h-2.5 group-hover:translate-x-0.5 transition-transform" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                          </svg>
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Sidebar Inspector / Asset Details Drawer */}
        <div className="space-y-4">
          {selectedAsset ? (
            <div className="bg-white rounded-xl border border-[#e2e8f0] shadow-2xs p-4 sm:p-5 space-y-4 sticky top-6 max-h-[calc(100vh-6rem)] overflow-y-auto">
              {/* Header */}
              <div className="flex items-center justify-between pb-3 border-b border-[#f0f4f1]">
                <div>
                  <div className="text-[#e8622a] text-[10px] uppercase tracking-wider font-bold">
                    ASSET INSPECTOR
                  </div>
                  <h3 className="text-xs font-semibold text-[#0f2922] truncate max-w-[200px]" title={selectedAsset.label || "Untitled"}>
                    {selectedAsset.label || "Untitled Asset"}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedAsset(null)}
                  className="text-[#718096] hover:text-[#0f2922] p-1.5 rounded-lg hover:bg-[#f7f8f5] transition cursor-pointer"
                  title="Close inspector"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>

              {/* Section A: Full Preview */}
              <div className="space-y-2">
                <div className="rounded-lg overflow-hidden border border-[#e2e8f0] bg-[#f8faf9] aspect-video relative group">
                  <img
                    src={selectedAsset.viewerUrl || selectedAsset.mediumUrl || selectedAsset.url}
                    alt={selectedAsset.label ?? ""}
                    decoding="async"
                    className="w-full h-full object-cover"
                  />
                  {isSafeHttpUrl(selectedAsset.url) && (
                    <a
                      href={selectedAsset.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="absolute bottom-2 right-2 bg-black/70 hover:bg-black text-white text-[10px] font-medium px-2 py-1 rounded transition flex items-center gap-1 shadow-xs backdrop-blur-xs"
                    >
                      <span>Open Full</span>
                      <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
                      </svg>
                    </a>
                  )}
                </div>
                {(selectedAsset.width || selectedAsset.height) && (
                  <div className="flex items-center justify-between text-[10px] text-[#718096] px-1">
                    <span>Resolution: {selectedAsset.width} × {selectedAsset.height} px</span>
                    <span className="capitalize">{selectedAsset.category} asset</span>
                  </div>
                )}
              </div>

              {/* Section B: Public Gallery Visibility & Settings */}
              <div className="bg-[#f0f9f4] p-3.5 rounded-xl border border-[#bbf7d0] space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[#0f2922] flex items-center gap-1.5">
                      <span className={`w-2 h-2 rounded-full ${selectedAsset.inGallery ? "bg-[#38d39f]" : "bg-gray-400"}`} />
                      <span>Show in Public Gallery</span>
                    </div>
                    <div className="text-[10px] text-[#4a5568] mt-0.5">
                      {selectedAsset.inGallery
                        ? "Active on website's /gallery page"
                        : "Hidden from public website gallery"}
                    </div>
                  </div>
                  {/* Toggle Button */}
                  <button
                    type="button"
                    disabled={isTogglingGallery}
                    onClick={() => void handleToggleGalleryMembership(selectedAsset)}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                      selectedAsset.inGallery ? "bg-[#e8622a]" : "bg-[#cbd5e1]"
                    }`}
                    role="switch"
                    aria-checked={Boolean(selectedAsset.inGallery)}
                    title={selectedAsset.inGallery ? "Remove from Public Gallery" : "Include in Public Gallery"}
                  >
                    <span
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                        selectedAsset.inGallery ? "translate-x-5" : "translate-x-0"
                      }`}
                    />
                  </button>
                </div>

                {/* Gallery Customization Details when active */}
                {selectedAsset.inGallery && (
                  <div className="pt-2.5 border-t border-[#bbf7d0]/70 space-y-2.5 text-xs">
                    {!isEditingGalleryDetails ? (
                      /* Default View Mode: Clean summary */
                      <div className="space-y-2">
                        <div className="bg-white/95 rounded-lg p-2.5 border border-[#bbf7d0] space-y-1.5 shadow-2xs">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] uppercase font-bold text-[#718096]">Public Title</span>
                            <span className="font-semibold text-xs text-[#0f2922] truncate max-w-[150px]" title={selectedAsset.galleryCustomTitle || selectedAsset.label || "Default Title"}>
                              {selectedAsset.galleryCustomTitle || selectedAsset.label || "Default Title"}
                            </span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] uppercase font-bold text-[#718096]">Display Position</span>
                            <div className="flex items-center gap-1.5">
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-bold bg-[#0f2922] text-[#38d39f]">
                                #{selectedAsset.gallerySortOrder ?? 1}
                              </span>
                              <span className="text-[10px] text-[#718096]">(Higher = Top)</span>
                            </div>
                          </div>
                        </div>

                        <div className="flex gap-2 pt-0.5">
                          <button
                            type="button"
                            onClick={() => {
                              setGalleryOrderInput(selectedAsset.gallerySortOrder ?? 1);
                              setGalleryTitleInput(selectedAsset.galleryCustomTitle ?? "");
                              setIsEditingGalleryDetails(true);
                            }}
                            className="flex-1 bg-[#0f2922] hover:bg-[#1a4a39] text-white text-xs font-semibold py-1.5 px-3 rounded-lg transition flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs"
                          >
                            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                            </svg>
                            <span>Edit Details</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setPreviewModalOpen(true)}
                            className="bg-white hover:bg-[#f7f8f5] border border-[#cbd5e1] text-[#0f2922] text-xs font-semibold py-1.5 px-3 rounded-lg transition cursor-pointer shadow-2xs"
                          >
                            Preview
                          </button>
                        </div>
                      </div>
                    ) : (
                      /* Active Edit Mode: Inputs with Save Changes & Cancel */
                      <div className="space-y-2">
                        <div>
                          <label className="block text-[10px] uppercase font-bold text-[#0f2922] mb-0.5">
                            Public Title (Optional Override)
                          </label>
                          <input
                            type="text"
                            value={galleryTitleInput}
                            onChange={(e) => setGalleryTitleInput(e.target.value)}
                            placeholder={selectedAsset.label || "Mountain Sunrise"}
                            className="w-full bg-white border border-[#cbd5e1] rounded-lg px-2.5 py-1 text-xs text-[#0f2922] focus:outline-none focus:border-[#0f2922]"
                          />
                        </div>

                        <div>
                          <label className="block text-[10px] uppercase font-bold text-[#0f2922] mb-1">
                            Gallery Display Position (Order #)
                          </label>
                          <div className="flex items-center gap-2">
                            <input
                              type="number"
                              min="1"
                              max={Math.max(1, galleryItemsCount)}
                              value={galleryOrderInput}
                              onChange={(e) => {
                                const raw = e.target.value;
                                if (raw === "") return;
                                const parsed = parseInt(raw, 10);
                                if (isNaN(parsed)) return;
                                const maxAllowed = Math.max(1, galleryItemsCount);
                                setGalleryOrderInput(Math.max(1, Math.min(parsed, maxAllowed)));
                              }}
                              onBlur={() => {
                                const maxAllowed = Math.max(1, galleryItemsCount);
                                setGalleryOrderInput((prev) => Math.max(1, Math.min(prev || 1, maxAllowed)));
                              }}
                              className="w-20 bg-white border border-[#cbd5e1] rounded-lg px-2.5 py-1 text-xs font-semibold text-[#0f2922] focus:outline-none focus:border-[#0f2922] shadow-2xs"
                            />
                            <span className="text-[10px] text-[#718096]">
                              1 to {galleryItemsCount} (Higher = displays on top)
                            </span>
                          </div>
                        </div>

                        <div className="flex gap-2 pt-1">
                          <button
                            type="button"
                            onClick={handleSaveGallerySettings}
                            disabled={isSavingGallerySettings}
                            className="flex-1 bg-[#0f2922] hover:bg-[#1a4a39] text-white text-xs font-semibold py-1.5 px-3 rounded-lg transition cursor-pointer disabled:opacity-50 shadow-2xs"
                          >
                            {isSavingGallerySettings ? "Saving..." : "Save Changes"}
                          </button>
                          <button
                            type="button"
                            onClick={() => setIsEditingGalleryDetails(false)}
                            className="bg-white hover:bg-[#f7f8f5] border border-[#cbd5e1] text-[#718096] text-xs font-semibold py-1.5 px-3 rounded-lg transition cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Section C: Asset Metadata & Original Category */}
              <div className="space-y-2">
                <span className="text-[10px] uppercase font-bold tracking-wider text-[#718096]">
                  METADATA & DETAILS
                </span>
                <div className="bg-[#f8faf9] p-3 rounded-lg border border-[#e2e8f0] space-y-2 text-[11px]">
                  <div className="flex justify-between items-start">
                    <span className="text-[#718096] shrink-0">Destinations:</span>
                    <div className="flex gap-1 flex-wrap justify-end">
                      {selectedAsset.destinations && selectedAsset.destinations.length > 0 ? (
                        selectedAsset.destinations.map((d) => (
                          <span
                            key={d.id}
                            className="font-semibold text-[10px] px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200"
                          >
                            {d.name}
                          </span>
                        ))
                      ) : selectedAsset.destinationName ? (
                        <span className="font-semibold text-[#0f2922]">
                          {selectedAsset.destinationName}
                        </span>
                      ) : (
                        <span className="text-[#a0aec0]">General / Unassigned</span>
                      )}
                    </div>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-[#718096]">Original Category:</span>
                    <span className="capitalize font-semibold text-[10px] px-2 py-0.5 rounded bg-white border border-[#e2e8f0] text-[#0f2922]">
                      {selectedAsset.category}
                    </span>
                  </div>
                  {selectedAsset.createdAt && (
                    <div className="flex justify-between pt-1 border-t border-[#e2e8f0]">
                      <span className="text-[#718096]">Uploaded:</span>
                      <span className="text-[#0f2922]">
                        {new Date(selectedAsset.createdAt).toLocaleDateString("en-IN", {
                          day: "numeric",
                          month: "short",
                          year: "numeric"
                        })}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Section D: Direct URL Copy Button */}
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(selectedAsset.url);
                  showToast("Image URL copied to clipboard.", "success");
                }}
                className="w-full bg-[#f8faf9] hover:bg-[#edf2f0] border border-[#e2e8f0] hover:border-[#0f2922] text-[#0f2922] text-xs font-semibold py-2 px-3 rounded-lg transition flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs"
              >
                <svg className="w-3.5 h-3.5 text-[#718096]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 5H6a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2v-1M8 5a2 2 0 002 2h2a2 2 0 002-2M8 5a2 2 0 012-2h2a2 2 0 012 2m0 0h2a2 2 0 012 2v3m2 4H10m0 0l3-3m-3 3l3 3" />
                </svg>
                <span>Copy Image URL</span>
              </button>

              {/* Section E: Active Entity References */}
              <div className="pt-2 border-t border-[#e2e8f0] space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[10px] uppercase font-bold tracking-wider text-[#718096]">
                    ACTIVE REFERENCES
                  </span>
                  <span className="bg-[#f8faf9] border border-[#e2e8f0] px-2 py-0.5 rounded-full text-[10px] font-bold text-[#0f2922]">
                    {loadingRefs ? "..." : `${assetRefs?.totalReferences || 0} items`}
                  </span>
                </div>

                {loadingRefs ? (
                  <p className="text-[11px] text-[#718096]">Checking where asset is used...</p>
                ) : !assetRefs || assetRefs.totalReferences === 0 ? (
                  <div className="bg-[#f8faf9] border border-[#e2e8f0] rounded-lg p-2.5 text-[11px] text-[#718096] flex items-center gap-2">
                    <svg className="w-4 h-4 text-emerald-600 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                    </svg>
                    <span>Not in active use. Safe to delete or modify.</span>
                  </div>
                ) : (
                  <div className="space-y-1.5 max-h-40 overflow-y-auto">
                    {assetRefs.references.map((r, i) => (
                      <div
                        key={i}
                        className="bg-[#f8faf9] border border-[#e2e8f0] rounded-lg p-2 text-[11px] flex items-center justify-between"
                      >
                        <div>
                          <span className="font-semibold text-[#0f2922]">{r.entityName || r.entityId}</span>
                          <span className="text-[#718096] block text-[10px] capitalize">
                            {r.entityType} ({r.relationship})
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Section F: Delete Action (Protected if referenced) */}
              <div className="pt-3 border-t border-[#e2e8f0]">
                {confirmDeleteOpen ? (
                  <div className="bg-red-50/95 border-2 border-red-200 rounded-xl p-3.5 space-y-2.5 text-xs shadow-xs">
                    <div className="flex items-start gap-2.5 text-rose-800">
                      <svg className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                      </svg>
                      <div>
                        <p className="font-bold text-rose-950 text-xs">Permanently delete this image?</p>
                        <p className="text-rose-700 text-[11px] mt-0.5">
                          Warning: This will permanently remove the file from cloud storage and the database. This action cannot be undone.
                        </p>
                      </div>
                    </div>
                    <div className="flex gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteOpen(false)}
                        className="flex-1 bg-white hover:bg-slate-50 border border-slate-300 text-[#0f2922] py-1.5 rounded-lg text-xs font-semibold cursor-pointer shadow-2xs transition"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={handleDeleteAsset}
                        disabled={isDeleting}
                        className="flex-1 bg-rose-600 hover:bg-rose-700 text-white py-1.5 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50 shadow-2xs transition flex items-center justify-center gap-1.5"
                      >
                        {isDeleting ? "Deleting..." : "Confirm Delete"}
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      if (assetRefs && assetRefs.totalReferences > 0) {
                        const inGalleryRef = assetRefs.references.some((r) => r.entityType === "gallery");
                        const msg = inGalleryRef
                          ? `Cannot delete: this image is currently in use by ${assetRefs.totalReferences} active entity (including Public Gallery). Remove it from the Gallery first.`
                          : `Cannot delete: this image is currently in use by ${assetRefs.totalReferences} active entity.`;
                        showToast(msg, "error");
                        return;
                      }
                      setConfirmDeleteOpen(true);
                    }}
                    className="w-full text-red-600 hover:text-red-700 hover:bg-red-50 border border-red-200 text-xs font-semibold py-2 px-3 rounded-lg transition cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                    </svg>
                    <span>Delete Asset</span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="bg-[#f8faf9] rounded-xl border border-dashed border-[#cbd5e1] p-10 text-center text-[#718096] text-xs space-y-2">
              <div className="w-10 h-10 rounded-full bg-white border border-[#e2e8f0] flex items-center justify-center mx-auto text-[#0f2922]">
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15 15l-2 5L9 9l11 4-5 2zm0 0l5 5M7.188 2.239l.777 2.897M5.136 7.965l-2.898-.777M13.95 4.05l-2.122 2.122m-5.657 5.656l-2.12 2.122" />
                </svg>
              </div>
              <p className="font-semibold text-[#0f2922]">No image selected</p>
              <p className="text-[11px] text-[#718096]">
                Click on any image card to inspect details, manage Public Gallery membership, or copy its URL.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
