import { NotificationPayloadSchema, setLanguage } from "@gistwarden/domain";
import {
  checkAutofillSuggestionRoute,
  checkPendingNotificationRoute,
} from "@gistwarden/orchestrator";
import { writeClipboardText } from "@/core/clipboard-utils.ts";
import {
  MSG_CREDENTIALS_SUBMITTED,
  MSG_SHOW_NOTIFICATION_BAR,
  STORAGE_KEY,
} from "@/core/constants.ts";
import { getBaseDomain } from "@/core/domain-utils.ts";
import {
  notifyBackground,
  onExtensionMessage,
  sendBackgroundMessage,
} from "@/core/messaging.ts";
import { getLocalItem, isRecord } from "@/core/storage.ts";
import { generateTotpSafe } from "@/core/totp-utils.ts";
import {
  isCandidateLoginInput,
  isUntrustedIframe,
  performAutofill,
  type SubmittedCredentials,
  setupAutofillFocusMonitoring,
  setupFormSubmitMonitoring,
} from "@/extension/autofill-core.ts";
import { showAutofillInlineMenu } from "@/extension/autofill-inline-menu.ts";
import { showNotificationBar } from "@/features/notification/index.ts";

// Listen for messages from background script
onExtensionMessage((message) => {
  if (!isRecord(message)) return;

  if (message.type === MSG_SHOW_NOTIFICATION_BAR) {
    const parseRes = NotificationPayloadSchema.safeParse(message.payload);
    if (parseRes.success) {
      showNotificationBar(parseRes.data);
    }
  }
});

// Setup monitoring for form submit (skip untrusted cross-origin frames)
if (!isUntrustedIframe()) {
  setupFormSubmitMonitoring((creds: SubmittedCredentials) => {
    notifyBackground({
      type: MSG_CREDENTIALS_SUBMITTED,
      credentials: creds,
    });
  });
}

let closeInlineMenu: (() => void) | undefined;
let focusRequest = 0;
let isProgrammaticAutofilling = false;
const currentDomain =
  window.location.hostname || getBaseDomain(window.location.href);

async function suggestAutofill(input: HTMLInputElement) {
  closeInlineMenu?.();
  closeInlineMenu = undefined;
  if (
    isUntrustedIframe() ||
    isProgrammaticAutofilling ||
    input.matches(":disabled, [readonly]")
  )
    return;

  const request = ++focusRequest;
  const isCurrent = () =>
    request === focusRequest &&
    document.activeElement === input &&
    document.hasFocus() &&
    input.isConnected;
  const storageRes = await getLocalItem(STORAGE_KEY);
  const raw = storageRes.isOk() ? storageRes.value : null;
  const settings = isRecord(raw) ? raw : {};
  if (!isCurrent() || settings.showAutofillSuggestionsOnFocus === false) return;

  const msgRes = await sendBackgroundMessage(checkAutofillSuggestionRoute, {
    domain: currentDomain,
  });

  if (!isCurrent() || msgRes.isErr() || !msgRes.value.success) return;
  const accounts = msgRes.value.payload.accounts?.map(
    ({ itemId, name, username }) => ({ itemId, name, username }),
  );
  if (!accounts?.length) return;
  setLanguage(settings.language === "vi" ? "vi" : "en");
  closeInlineMenu = showAutofillInlineMenu(input, accounts, async (itemId) => {
    closeInlineMenu = undefined;
    isProgrammaticAutofilling = true;
    input.focus({ preventScroll: true });
    isProgrammaticAutofilling = false;
    // Recheck vault access and resolve the selected item at activation time.
    const result = await sendBackgroundMessage(checkAutofillSuggestionRoute, {
      domain: currentDomain,
    });
    if (!isCurrent() || result.isErr() || !result.value.success) return;
    const selected = result.value.payload.accounts?.find(
      (account) => account.itemId === itemId,
    );
    if (!selected || input.matches(":disabled, [readonly]")) return;
    try {
      isProgrammaticAutofilling = true;
      const filled = performAutofill(
        selected.username,
        selected.password,
        settings.autoSubmitOnAutofill !== false,
        selected.fields,
        selected.totp,
        input,
      );
      if (filled && selected.totp && settings.autoCopyTotp !== false) {
        const totpRes = generateTotpSafe(selected.totp);
        if (totpRes.isOk()) {
          writeClipboardText(totpRes.value);
        }
      }
    } finally {
      setTimeout(() => {
        isProgrammaticAutofilling = false;
      }, 500);
    }
  });
}

setupAutofillFocusMonitoring(suggestAutofill);
const focused = document.activeElement;
if (focused instanceof HTMLInputElement && isCandidateLoginInput(focused)) {
  void suggestAutofill(focused);
}

// Check if there is a pending notification bar for this tab upon page load
const checkPendingNotification = async () => {
  const msgRes = await sendBackgroundMessage(checkPendingNotificationRoute, {
    content: currentDomain,
  });
  if (msgRes.isOk() && msgRes.value.success) {
    const parseRes = NotificationPayloadSchema.safeParse(msgRes.value.payload);
    if (parseRes.success) {
      showNotificationBar(parseRes.data);
    }
  }
};
checkPendingNotification();
