const STORAGE = "shared-logins.link.v1";
const PREFIX = "#vault-key=";
export const LINK_EVENT = "shared-logins-link";

export function linkKey(): string {
  try {
    return localStorage.getItem(STORAGE) ?? "";
  } catch {
    return "";
  }
}

/** The key sits after "#", so browsers never send it to the web host. */
export function privateLink(key: string): string {
  return `${location.origin}${location.pathname}${PREFIX}${key}`;
}

/** Accepts a whole private link or only its key. */
export function acceptLink(text: string): boolean {
  const key = text.trim().split(PREFIX).pop() ?? "";
  if (!/^[A-Za-z0-9_-]{32,}$/.test(key)) return false;
  localStorage.setItem(STORAGE, key);
  window.dispatchEvent(new Event(LINK_EVENT));
  return true;
}

/** Remember a private link when it is opened, then show the normal vault address. */
export function captureLink(): void {
  if (!location.hash.startsWith(PREFIX)) return;
  try {
    acceptLink(location.hash);
  } catch {
    // Storage is blocked; the page will ask for the link.
  }
  history.replaceState(null, "", `${location.pathname}${location.search}#vault`);
}
