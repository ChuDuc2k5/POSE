export const chatStorageKey = 'terava-chat-v1';
export const legacyChatHistoryKey = 'terava-chat-history-v1';
export const chatHistoryKey = (ownerKey: string) => `${legacyChatHistoryKey}:${ownerKey}`;
export function clearChatStorage() {
  try {
    window.sessionStorage.removeItem(chatStorageKey);
    // Signing out leaves no account's conversations behind on this browser.
    for (const key of Object.keys(window.localStorage))
      if (
        key === legacyChatHistoryKey ||
        (key.startsWith(`${legacyChatHistoryKey}:`) && key !== chatHistoryKey('guest'))
      )
        window.localStorage.removeItem(key);
  } catch {}
  window.dispatchEvent(new Event('terava-chat-clear'));
}
