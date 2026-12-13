/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Build-time showcase flag: the showcases are enabled unless this is `off`. */
  readonly VITE_SHOWCASE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
