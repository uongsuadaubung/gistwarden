import { z } from "zod";

export const ClipboardClearSecondsSchema = z.literal([
  10, 20, 30, 60, 120, 300,
]);
export type ClipboardClearSeconds = z.infer<typeof ClipboardClearSecondsSchema>;
export const DEFAULT_CLIPBOARD_CLEAR_SECONDS: ClipboardClearSeconds = 300;

export enum View {
  Login = "Login",
  Vault = "Vault",
  ItemDetail = "ItemDetail",
  ItemEdit = "ItemEdit",
  Generator = "Generator",
  Settings = "Settings",
  Fido2Prompt = "Fido2Prompt",
  VaultOptions = "VaultOptions",
  Language = "Language",
  Theme = "Theme",
  Appearance = "Appearance",
  About = "About",
  Troubleshooting = "Troubleshooting",
  Welcome = "Welcome",
  AccountSecurity = "AccountSecurity",
  ChangeMasterPassword = "ChangeMasterPassword",
  ImportAccounts = "ImportAccounts",
  ExportAccounts = "ExportAccounts",
  AutofillOptions = "AutofillOptions",
  PasswordHistory = "PasswordHistory",
  Trash = "Trash",
  Folders = "Folders",
  Reports = "Reports",
  ReportExposed = "ReportExposed",
  ReportReused = "ReportReused",
  ReportWeak = "ReportWeak",
  ReportUnsecure = "ReportUnsecure",
  ReportInactive2FA = "ReportInactive2FA",
  ReportDataBreach = "ReportDataBreach",
  GoogleAuthTool = "GoogleAuthTool",
  Guide = "Guide",
}

export type LoginMethod = "pat" | "oauth";
export type LoginViewMode = "masterPassword" | "pin";

export enum SupportLanguage {
  En = "en",
  Vi = "vi",
}

export const SupportLanguageSchema = z.enum(["en", "vi"]);

export enum ThemeMode {
  Dark = "dark",
  Light = "light",
}

export function createSuccessPayloadResponseSchema<T extends z.ZodTypeAny>(
  payloadSchema: T,
) {
  return z.discriminatedUnion("success", [
    z.object({
      success: z.literal(true),
      payload: payloadSchema,
    }),
    z.object({
      success: z.literal(false),
      error: z.string().optional(),
    }),
  ]);
}

/**
 * Helper function for compile-time exhaustiveness checking in switch/if branches.
 */
export function assertNever(x: never): never {
  throw new Error(`Unexpected value: ${JSON.stringify(x)}`); // linter-disable-line
}

/**
 * Type guard for checking if a value is a non-null object record.
 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
