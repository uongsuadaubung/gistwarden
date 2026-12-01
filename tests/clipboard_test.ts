import { expect, test } from "bun:test";
import { writeClipboardText } from "../packages/ui/src/core/clipboard-utils.ts";

test("Clipboard clearing honors every duration and preserves subsequent copies", async () => {
  const originalClipboard = Object.getOwnPropertyDescriptor(
    navigator,
    "clipboard",
  );
  const originalSetTimeout = globalThis.setTimeout;
  const originalClearTimeout = globalThis.clearTimeout;
  const callbacks = new Map<number, () => Promise<void>>();
  let nextId = 0;
  let clipboard = "";
  let timeoutMs = 0;

  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: {
      readText: async () => clipboard,
      writeText: async (text: string) => {
        clipboard = text;
      },
    },
  });
  Object.defineProperty(globalThis, "setTimeout", {
    value: (callback: () => Promise<void>, delay: number) => {
      callbacks.set(++nextId, callback);
      timeoutMs = delay;
      return nextId;
    },
  });
  Object.defineProperty(globalThis, "clearTimeout", {
    value: (id: number) => {
      callbacks.delete(id);
    },
  });

  async function runPendingTimer() {
    const callback = callbacks.get(nextId);
    if (!callback) throw new Error("No clipboard timer scheduled");
    callbacks.delete(nextId);
    await callback();
  }

  try {
    for (const seconds of [10, 20, 30, 60, 120, 300]) {
      (await writeClipboardText("copied value", seconds))._unsafeUnwrap();
      expect(clipboard).toBe("copied value");
      expect(timeoutMs).toBe(seconds * 1000);
      await runPendingTimer();
      expect(clipboard).toBe("");
    }
    (await writeClipboardText("first"))._unsafeUnwrap();
    const previousId = nextId;
    expect(timeoutMs).toBe(300_000);
    (await writeClipboardText("second", 10))._unsafeUnwrap();
    expect(callbacks.has(previousId)).toBe(false);
    clipboard = "copied in another app";
    await runPendingTimer();
    expect(clipboard).toBe("copied in another app");
  } finally {
    Object.defineProperty(globalThis, "setTimeout", {
      value: originalSetTimeout,
    });
    Object.defineProperty(globalThis, "clearTimeout", {
      value: originalClearTimeout,
    });
    if (originalClipboard)
      Object.defineProperty(navigator, "clipboard", originalClipboard);
    else Reflect.deleteProperty(navigator, "clipboard");
  }
});
