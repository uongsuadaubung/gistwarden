import {
  afterEach,
  beforeEach,
  describe,
  expect,
  mock,
  spyOn,
  test,
} from "bun:test";
import {
  encryptData,
  MSG_VAULT_LOCKED,
  MSG_VAULT_LOGGED_OUT,
  SESSION_KEY_DERIVED_KEY,
  SESSION_KEY_ENCRYPTED_VAULT,
  STORAGE_KEY_EXTENSION_SETTINGS,
  STORAGE_KEY_LOCAL_ACCOUNT_SETTINGS,
  UriMatchMode,
  VaultItemBuilder,
} from "@gistwarden/domain";
import {
  checkAutofillSuggestionRoute,
  fillVaultItemRoute,
  fido2CredentialCreationRoute,
  fido2CredentialGetRoute,
  pendingNotificationManager,
  processSubmittedCredentialsUseCase,
  vaultSecurityContext,
} from "@gistwarden/orchestrator";
import {
  getExtensionSettings,
  getSessionItem,
  setSessionItem,
  updateExtensionSettings,
} from "@gistwarden/repository";
import {
  setupSystemLockListener,
  updateTimeoutAlarm,
} from "../apps/extension/src/extension/background-alarms.ts";
import { registerAutofillRoutes } from "../apps/extension/src/extension/handlers/autofill-handlers.ts";
import { registerFido2Routes } from "../apps/extension/src/extension/handlers/fido2-handlers.ts";
import { MessageRouter } from "../apps/extension/src/extension/message-router.ts";

function storageArea() {
  const data = new Map<string, unknown>();
  return {
    clear: async () => {
      data.clear();
    },
    get: async (key: string) => ({ [key]: structuredClone(data.get(key)) }),
    set: async (items: Record<string, unknown>) => {
      for (const [key, value] of Object.entries(items))
        data.set(key, structuredClone(value));
    },
    remove: async (keys: string | string[]) => {
      for (const key of [keys].flat()) data.delete(key);
    },
  };
}

