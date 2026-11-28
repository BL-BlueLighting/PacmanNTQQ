export const PROJECT_NAME = "PacmanNTQQ";
export const CLI_NAME = "pacntqq";
export const SCHEMA_VERSION = 1;
export const API_VERSION = "1.0";
export const INDEX_FILE_NAME = "plugins.json";
export const MANIFEST_FILE_NAME = "manifest.json";
export const HOST_CONFIG_FILE_NAME = "host.json";
export const RUNTIME_CONFIG_FILE_NAME = "runtime.json";
export const PRIVACY_LOCK_FILE_NAME = "privacy-lock.json";
export const DEFAULT_SCHEME = "pacntqq";
export const OFFICIAL_INDEX_URL =
  "https://raw.githubusercontent.com/BL-BlueLighting/PacmanNTQQ/main/plugins.json";
export const EXIT_PRIVACY_VIOLATION = 86;
export const EXIT_MONITOR_FAILED = 87;

/**
 * Prefix used for IPC messages that belong to PacmanNTQQ. Plugin-provided IPC
 * channels are namespaced under this prefix as well.
 */
export const IPC_CHANNEL = "pacntqq:bridge";
export const IPC_EVENT = "pacntqq:event";
export const IPC_BOOTSTRAP = "pacntqq:bootstrap";
export const SYSTEM_PLUGIN = "__system__";
export const BRIDGE_KEY = "__pacntqq";
