export const POPUP_WIDTH = 480;
export const POPUP_HEIGHT = 600;
export const POPOUT_HEIGHT = 660;
export const FIDO2_PROMPT_HEIGHT = 650;
export const APP_NAME = "Gistwarden";
export const OAUTH_CLIENT_ID = "Ov23liRxwWqLXD5AOkNW";
export const OAUTH_WORKER_URL = "https://gistwarden.uongsuadaubung.workers.dev";
export const FIREFOX_ADDON_SLUG = "gistwarden";
export const DEFAULT_GITHUB_API_BASE = "https://api.github.com";

// Chrome Local Storage Keys
export const STORAGE_KEY_ENCRYPTED_VAULT = "gistwarden_encrypted_vault";

// Chrome Session Storage Keys
export const SESSION_KEY_DERIVED_KEY = "derivedKey";
export const SESSION_KEY_VERIFICATION_IV = "verificationIv";
export const SESSION_KEY_VERIFICATION_CIPHERTEXT = "verificationCiphertext";
export const SESSION_KEY_SESSION_UNLOCKED = "sessionUnlocked";
export const SESSION_KEY_ENCRYPTED_VAULT = "encryptedVault";
export const SESSION_KEY_LAST_VIEW = "lastView";
export const SESSION_KEY_LAST_SELECTED_ITEM_ID = "lastSelectedItemId";
export const SESSION_KEY_SYNC_TOKEN = "syncToken";
export const SESSION_KEY_PENDING_SYNC_TOKEN = "pendingSyncToken";
export const SESSION_KEY_SESSION_INITIALIZED = "session_initialized";
export const SESSION_KEY_PENDING_FIDO2_REQUEST = "pending_fido2_request";

// IPC Message Types
export const MSG_START_SYNC_OAUTH = "START_SYNC_OAUTH";
export const MSG_GET_PENDING_FIDO2_REQUEST = "GET_PENDING_FIDO2_REQUEST";
export const MSG_RESOLVE_FIDO2_REQUEST = "RESOLVE_FIDO2_REQUEST";
export const MSG_REJECT_FIDO2_REQUEST = "REJECT_FIDO2_REQUEST";
export const MSG_UPLOAD_TO_GIST = "UPLOAD_TO_GIST";
export const MSG_DELETE_GIST = "DELETE_GIST";
export const MSG_DOWNLOAD_FROM_GIST = "DOWNLOAD_FROM_GIST";
export const MSG_USER_ACTIVITY = "USER_ACTIVITY";
export const MSG_VALIDATE_TOKEN = "VALIDATE_TOKEN";
export const MSG_VAULT_LOCKED = "VAULT_LOCKED";
export const MSG_VAULT_LOGGED_OUT = "VAULT_LOGGED_OUT";
export const MSG_VAULT_ITEMS_UPDATED = "VAULT_ITEMS_UPDATED";
export const MSG_FIDO2_CREDENTIAL_CREATION_REQUEST =
  "FIDO2_CREDENTIAL_CREATION_REQUEST";
export const MSG_FIDO2_CREDENTIAL_GET_REQUEST = "FIDO2_CREDENTIAL_GET_REQUEST";
export const MSG_FIDO2_HEARTBEAT = "FIDO2_HEARTBEAT";
export const MSG_CREDENTIALS_SUBMITTED = "CREDENTIALS_SUBMITTED";
export const MSG_SHOW_NOTIFICATION_BAR = "SHOW_NOTIFICATION_BAR";
export const MSG_SAVE_CREDENTIAL_ACTION = "SAVE_CREDENTIAL_ACTION";
export const MSG_CHECK_PENDING_NOTIFICATION = "CHECK_PENDING_NOTIFICATION";
export const MSG_CHECK_AUTOFILL_SUGGESTION = "CHECK_AUTOFILL_SUGGESTION";
export const MSG_FILL_VAULT_ITEM = "FILL_VAULT_ITEM";
export const STORAGE_KEY_UNAPPROVED_PENDING_LOGINS =
  "unapproved_pending_logins";

