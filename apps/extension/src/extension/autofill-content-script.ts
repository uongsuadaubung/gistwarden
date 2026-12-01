import {
  AccountItemSchema,
  type AutofillMatchingAccount,
  NotificationPayloadSchema,
  setLanguage,
} from "@gistwarden/domain";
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
  findPasswordAutofillStep,
  isCandidateLoginInput,
  isUntrustedIframe,
  isUsernameOnlyAutofillStep,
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
let resuming = false;
const currentDomain =
  window.location.hostname || getBaseDomain(window.location.href);

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (
    !isRecord(message) ||
    message.type !== "FILL_VAULT_ITEM" ||
    sender.id !== chrome.runtime.id ||
    isUntrustedIframe() ||
    !isRecord(message.account)
  ) {
    return false;
  }

  const accountResult = AccountItemSchema.safeParse(message.account);
  if (!accountResult.success || typeof accountResult.data.password !== "string") {
    return false;
  }
  const account = accountResult.data;

  isProgrammaticAutofilling = true;
  const filled = performAutofill(
    account.username,
    account.password,
    false,
    account.fields,
    account.totp,
  );
  if (filled) {
    void getLocalItem(STORAGE_KEY).then((storage) => {
      const settings = storage.isOk() && isRecord(storage.value)
        ? storage.value
        : {};
      copyAutofillTotp(account, settings);
    });
  }
  setTimeout(() => {
    isProgrammaticAutofilling = false;
  }, 500);
  if (filled) sendResponse({ success: true });
  return false;
});

function copyAutofillTotp(
  account: AutofillMatchingAccount,
  settings: Record<string, unknown>,
) {
  if (!account.totp || settings.autoCopyTotp === false) return;
  const result = generateTotpSafe(account.totp);
  if (result.isOk())
    void writeClipboardText(result.value, settings.clipboardClearSeconds);
}

async function resumeAutofill(input: HTMLInputElement): Promise<boolean> {
  if (
    resuming ||
    window !== window.top ||
    !document.hasFocus() ||
    findPasswordAutofillStep() !== input
  )
    return false;
  resuming = true;
  try {
    const result = await sendBackgroundMessage(checkAutofillSuggestionRoute, {
      continuation: { action: "resume" },
    });
    if (
      result.isErr() ||
      !result.value.success ||
      !document.hasFocus() ||
      findPasswordAutofillStep() !== input
    )
      return false;
    const account = result.value.payload.accounts?.[0];
    if (!account?.password) return false;
    closeInlineMenu?.();
    closeInlineMenu = undefined;
    ++focusRequest;
    const storage = await getLocalItem(STORAGE_KEY);
    const raw = storage.isOk() ? storage.value : null;
    if (
      !document.hasFocus() ||
      findPasswordAutofillStep() !== input ||
      !isRecord(raw) ||
      raw.autoSubmitOnAutofill !== true
    )
      return false;
    isProgrammaticAutofilling = true;
    try {
      const filled = performAutofill(
        account.username,
        account.password,
        true,
        account.fields,
        account.totp,
        input,
      );
      if (filled) copyAutofillTotp(account, raw);
      return filled;
    } finally {
      setTimeout(() => {
        isProgrammaticAutofilling = false;
      }, 500);
    }
  } finally {
    resuming = false;
  }
}

function watchForPasswordStep() {
  let frame = 0;
  let attempted: HTMLInputElement | undefined;
  const observer = new MutationObserver(check);
  function check() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const candidate = document.hasFocus()
        ? findPasswordAutofillStep()
        : undefined;
      if (!candidate || candidate === attempted) return;
      attempted = candidate;
      void resumeAutofill(candidate).then((filled) => {
        if (filled) observer.disconnect();
      });
    });
  }
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: [
      "type",
      "hidden",
      "style",
      "class",
      "disabled",
      "readonly",
    ],
  });
  setTimeout(() => {
    observer.disconnect();
    if (frame) cancelAnimationFrame(frame);
  }, 30_000);
  check();
}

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
  if (!isCurrent()) return;
  if (input.type === "password" && (await resumeAutofill(input))) return;
  if (!isCurrent()) return;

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
    const autoSubmit = settings.autoSubmitOnAutofill === true;
    const firstStep =
      autoSubmit && window === window.top && isUsernameOnlyAutofillStep(input);
    let result = await sendBackgroundMessage(checkAutofillSuggestionRoute, {
      domain: currentDomain,
      continuation: firstStep ? { action: "remember", itemId } : undefined,
    });
    const remembered = firstStep && result.isOk() && result.value.success;
    if (firstStep && !remembered && isCurrent()) {
      result = await sendBackgroundMessage(checkAutofillSuggestionRoute, {
        domain: currentDomain,
      });
    }
    if (!isCurrent() || result.isErr() || !result.value.success) return;
    const selected = result.value.payload.accounts?.find(
      (account) => account.itemId === itemId,
    );
    if (!selected || input.matches(":disabled, [readonly]")) return;
    try {
      isProgrammaticAutofilling = true;
      if (remembered) watchForPasswordStep();
      const filled = performAutofill(
        selected.username,
        selected.password,
        autoSubmit,
        selected.fields,
        selected.totp,
        input,
      );
      if (filled && !remembered) copyAutofillTotp(selected, settings);
    } finally {
      setTimeout(() => {
        isProgrammaticAutofilling = false;
      }, 500);
    }
  });
}

setupAutofillFocusMonitoring(suggestAutofill);
if (window === window.top) {
  const resumeVisiblePassword = () => {
    const candidate = findPasswordAutofillStep();
    if (candidate) void resumeAutofill(candidate);
  };
  window.addEventListener("focus", resumeVisiblePassword);
  window.addEventListener("load", resumeVisiblePassword, { once: true });
  resumeVisiblePassword();
}
function suggestForFocusedInput() {
  const focused = document.activeElement;
  if (focused instanceof HTMLInputElement && isCandidateLoginInput(focused)) {
    void suggestAutofill(focused);
  }
}
window.addEventListener("focus", suggestForFocusedInput);
suggestForFocusedInput();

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
