export type GenerationFailure = "cancelled" | "unreadable" | "failed" | "demo";

/** A generation failure the screen can explain. `message` is safe to show. */
export class GenerationError extends Error {
  constructor(
    public kind: GenerationFailure,
    message: string
  ) {
    super(message);
  }
}

/**
 * Said when a request for someone's data was about to leave without their
 * sign-in on it (see the Supabase client, where it is stopped). The words
 * are also how the error is told apart from any other once the database
 * client has wrapped it, so they are written in one place.
 */
export const SESSION_NOT_RENEWED =
  "The session could not be renewed, so nothing was asked for.";

export function sessionNotRenewed(error: unknown): boolean {
  const message = (error as { message?: unknown } | null)?.message;
  return typeof message === "string" && message.includes(SESSION_NOT_RENEWED);
}