// Browser Session Storage Keys
export const SESSION_KEY_VAULT_SEARCH_QUERY = "vault_search_query";
export const SESSION_KEY_SHOW_FILTER_PANEL = "showFilterPanel";
export const SESSION_KEY_SELECTED_FILTER_TYPE = "selectedFilterType";
export const SESSION_KEY_SELECTED_FOLDER_ID = "selectedFolderId";

// Local Vault Storage Keys & IPC Messages
export const STORAGE_KEY_LOCAL_VAULT_PAYLOAD = `${APP_NAME.toLowerCase()}_local_vault_payload`;
export const STORAGE_KEY_LOCAL_ACCOUNT_SETTINGS = `${APP_NAME.toLowerCase()}_local_storage_account_settings`;
export const STORAGE_KEY_LOCAL_PASSWORD_HISTORY = `${APP_NAME.toLowerCase()}_local_storage_password_history`;
export const MSG_UPLOAD_TO_LOCAL = "UPLOAD_TO_LOCAL";
export const MSG_DOWNLOAD_FROM_LOCAL = "DOWNLOAD_FROM_LOCAL";
export const MSG_DELETE_LOCAL_VAULT = "DELETE_LOCAL_VAULT";

// Browser Local Storage Keys
export const STORAGE_KEY_EXTENSION_SETTINGS = `${APP_NAME.toLowerCase()}_extension_settings`;
export const STORAGE_KEY_ACCOUNT_SETTINGS = `${APP_NAME.toLowerCase()}_account_settings`;
export const STORAGE_KEY_SELF_HOSTED_ACCOUNT_SETTINGS = `${APP_NAME.toLowerCase()}_self_hosted_account_settings`;
export const STORAGE_KEY = STORAGE_KEY_EXTENSION_SETTINGS; // Backward compatibility fallback
export const LOCAL_STORAGE_KEY_THEME = `${APP_NAME.toLowerCase()}_theme`;
export const STORAGE_KEY_PASSWORD_HISTORY = `${APP_NAME.toLowerCase()}_password_history`;

// SolidJS Store Keys
export const STORE_KEY_TOAST_MESSAGE = "toastMessage";
export const STORE_KEY_TOAST_TYPE = "toastType";
export const STORE_KEY_GLOBAL_LOADING = "globalLoading";
export const STORE_KEY_GLOBAL_LOADING_TEXT = "globalLoadingText";
export const STORE_KEY_THEME = "theme";
export const STORE_KEY_VIEW = "view";
export const STORE_KEY_IS_LOCKED = "isLocked";
export const STORE_KEY_VAULT_ITEMS = "vaultItems";
export const STORE_KEY_SELECTED_ITEM = "selectedItem";
export const STORE_KEY_SALT = "salt";
export const STORE_KEY_LAST_SYNC = "lastSync";
export const STORE_KEY_IS_LOADED = "isLoaded";
export const STORE_KEY_SYNCING = "syncing";
export const STORE_KEY_SYNC_ERROR = "syncError";
export const STORE_KEY_CONFIRM_MODAL = "confirmModal";
export const STORE_KEY_REPROMPT_MODAL = "repromptModal";
export const STORE_KEY_LANGUAGE = "language";
export const STORE_KEY_TIME_OFFSET = "timeOffset";
export const STORE_KEY_ENABLE_PAGE_ANIMATIONS = "enablePageAnimations";

// Alarm Names
export const ALARM_NAME_VAULT_TIMEOUT = "vaultTimeout";

// Session Keys cleared on Lock / Timeout / Logout
export const SESSION_KEYS_ON_LOCK = [
  SESSION_KEY_DERIVED_KEY,
  SESSION_KEY_SESSION_UNLOCKED,
  SESSION_KEY_VERIFICATION_IV,
  SESSION_KEY_VERIFICATION_CIPHERTEXT,
  SESSION_KEY_SYNC_TOKEN,
  SESSION_KEY_PENDING_SYNC_TOKEN,
  SESSION_KEY_ENCRYPTED_VAULT,
  SESSION_KEY_LAST_VIEW,
  SESSION_KEY_LAST_SELECTED_ITEM_ID,
] as const;