describe("Extension autofill settings and continuation", () => {
  const tabId = 42;
  const usernameUrl = "https://example.com/username";
  const passwordUrl = "https://example.com/password";
  const primary = VaultItemBuilder.login()
    .setUsername("primary@example.com")
    .setPassword("test-primary-password")
    .addUri(usernameUrl, UriMatchMode.Exact)
    .addUri(passwordUrl, UriMatchMode.Exact)
    .build();
  const selectedUsername = "selected@example.com";
  const selected = VaultItemBuilder.login()
    .setUsername(selectedUsername)
    .setPassword("test-selected-password")
    .addUri(usernameUrl, UriMatchMode.Exact)
    .addUri(passwordUrl, UriMatchMode.Exact)
    .build();
  const sender = (url: string, id = tabId): chrome.runtime.MessageSender => ({
    url,
    frameId: 0,
    tab: { id, url, active: true } as chrome.tabs.Tab,
  });
  const openPrompt = mock(() => {
    pendingNotificationManager.resolveFido2Callback({
      success: false,
      error: "Canceled",
    });
  });
  let previousChrome: PropertyDescriptor | undefined;
  let local: ReturnType<typeof storageArea>;
  let idleListener:
    ((state: `${chrome.idle.IdleState}`) => Promise<void>) | undefined;
  const sendMessage = mock(async (_message: unknown) => {});
  const createAlarm = mock(async () => {});
  const clearAlarm = mock(async () => true);

  beforeEach(async () => {
    previousChrome = Object.getOwnPropertyDescriptor(globalThis, "chrome");
    local = storageArea();
    openPrompt.mockClear();
    sendMessage.mockClear();
    createAlarm.mockClear();
    clearAlarm.mockClear();
    idleListener = undefined;
    Object.defineProperty(globalThis, "chrome", {
      configurable: true,
      value: {
        runtime: {
          id: "test-extension",
          sendMessage,
          getURL: (path: string) => `chrome-extension://test-extension/${path}`,
        },
        storage: { local, session: storageArea() },
        alarms: { create: createAlarm, clear: clearAlarm },
        idle: {
          onStateChanged: {
            addListener: (listener: typeof idleListener) => {
              idleListener = listener;
            },
          },
        },
        windows: { create: openPrompt },
      },
    });
    await vaultSecurityContext.lock();
    await pendingNotificationManager.clearAll();
  });

  afterEach(async () => {
    try {
      await pendingNotificationManager.clearAll();
      await vaultSecurityContext.lock();
    } finally {
      if (previousChrome)
        Object.defineProperty(globalThis, "chrome", previousChrome);
      else Reflect.deleteProperty(globalThis, "chrome");
    }
  });

  async function unlockTestVault() {
    const key = await crypto.subtle.generateKey(
      { name: "AES-GCM", length: 256 },
      true,
      ["encrypt", "decrypt"],
    );
    const encrypted = (
      await encryptData(JSON.stringify([primary, selected]), key)
    )._unsafeUnwrap();
    (
      await setSessionItem(
        SESSION_KEY_ENCRYPTED_VAULT,
        JSON.stringify(encrypted),
      )
    )._unsafeUnwrap();
    await vaultSecurityContext.setUnlockedKey(key);
  }

  test("system-lock timeout ignores idle and active states, and clears the unlocked vault", async () => {
    await unlockTestVault();
    await local.set({
      [STORAGE_KEY_LOCAL_ACCOUNT_SETTINGS]: {
        masterPasswordConfig: { salt: "test-salt" },
      },
    });
    setupSystemLockListener();
    if (!idleListener) throw new Error("Idle listener was not registered");
    await idleListener("locked");
    expect(await vaultSecurityContext.getKey()).not.toBeNull();

    (
      await updateExtensionSettings({
        vaultTimeout: "onSystemLock",
        vaultMode: "local_storage",
      })
    )._unsafeUnwrap();
    await updateTimeoutAlarm();
    expect(clearAlarm).toHaveBeenCalledTimes(1);
    expect(createAlarm).not.toHaveBeenCalled();
    await idleListener("idle");
    await idleListener("active");
    expect(sendMessage).not.toHaveBeenCalled();
    expect(await vaultSecurityContext.getKey()).not.toBeNull();

    await idleListener("locked");
    expect(await vaultSecurityContext.getKey()).toBeNull();
    expect(
      (await getSessionItem(SESSION_KEY_DERIVED_KEY))._unsafeUnwrap(),
    ).toBeUndefined();
    expect(
      (await getSessionItem(SESSION_KEY_ENCRYPTED_VAULT))._unsafeUnwrap(),
    ).toBeUndefined();
    expect(sendMessage).toHaveBeenCalledWith({ type: MSG_VAULT_LOCKED });
    expect(
      (await local.get(STORAGE_KEY_LOCAL_ACCOUNT_SETTINGS))[
        STORAGE_KEY_LOCAL_ACCOUNT_SETTINGS
      ],
    ).toBeDefined();
  });

  test("system-lock timeout logs out when configured to do so", async () => {
    await unlockTestVault();
    await local.set({
      [STORAGE_KEY_LOCAL_ACCOUNT_SETTINGS]: {
        masterPasswordConfig: { salt: "test-salt" },
      },
    });
    (
      await updateExtensionSettings({
        vaultTimeout: "onSystemLock",
        vaultTimeoutAction: "logout",
        vaultMode: "local_storage",
      })
    )._unsafeUnwrap();
    setupSystemLockListener();
    if (!idleListener) throw new Error("Idle listener was not registered");
    await idleListener("locked");
    expect(await vaultSecurityContext.getKey()).toBeNull();
    expect(
      (await local.get(STORAGE_KEY_LOCAL_ACCOUNT_SETTINGS))[
        STORAGE_KEY_LOCAL_ACCOUNT_SETTINGS
      ],
    ).toBeUndefined();
    expect(sendMessage).toHaveBeenCalledWith({ type: MSG_VAULT_LOGGED_OUT });
  });

  test("defaults and saved values are restored from storage", async () => {
    expect((await getExtensionSettings())._unsafeUnwrap()).toMatchObject({
      askToSaveAndUsePasskeys: true,
      askToAddLogin: true,
      askToUpdateLogin: true,
      autoSubmitOnAutofill: false,
      clipboardClearSeconds: 300,
    });
    await local.set({
      [STORAGE_KEY_EXTENSION_SETTINGS]: {
        showAutofillSuggestionsOnFocus: false,
        autoSubmitOnAutofill: true,
      },
    });
    (
      await updateExtensionSettings({
        clipboardClearSeconds: 20,
        askToAddLogin: false,
      })
    )._unsafeUnwrap();
    expect((await getExtensionSettings())._unsafeUnwrap()).toMatchObject({
      autoSubmitOnAutofill: true,
      clipboardClearSeconds: 20,
      askToAddLogin: false,
      askToUpdateLogin: true,
    });
    expect((await getExtensionSettings())._unsafeUnwrap()).not.toHaveProperty(
      "showAutofillSuggestionsOnFocus",
    );
  });

  test("new-login and password-update prompts can be disabled independently", async () => {
    await unlockTestVault();
    const submit = (username: string) =>
      processSubmittedCredentialsUseCase(
        {
          username,
          password: "test-changed-password",
          domain: "example.com",
          url: passwordUrl,
        },
        tabId,
      );
    (await updateExtensionSettings({ askToAddLogin: false }))._unsafeUnwrap();
    await submit("new@example.com");
    expect(
      await pendingNotificationManager.getTabNotification(tabId),
    ).toBeUndefined();
    await submit(selectedUsername);
    expect(
      await pendingNotificationManager.getTabNotification(tabId),
    ).toMatchObject({
      payload: { actionType: "update", itemId: selected.id },
    });
    await pendingNotificationManager.clearAll();

    (
      await updateExtensionSettings({
        askToAddLogin: true,
        askToUpdateLogin: false,
      })
    )._unsafeUnwrap();
    await submit(selectedUsername);
    expect(
      await pendingNotificationManager.getTabNotification(tabId),
    ).toBeUndefined();
    await submit("new@example.com");
    expect(
      await pendingNotificationManager.getTabNotification(tabId),
    ).toMatchObject({
      payload: { actionType: "add" },
    });
  });

  test("passkey create and get open the prompt by default and delegate to the browser when disabled", async () => {
    const router = new MessageRouter().use(registerFido2Routes);
    for (const route of [
      fido2CredentialCreationRoute,
      fido2CredentialGetRoute,
    ]) {
      const result = await router.handleMessage(
        { type: route.type, data: {} },
        sender(passwordUrl),
      );
      expect(result.response).toEqual({ success: false, error: "Canceled" });
    }
    expect(openPrompt).toHaveBeenCalledTimes(2);
    (
      await updateExtensionSettings({ askToSaveAndUsePasskeys: false })
    )._unsafeUnwrap();
    for (const route of [
      fido2CredentialCreationRoute,
      fido2CredentialGetRoute,
    ]) {
      const result = await router.handleMessage(
        { type: route.type, data: {} },
        sender(passwordUrl),
      );
      expect(result.response).toEqual({ success: false, error: "fallback" });
    }
    expect(openPrompt).toHaveBeenCalledTimes(2);
  });

  test("inline suggestions honor exact URLs using the actual sender page", async () => {
    await unlockTestVault();
    const router = new MessageRouter().use(registerAutofillRoutes);
    const suggest = (url: string, domain: string) =>
      router.handleMessage(
        { type: checkAutofillSuggestionRoute.type, domain },
        sender(url),
      );

    expect((await suggest(passwordUrl, "example.com")).response).toMatchObject({
      success: true,
      payload: {
        accounts: expect.arrayContaining([
          {
            itemId: selected.id,
            name: expect.any(String),
            username: selectedUsername,
            password: selected.login.password,
            fields: [],
            totp: "",
          },
        ]),
      },
    });
    expect(
      (await suggest("https://example.com/other", passwordUrl)).response,
    ).toEqual({
      success: false,
      reason: "no_matches",
    });
    (
      await updateExtensionSettings({ excludedDomains: ["example.com"] })
    )._unsafeUnwrap();
    expect((await suggest(passwordUrl, "example.com")).response).toEqual({
      success: false,
      reason: "excluded_domain",
    });
  });

  test("popup fill revalidates its tab and URL and sends only a matched vault item", async () => {
    await unlockTestVault();
    const targetTab = {
      id: tabId,
      url: passwordUrl,
      active: true,
    } as chrome.tabs.Tab;
    const getTab = mock(async () => targetTab);
    const queryTabs = mock(async () => [targetTab]);
    const deliverToTab = mock(async () => ({ success: true }));
    Object.assign(chrome, {
      tabs: { get: getTab, query: queryTabs, sendMessage: deliverToTab },
    });
    const router = new MessageRouter().use(registerAutofillRoutes);
    const popupSender: chrome.runtime.MessageSender = {
      id: "test-extension",
      url: "chrome-extension://test-extension/popup.html",
    };
    const fill = (tabUrl: string, itemId: string = selected.id) =>
      router.handleMessage(
        {
          type: fillVaultItemRoute.type,
          tabId,
          tabUrl,
          itemId,
        },
        popupSender,
      );

    expect((await fill(passwordUrl)).response).toEqual({ success: true });
    expect(deliverToTab).toHaveBeenCalledWith(tabId, {
      type: "FILL_VAULT_ITEM",
      account: expect.objectContaining({
        itemId: selected.id,
        username: selectedUsername,
        password: selected.login.password,
      }),
    });

    deliverToTab.mockClear();
    targetTab.url = "https://example.com/other";
    expect((await fill(passwordUrl)).response).toEqual({ success: false });
    expect(deliverToTab).not.toHaveBeenCalled();

    targetTab.url = passwordUrl;
    queryTabs.mockResolvedValue([]);
    expect((await fill(passwordUrl)).response).toEqual({ success: false });
    expect(deliverToTab).not.toHaveBeenCalled();

    queryTabs.mockResolvedValue([targetTab]);
    expect((await fill(passwordUrl, "not-a-matching-vault-item")).response).toEqual({
      success: false,
    });
    expect(deliverToTab).not.toHaveBeenCalled();

    getTab.mockRejectedValueOnce(new Error("tab was closed"));
    expect((await fill(passwordUrl)).response).toEqual({ success: false });
    expect(deliverToTab).not.toHaveBeenCalled();

    getTab
      .mockResolvedValueOnce(targetTab)
      .mockResolvedValueOnce({ ...targetTab, url: "https://example.com/changed" });
    expect((await fill(passwordUrl)).response).toEqual({ success: false });
    expect(deliverToTab).not.toHaveBeenCalled();

    const externalSender = sender(passwordUrl);
    expect(
      (
        await router.handleMessage(
          {
            type: fillVaultItemRoute.type,
            tabId,
            tabUrl: passwordUrl,
            itemId: selected.id,
          },
          externalSender,
        )
      ).response,
    ).toEqual({ success: false, error: "Unauthorized sender context" });
  });

  test("continuation keeps the selected account across URLs, respects tab and origin, and expires", async () => {
    await unlockTestVault();
    const router = new MessageRouter().use(registerAutofillRoutes);
    const remember = () =>
      router.handleMessage(
        {
          type: checkAutofillSuggestionRoute.type,
          continuation: { action: "remember", itemId: selected.id },
        },
        sender(usernameUrl),
      );
    const resume = (url = passwordUrl, id = tabId) =>
      router.handleMessage(
        {
          type: checkAutofillSuggestionRoute.type,
          continuation: { action: "resume" },
        },
        sender(url, id),
      );
    const unavailable = { success: false, reason: "no_matches" };

    expect((await remember()).response).toEqual(unavailable);
    (
      await updateExtensionSettings({ autoSubmitOnAutofill: true })
    )._unsafeUnwrap();
    expect((await remember()).response).toMatchObject({ success: true });
    expect((await resume(passwordUrl, tabId + 1)).response).toEqual(
      unavailable,
    );
    expect((await resume()).response).toMatchObject({
      success: true,
      payload: {
        accounts: [{ itemId: selected.id, password: selected.login.password }],
      },
    });
    expect((await resume()).response).toEqual(unavailable);

    expect((await remember()).response).toMatchObject({ success: true });
    expect(
      (await resume("https://other.example.com/password")).response,
    ).toEqual(unavailable);
    expect((await resume()).response).toEqual(unavailable);

    const now = Date.now();
    const clock = spyOn(Date, "now").mockReturnValue(now);
    try {
      expect((await remember()).response).toMatchObject({ success: true });
      clock.mockReturnValue(now + 30_000);
      expect((await resume()).response).toEqual(unavailable);
    } finally {
      clock.mockRestore();
    }
  });
});
