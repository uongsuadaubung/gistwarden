import { clearDerivedKey } from "@gistwarden/orchestrator";
import { clearAlarm, createAlarm, hasAlarms, onAlarm } from "@/core/alarms.ts";
import {
  ALARM_NAME_VAULT_TIMEOUT,
  MSG_VAULT_LOCKED,
  MSG_VAULT_LOGGED_OUT,
  SESSION_KEY_DERIVED_KEY,
} from "@/core/constants.ts";
import { broadcastMessage } from "@/core/messaging.ts";
import {
  clearUnlockedSessionState,
  getExtensionSettings,
  getSessionItem,
  resetAccountSettings,
} from "@/core/storage.ts";
import {
  type ExtensionSettings,
  ExtensionSettingsSchema,
} from "@/core/storage-schemas.ts";
import { updateExtensionBadge } from "@/extension/background-badge.ts";

export async function updateTimeoutAlarm(): Promise<void> {
  if (!hasAlarms()) return;

  await clearAlarm(ALARM_NAME_VAULT_TIMEOUT);

  const settingsRes = await getExtensionSettings();
  if (settingsRes.isErr()) {
    return;
  }
  const settings = settingsRes.value;
  const minutes = Number(settings.vaultTimeout);
  if (minutes > 0) {
    const derivedKeyRes = await getSessionItem(SESSION_KEY_DERIVED_KEY);
    if (derivedKeyRes.isOk() && derivedKeyRes.value) {
      await createAlarm(ALARM_NAME_VAULT_TIMEOUT, { delayInMinutes: minutes });
    }
  }
}

async function applyVaultTimeout(settings: ExtensionSettings): Promise<void> {
  await clearDerivedKey();
  const result = await clearUnlockedSessionState();
  if (result.isErr()) {
    console.error("[Background] Failed to clear session items:", result.error);
  }

  if (settings.vaultTimeoutAction === "logout") {
    await resetAccountSettings(settings.vaultMode);
    await broadcastMessage({ type: MSG_VAULT_LOGGED_OUT });
  } else {
    await broadcastMessage({ type: MSG_VAULT_LOCKED });
  }
  await updateExtensionBadge(false);
}

export function setupAlarmsListener(): () => void {
  return onAlarm(async (alarm) => {
    if (alarm.name !== ALARM_NAME_VAULT_TIMEOUT) return;
    const settings = await getExtensionSettings();
    if (settings.isOk() && !(Number(settings.value.vaultTimeout) > 0)) return;
    await applyVaultTimeout(
      settings.unwrapOr(ExtensionSettingsSchema.parse({})),
    );
  });
}

export function setupSystemLockListener(): void {
  chrome.idle?.onStateChanged.addListener(async (state) => {
    if (state !== "locked") return;
    const settings = await getExtensionSettings();
    if (settings.isOk() && settings.value.vaultTimeout === "onSystemLock") {
      await applyVaultTimeout(settings.value);
    }
  });
}
