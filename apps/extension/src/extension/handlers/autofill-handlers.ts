import {
  type CheckAutofillSuggestionMsg,
  type CheckAutofillSuggestionResponse,
  type CheckPendingNotificationMsg,
  type CheckPendingNotificationResponse,
  type CredentialsSubmittedMsg,
  type SaveCredentialActionMsg,
  type SaveCredentialActionResponse,
  getBaseDomain,
  isRecord,
} from "@gistwarden/domain";
import {
  checkAutofillSuggestionRoute,
  checkAutofillSuggestionUseCase,
  checkPendingNotificationRoute,
  credentialsSubmittedRoute,
  fillVaultItemRoute,
  pendingNotificationManager,
  processSubmittedCredentialsUseCase,
  sendMessageToTab,
  type SimpleSuccessResponse,
  saveCredentialActionRoute,
  saveCredentialActionUseCase,
} from "@gistwarden/orchestrator";
import type {
  MessageContext,
  MessageRouter,
} from "@/extension/message-router.ts";
import { getExtensionSettings } from "@/core/storage.ts";

const continuationLifetime = 30_000;
const resumingTabs = new Set<number>();

function continuationKey(tabId: number): string {
  return `autofill-continuation:${tabId}`;
}

async function handleAutofillContinuation(
  action: NonNullable<CheckAutofillSuggestionMsg["continuation"]>,
  sender: chrome.runtime.MessageSender | undefined,
): Promise<CheckAutofillSuggestionResponse> {
  const unavailable = { success: false, reason: "no_matches" } as const;
  const tabId = sender?.tab?.id;
  const url = sender?.url;
  if (
    tabId === undefined ||
    sender?.frameId !== 0 ||
    !url ||
    !chrome.storage.session
  ) {
    return unavailable;
  }
  const source = new URL(url);
  if (source.protocol !== "https:" && source.protocol !== "http:")
    return unavailable;
  const origin = source.origin;
  const key = continuationKey(tabId);
  if (action.action === "remember") {
    const settings = await getExtensionSettings();
    if (settings.isErr() || !settings.value.autoSubmitOnAutofill)
      return unavailable;
    const result = await checkAutofillSuggestionUseCase(url);
    const matches =
      result.success &&
      result.payload.accounts?.some(
        (item) =>
          item.itemId === action.itemId && item.username && item.password,
      );
    if (!matches) return unavailable;
    await chrome.storage.session.set({
      [key]: {
        itemId: action.itemId,
        origin,
        expires: Date.now() + continuationLifetime,
      },
    });
    return result;
  }
  if (resumingTabs.has(tabId)) return unavailable;
  resumingTabs.add(tabId);
  try {
    const pending = (await chrome.storage.session.get(key))[key];
    if (!isRecord(pending)) return unavailable;
    if (
      typeof pending.expires !== "number" ||
      pending.expires <= Date.now() ||
      pending.origin !== origin
    ) {
      await chrome.storage.session.remove(key);
      return unavailable;
    }
    await chrome.storage.session.remove(key);
    const settings = await getExtensionSettings();
    if (settings.isErr() || !settings.value.autoSubmitOnAutofill)
      return unavailable;
    const result = await checkAutofillSuggestionUseCase(url);
    if (!result.success) return result;
    const account = result.payload.accounts?.find(
      (item) => item.itemId === pending.itemId,
    );
    if (!account?.password) return unavailable;
    return {
      success: true,
      payload: {
        actionType: "autofill",
        domain: url,
        username: account.username,
        accounts: [account],
      },
    };
  } finally {
    resumingTabs.delete(tabId);
  }
}

export async function handleSaveCredentialAction(
  rawPayload: unknown,
): Promise<boolean> {
  return await saveCredentialActionUseCase(rawPayload);
}

export async function handleCheckAutofillSuggestion(
  payload: CheckAutofillSuggestionMsg,
  context?: MessageContext,
): Promise<CheckAutofillSuggestionResponse> {
  if (payload.continuation) {
    return await handleAutofillContinuation(
      payload.continuation,
      context?.sender,
    );
  }
  if (!payload.domain) {
    return { success: false, reason: "invalid_domain" };
  }

  if (context && !context.isExtensionSender) {
    const senderUrl = context.sender.url || context.sender.tab?.url;
    if (!senderUrl) {
      return { success: false, reason: "invalid_domain" };
    }
    const senderBaseDomain = getBaseDomain(senderUrl);
    const requestedBaseDomain = getBaseDomain(payload.domain);
    if (!senderBaseDomain || senderBaseDomain !== requestedBaseDomain) {
      console.warn(
        `[Autofill] Rejected domain spoofing attempt: sender=${senderBaseDomain}, requested=${requestedBaseDomain}`,
      );
      return { success: false, reason: "invalid_domain" };
    }
    // URL-based matching must use the actual document URL, not the caller's hint.
    return await checkAutofillSuggestionUseCase(senderUrl);
  }

  return await checkAutofillSuggestionUseCase(payload.domain);
}

