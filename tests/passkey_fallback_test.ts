import { expect, mock, test } from "bun:test";
import { runInNewContext } from "node:vm";

test("Passkey fallback calls native create and get with the original options", async () => {
  const build = await Bun.build({
    entrypoints: ["apps/extension/src/extension/fido2-page-script.ts"],
    target: "browser",
    format: "iife",
  });
  const bundle = build.outputs[0];
  if (!bundle) throw new Error("Missing passkey page bundle");

  const nativeCredential = { id: "browser-managed-passkey" };
  const create = mock(async (_options: unknown) => nativeCredential);
  const get = mock(async (_options: unknown) => nativeCredential);
  let onMessage:
    ((event: { source: unknown; data: unknown }) => void) | undefined;
  const window = {
    location: { origin: "https://example.com" },
    addEventListener: (_type: string, listener: typeof onMessage) => {
      onMessage = listener;
    },
    postMessage: ({
      token,
      requestId,
    }: {
      token: string;
      requestId: string;
    }) => {
      onMessage?.({
        source: window,
        data: {
          source: "gistwarden-content-script",
          token,
          requestId,
          success: false,
          error: "fallback",
        },
      });
    },
  };
  const navigator = { credentials: { create, get } };
  runInNewContext(await bundle.text(), {
    window,
    navigator,
    document: {
      documentElement: {
        getAttribute: () => "test-token",
        removeAttribute: () => {},
      },
    },
    crypto,
    Uint8Array,
    ArrayBuffer,
  });

  const creation = {
    publicKey: {
      user: { id: new Uint8Array([1]) },
      challenge: new Uint8Array([2]),
    },
  };
  const assertion = { publicKey: { challenge: new Uint8Array([3]) } };
  expect(await navigator.credentials.create(creation)).toBe(nativeCredential);
  expect(await navigator.credentials.get(assertion)).toBe(nativeCredential);
  expect(create).toHaveBeenCalledWith(creation);
  expect(get).toHaveBeenCalledWith(assertion);
});
