import { t } from "@gistwarden/domain";

type AccountLabel = { itemId: string; name?: string; username: string };

export function showAutofillInlineMenu(
  input: HTMLInputElement,
  accounts: readonly AccountLabel[],
  onSelect: (itemId: string) => void,
): () => void {
  const host = document.createElement("gistwarden-autofill");
  host.popover = "manual";
  const root = host.attachShadow({ mode: "closed" });
  const style = new CSSStyleSheet();
  style.replaceSync(`
    :host { all: initial !important; position: fixed !important; inset: 0 !important;
      width: 0 !important; height: 0 !important; margin: 0 !important; padding: 0 !important;
      border: 0 !important; overflow: visible !important; z-index: 2147483647 !important; }
    button { box-sizing: border-box; font: inherit; cursor: pointer; color: inherit; }
    #trigger, #accounts { position: fixed; box-sizing: border-box; }
    #trigger { display: grid; place-items: center; padding: 0; border: 1px solid #2a4b81;
      border-radius: 6px; background: #204478; color: white; }
    #trigger:hover { background: #315c99; }
    #accounts { overflow: auto; padding: 4px; border: 1px solid #cbd5e1; border-radius: 9px;
      background: #fff; color: #17233a; box-shadow: 0 8px 24px #0d1e3a30;
      font: 14px/1.35 system-ui, sans-serif; overscroll-behavior: contain; }
    #accounts button { display: block; width: 100%; text-align: start; padding: 7px 9px;
      border: 0; border-radius: 5px; background: transparent; }
    #accounts button:hover, #accounts button:focus-visible { background: #e8f0fb; }
    button:focus-visible { outline: 2px solid #719ff2; outline-offset: -2px; }
    span, small { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    span { font-weight: 600; }
    small { font-size: 12px; opacity: .8; }
    [hidden] { display: none !important; }
    @media (prefers-color-scheme: dark) {
      #accounts { background: #17233a; color: #f1f5f9; border-color: #455978; }
      #accounts button:hover, #accounts button:focus-visible { background: #294167; }
    }
  `);
  root.adoptedStyleSheets = [style];
  const trigger = document.createElement("button");
  trigger.id = "trigger";
  trigger.type = "button";
  trigger.title = `Gistwarden · ${t("notification_btn_autofill")}`;
  trigger.setAttribute("aria-label", trigger.title);
  trigger.setAttribute("aria-expanded", "false");
  trigger.setAttribute("aria-controls", "accounts");
  const icon = document.createElement("img");
  icon.src = chrome.runtime.getURL("icons/icon-16.png");
  icon.alt = "";
  icon.width = 16;
  icon.height = 16;
  trigger.append(icon);

  const panel = document.createElement("div");
  panel.id = "accounts";
  panel.hidden = true;
  panel.setAttribute("role", "group");
  panel.setAttribute("aria-label", trigger.title);
  const buttons = accounts.map((account) => {
    const button = document.createElement("button");
    button.type = "button";
    const title = document.createElement("span");
    title.textContent =
      account.name || account.username || t("fallback_name_login");
    button.append(title);
    if (account.username && account.name && account.username !== account.name) {
      const username = document.createElement("small");
      username.textContent = account.username;
      button.append(username);
    }
    button.addEventListener("click", (event) => {
      if (!event.isTrusted || !input.isConnected || !host.isConnected) return;
      close();
      onSelect(account.itemId);
    });
    panel.append(button);
    return button;
  });
  root.append(trigger, panel);
  root.addEventListener("pointerdown", (event) => {
    // Keep focus on the login input while using the picker with a pointer.
    // Some sites replace or hide the field as soon as it blurs.
    if (
      event instanceof PointerEvent &&
      event.isPrimary &&
      event.button === 0 &&
      event.target instanceof Element &&
      event.target.closest("button")
    ) {
      event.preventDefault();
    }
  });
  document.documentElement.append(host);

  const listeners = new AbortController();
  const { signal } = listeners;
  let frame = 0;
  let lastGeometry = "";

  function close() {
    listeners.abort();
    cancelAnimationFrame(frame);
    host.remove();
  }

  function position() {
    const rect = input.getBoundingClientRect();
    const width = document.documentElement.clientWidth;
    const height = document.documentElement.clientHeight;
    const size = Math.min(26, rect.height - 4, rect.width - 8);
    const rtl = getComputedStyle(input).direction === "rtl";
    const left = rtl ? rect.left + 4 : rect.right - size - 4;
    const top = rect.top + (rect.height - size) / 2;
    const hit = document.elementFromPoint(left + size / 2, top + size / 2);
    const visible =
      input.isConnected &&
      !input.matches(":disabled, [readonly]") &&
      size >= 16 &&
      (hit === input || hit === host);
    trigger.hidden = !visible;
    panel.style.visibility = visible ? "" : "hidden";
    if (!input.isConnected || !host.isConnected) {
      close();
      return;
    }
    const geometry = [
      left,
      top,
      size,
      rect.left,
      rect.right,
      rect.top,
      rect.bottom,
      width,
      height,
      rtl,
    ].join();
    if (geometry !== lastGeometry) {
      lastGeometry = geometry;
      trigger.style.left = `${left}px`;
      trigger.style.top = `${top}px`;
      trigger.style.width = `${size}px`;
      trigger.style.height = `${size}px`;
      const panelWidth = Math.min(
        width - 12,
        Math.max(240, Math.min(360, rect.width)),
      );
      const panelLeft = rtl ? rect.right - panelWidth : rect.left;
      panel.style.width = `${panelWidth}px`;
      panel.style.left = `${Math.max(6, Math.min(panelLeft, width - panelWidth - 6))}px`;
      const below = height - rect.bottom - 10;
      const above = rect.top - 10;
      const showAbove = below < 160 && above > below;
      panel.style.maxHeight = `${Math.max(0, Math.min(280, showAbove ? above : below))}px`;
      panel.style.top = showAbove ? "auto" : `${rect.bottom + 4}px`;
      panel.style.bottom = showAbove ? `${height - rect.top + 4}px` : "auto";
    }
    frame = requestAnimationFrame(position);
  }

  function setExpanded(expanded: boolean, moveFocus: boolean) {
    panel.hidden = !expanded;
    trigger.setAttribute("aria-expanded", String(expanded));
    if (!moveFocus) return;
    if (expanded) buttons[0]?.focus({ preventScroll: true });
    else trigger.focus({ preventScroll: true });
  }

  trigger.addEventListener("click", (event) => {
    if (event.isTrusted) setExpanded(panel.hidden === true, event.detail === 0);
  });
  document.addEventListener(
    "keydown",
    (event) => {
      if (!event.isTrusted) return;
      if (event.key === "Escape" && !panel.hidden) {
        event.preventDefault();
        event.stopPropagation();
        setExpanded(false, root.activeElement !== null);
      } else if (
        event.key === "ArrowDown" &&
        event.target === input &&
        !trigger.hidden
      ) {
        event.preventDefault();
        setExpanded(true, true);
      }
    },
    { capture: true, signal },
  );
  document.addEventListener(
    "pointerdown",
    (event) => {
      if (event.target !== host && event.target !== input) close();
    },
    { capture: true, signal },
  );
  document.addEventListener(
    "focusin",
    (event) => {
      if (event.target !== host && event.target !== input) close();
    },
    { capture: true, signal },
  );
  window.addEventListener("blur", close, { signal });
  host.showPopover();
  position();
  return close;
}