export async function handleCheckPendingNotification(
  _payload: CheckPendingNotificationMsg,
  context: MessageContext,
): Promise<CheckPendingNotificationResponse> {
  if (context.sender.tab && context.sender.tab.id !== undefined) {
    const pending = await pendingNotificationManager.getTabNotification(
      context.sender.tab.id,
    );
    if (pending && Date.now() - pending.timestamp < 120000) {
      await pendingNotificationManager.deleteTabNotification(
        context.sender.tab.id,
      );
      return { success: true, payload: pending.payload };
    }
  }
  const globalPending =
    await pendingNotificationManager.getGlobalNotification();
  if (globalPending && Date.now() - globalPending.timestamp < 120000) {
    const payload = globalPending.payload;
    await pendingNotificationManager.setGlobalNotification(null);
    return { success: true, payload };
  }
  return { success: false };
}

export async function handleFillVaultItem(
  payload: { tabId: number; tabUrl: string; itemId: string },
  context: MessageContext,
): Promise<{ success: boolean }> {
  if (!context.isExtensionSender) return { success: false };
  try {
    const [tab, activeTabs] = await Promise.all([
      chrome.tabs.get(payload.tabId),
      chrome.tabs.query({ active: true, lastFocusedWindow: true }),
    ]);
    if (
      !tab.url ||
      tab.url !== payload.tabUrl ||
      activeTabs[0]?.id !== tab.id ||
      !/^https?:\/\//i.test(tab.url)
    ) {
      return { success: false };
    }

    const suggestion = await checkAutofillSuggestionUseCase(tab.url);
    if (!suggestion.success) return { success: false };
    const account = suggestion.payload.accounts?.find(
      (candidate) => candidate.itemId === payload.itemId,
    );
    if (!account) return { success: false };

    // Vault decryption may take long enough for the page to navigate. Re-check the
    // live tab immediately before forwarding the selected credential.
    const [liveTab, liveActiveTabs] = await Promise.all([
      chrome.tabs.get(payload.tabId),
      chrome.tabs.query({ active: true, lastFocusedWindow: true }),
    ]);
    if (
      liveTab.url !== payload.tabUrl ||
      liveActiveTabs[0]?.id !== payload.tabId
    ) {
      return { success: false };
    }

    const sent = await sendMessageToTab(payload.tabId, {
      type: "FILL_VAULT_ITEM",
      account,
    });
    if (sent.isErr() || !isRecord(sent.value)) return { success: false };
    return { success: sent.value.success === true };
  } catch {
    return { success: false };
  }
}

export async function handleCredentialsSubmitted(
  payload: CredentialsSubmittedMsg,
  context: MessageContext,
): Promise<SimpleSuccessResponse> {
  if (context.sender.tab && context.sender.tab.id !== undefined) {
    if (!context.isExtensionSender && isRecord(payload.credentials)) {
      const senderUrl = context.sender.url || context.sender.tab.url;
      if (senderUrl) {
        const senderBaseDomain = getBaseDomain(senderUrl);
        const credsDomain =
          typeof payload.credentials.domain === "string"
            ? getBaseDomain(payload.credentials.domain)
            : typeof payload.credentials.url === "string"
              ? getBaseDomain(payload.credentials.url)
              : "";
        if (!senderBaseDomain || senderBaseDomain !== credsDomain) {
          console.warn(
            `[Autofill] Rejected mismatched credentials submitted: sender=${senderBaseDomain}, creds=${credsDomain}`,
          );
          return { success: true };
        }
      }
    }
    await processSubmittedCredentialsUseCase(
      payload.credentials,
      context.sender.tab.id,
    );
  }
  return { success: true };
}

export async function handleSaveCredentialActionRoute(
  payload: SaveCredentialActionMsg,
  context: MessageContext,
): Promise<SaveCredentialActionResponse> {
  if (context.sender.tab && context.sender.tab.id !== undefined) {
    await pendingNotificationManager.deleteTabNotification(
      context.sender.tab.id,
    );
  }
  await pendingNotificationManager.setGlobalNotification(null);

  if (payload.choice === "confirm") {
    const ok = await handleSaveCredentialAction(payload.payload);
    return { success: ok };
  }
  return { success: true };
}

export function registerAutofillRoutes(router: MessageRouter): void {
  chrome.tabs?.onRemoved?.addListener((tabId) => {
    void chrome.storage.session?.remove(continuationKey(tabId));
  });
  router
    .register(checkAutofillSuggestionRoute, handleCheckAutofillSuggestion)
    .register(fillVaultItemRoute, handleFillVaultItem)
    .register(checkPendingNotificationRoute, handleCheckPendingNotification)
    .register(credentialsSubmittedRoute, handleCredentialsSubmitted)
    .register(saveCredentialActionRoute, handleSaveCredentialActionRoute);
}
