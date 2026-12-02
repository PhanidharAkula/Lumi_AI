/**
 * What a person leaves in this browser besides their study data: the chat
 * they have open (so the Ask tab comes back to it) and a question, or a
 * message to support, that is half written.
 *
 * Each is kept under the person's own id, and all of it is removed when they
 * sign out. Before, the open chat and the half-written question sat under one
 * name for whoever used the browser: sign out, let someone else sign in, and
 * the Ask tab opened on the first person's conversation.
 */
const CHAT = "lumiAI_chat_";
const QUESTION = "lumiAI_draft_message";
const HELP = "lumi:help-draft";

export const openChatKey = (userId: string | null) =>
  `${CHAT}${userId ?? "nobody"}`;

export const questionDraftKey = (userId: string | null) =>
  `${QUESTION}:${userId ?? "nobody"}`;

/**
 * Remove what is kept for everyone, or for everyone but one person. Called
 * with nobody excepted on signing out, and with the person who has just
 * signed in excepted, so nothing of anyone else's stays behind. (That also
 * clears what earlier versions kept under names with no person in them.)
 */
export function forgetKept(exceptUserId?: string): void {
  try {
    const mine = exceptUserId
      ? [openChatKey(exceptUserId), questionDraftKey(exceptUserId)]
      : [];
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (!key || mine.includes(key)) continue;
      if (key.startsWith(CHAT) || key.startsWith(QUESTION)) {
        localStorage.removeItem(key);
      }
    }
    if (!exceptUserId) sessionStorage.removeItem(HELP);
  } catch {
    /* storage blocked: nothing was kept */
  }
}
