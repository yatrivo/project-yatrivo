declare module "libheif-js/wasm-bundle" {
  export interface HeifDisplayData {
    data: Uint8ClampedArray;
    width: number;
    height: number;
  }

  export interface HeifImage {
    get_width(): number;
    get_height(): number;
    is_primary?(): boolean;
    has_alpha_channel?(): boolean;
    display(
      imageData: HeifDisplayData,
      callback: (displayData: HeifDisplayData | null) => void
    ): void;
    free(): void;
  }

  export interface HeifDecoderInstance {
    decoder?: {
      delete(): void;
    } | null;
    decode(buffer: Buffer | Uint8Array): HeifImage[];
  }

  export interface LibheifWasmModule {
    ready?: Promise<void>;
    HeifDecoder: new () => HeifDecoderInstance;
  }

  const libheif: LibheifWasmModule;
  export default libheif;
}
