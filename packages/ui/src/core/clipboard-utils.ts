import {
  ClipboardClearSecondsSchema,
  DEFAULT_CLIPBOARD_CLEAR_SECONDS,
  logger,
  type TranslationKey,
} from "@gistwarden/domain";
import { err, ok, type Result } from "neverthrow";

let autoClearTimerId: ReturnType<typeof setTimeout> | null = null;
let copyRevision = 0;

/**
 * Ghi chuỗi văn bản vào bộ nhớ tạm (clipboard) một cách an toàn.
 * Xóa sau thời gian đã chọn nếu clipboard còn giữ nội dung đã sao chép.
 */
export async function writeClipboardText(
  text: string,
  clearSeconds?: unknown,
): Promise<Result<void, TranslationKey>> {
  if (
    typeof navigator === "undefined" ||
    !navigator.clipboard ||
    !navigator.clipboard.writeText
  ) {
    return err("clipboard_copy_failed");
  }

  try {
    await navigator.clipboard.writeText(text);
    const revision = ++copyRevision;

    if (autoClearTimerId !== null) {
      clearTimeout(autoClearTimerId);
    }

    const seconds = ClipboardClearSecondsSchema.catch(
      DEFAULT_CLIPBOARD_CLEAR_SECONDS,
    ).parse(clearSeconds);
    autoClearTimerId = setTimeout(async () => {
      try {
        if (
          typeof navigator !== "undefined" &&
          navigator.clipboard &&
          navigator.clipboard.readText
        ) {
          const currentText = await navigator.clipboard.readText();
          if (revision === copyRevision && currentText === text) {
            await navigator.clipboard.writeText("");
          }
        }
      } catch (e: unknown) {
        logger.app.warn("Failed to auto-clear clipboard:", e);
      }
      if (revision === copyRevision) autoClearTimerId = null;
    }, seconds * 1000);

    return ok();
  } catch (e: unknown) {
    logger.app.warn("Failed to write text to clipboard:", e);
    return err("clipboard_copy_failed");
  }
}
