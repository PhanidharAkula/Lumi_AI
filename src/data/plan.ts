/**
 * What one account gets, and how each limit is said.
 *
 * There is one plan today, and this is the one place its numbers are
 * written. Paid plans are meant to come later (more room, larger files, more
 * of Lumi in a day): each of those is a line here to change, and nothing
 * else in the app holds a figure of its own.
 *
 * The limits are checked here, in the browser, so that a refusal comes with
 * a reason before anything is sent. The database holds the same limit on
 * what is stored (src/scripts/33_storage_limit_per_person.sql), for a request
 * that does not come through this app.
 */
const MB = 1024 * 1024;

export const PLAN = {
  /**
   * The most one file may weigh, in a class or attached to a question. Any
   * kind of file is taken; only its size is checked.
   *
   * 50 MB is the most the storage service takes for one file on its free
   * plan (on a paid one it is a setting there, up to 500 GB). When this was
   * written it was twice the largest file anyone had added (24 MB) and ten
   * times the usual PDF. More would buy little: Lumi works from about 48,000
   * characters of a file however long it is, and a file goes up as one
   * request with five minutes to finish, which at 50 MB already takes a
   * steady 1.4 megabits a second.
   */
  fileBytes: 50 * MB,
  /**
   * The most one person's files may weigh together.
   *
   * The storage service's free plan holds 1 GB for everyone at once, and
   * with no limit of their own one person could fill it with twenty files.
   * 100 MB is the owner's figure for now: about twenty of the usual PDF.
   * When it was set everyone together had stored about 500 MB, and one
   * account already kept more than this. Nothing of theirs is removed: see
   * `storageLine` for what someone over the limit is told.
   */
  storageBytes: 100 * MB,
} as const;

/**
 * What the storage service holds for the whole project, everyone's files
 * together: 1 GB on its free plan. It is not a limit this app enforces. It
 * is here so the admin screen can show how near the project is to it, and it
 * changes when the plan does.
 */
export const PROJECT_STORAGE_BYTES = 1024 * MB;
export const PROJECT_STORAGE_LABEL = "1 GB";

export const MAX_UPLOAD_BYTES = PLAN.fileBytes;
export const MAX_STORAGE_BYTES = PLAN.storageBytes;

/** A limit as it is written wherever a person reads it: "50 MB". */
const whole = (bytes: number) => `${Math.round(bytes / MB)} MB`;
export const MAX_UPLOAD_LABEL = whole(PLAN.fileBytes);
export const MAX_STORAGE_LABEL = whole(PLAN.storageBytes);

/**
 * What one person on Pro may keep. Five times the free plan's.
 *
 * It asks more of the storage service than its free plan holds for everyone
 * together (see PROJECT_STORAGE_BYTES), so the service's plan has to grow
 * before Pro is sold. Nobody is on Pro until an admin says so.
 */
export const PRO_STORAGE_BYTES = 500 * MB;
export const PRO_STORAGE_LABEL = whole(PRO_STORAGE_BYTES);

/**
 * The limit for the person using this browser: the free plan's until the
 * app has learnt they are on Pro (see the auth provider, which calls
 * `setStoragePlan`). Every sentence below is written from this, so "your
 * 100 MB" becomes "your 1.0 GB" with nothing else to change.
 */
let personLimit: number = PLAN.storageBytes;
export function setStoragePlan(pro: boolean): void {
  personLimit = pro ? PRO_STORAGE_BYTES : PLAN.storageBytes;
}
export const limitNow = () => personLimit;
const limitLabel = () =>
  personLimit >= 1024 * MB
    ? `${(personLimit / (1024 * MB)).toFixed(0)} GB`
    : whole(personLimit);

/** Said wherever a file is chosen, so the limit is not first heard of when a
 *  file is turned away. */
export const ANY_FILE = `Any file, up to ${MAX_UPLOAD_LABEL} each.`;

/** What is said about a file that is over the limit for one file. */
export const overTheLimit = (name: string) =>
  `"${name}" is over ${MAX_UPLOAD_LABEL}.`;

/**
 * What a set of files weighs together. A size that is missing, or is not a
 * size, counts as nothing, and so does one below nothing: the row is the
 * person's own to write, and a file of minus 100 MB would be room for another
 * hundred.
 */
export const weighs = (files: { size?: number | null }[]) =>
  files.reduce((sum, f) => sum + Math.max(0, Number(f.size) || 0), 0);

/** Would a file of this size take someone who has `used` over their limit? */
export const noRoom = (used: number, size: number) => used + size > limitNow();

/**
 * Someone can be over their limit without having done anything: the limit
 * was set after they had added their files, or was lowered since. Nothing of
 * theirs is removed. They are told so, and that no more can be added until
 * they are under it.
 */
const over = (used: number) => used > limitNow();
const STAYS =
  "Nothing is removed, but you can't add files until you're under it.";

/**
 * Thirty days to trim. Someone who leaves Pro while keeping more than the
 * free plan holds is given a date (profiles.trim_by, set by the database
 * when they leave: see script 35). Until it has passed the app asks them to
 * delete down to the limit by then. The auth provider tells this file the
 * date, as it tells it the plan.
 */
let trimBy: string | null = null;
export function setTrimDate(date: string | null): void {
  trimBy = date && !Number.isNaN(Date.parse(date)) ? date : null;
}
/** "January 4", in English whatever the device's language. */
export const trimDay = (date: string) =>
  new Date(date).toLocaleDateString("en-US", { month: "long", day: "numeric" });
/** What an account over its limit is told about what happens next. */
const overIt = () =>
  trimBy
    ? `You can't add files until you're under it. Delete down to it by ${trimDay(trimBy)}: after that, the newest files over the limit may be removed.`
    : STAYS;

/** Whole megabytes as they are written, and gigabytes from where that would
 *  read "1024 MB". */
const written = (megabytes: number, bytes: number) =>
  megabytes >= 1024
    ? `${(bytes / (1024 * MB)).toFixed(1)} GB`
    : `${megabytes} MB`;

/**
 * How much one person keeps, as it is read: "212 MB", and "less than 1 MB"
 * for the first few small files, which would otherwise read as nothing at
 * all.
 *
 * To the nearest megabyte, but never the limit itself unless it is exactly
 * that: someone a few thousand bytes over was told "You're keeping 100 MB,
 * which is over your 100 MB", and someone with room for one more small file
 * that they had used "100 MB of your 100 MB". They are told 101 and 99.
 */
export const usedLabel = (used: number) => {
  if (used <= 0) return "0 MB";
  if (used < MB) return "less than 1 MB";
  const limit = Math.round(limitNow() / MB);
  const nearest = Math.round(used / MB);
  return written(
    over(used)
      ? Math.max(nearest, limit + 1)
      : used < limitNow()
        ? Math.min(nearest, limit - 1)
        : limit,
    used
  );
};

/** A size that is not measured against one person's limit (everyone's files
 *  together), as it is read: "512 MB", "1.4 GB". To the nearest megabyte. */
export const sizeLabel = (bytes: number) =>
  bytes <= 0
    ? "0 MB"
    : bytes < MB
      ? "less than 1 MB"
      : written(Math.round(bytes / MB), bytes);

/**
 * What is said about a file there is no room for. The room left is rounded
 * down, so it never promises more than there is.
 */
export function noRoomFor(name: string, used: number): string {
  if (over(used)) {
    return `No room for "${name}": you're keeping ${usedLabel(used)}, over your ${limitLabel()}.`;
  }
  const left = limitNow() - used;
  if (left <= 0) {
    return `No room for "${name}": your ${limitLabel()} of storage is full.`;
  }
  const room = left < MB ? "less than 1 MB" : `${Math.floor(left / MB)} MB`;
  return `No room for "${name}": you have ${room} left of your ${limitLabel()}.`;
}

/** From here on a screen that takes files says how much is used. */
export const NEARLY_FULL = 0.8;

/** The line shown where files are added, once storage is nearly full. Empty
 *  before that: someone with three files has no use for the arithmetic. */
export function storageLine(used: number): string {
  if (over(used)) {
    return `You're keeping ${usedLabel(used)}, which is over your ${limitLabel()} of storage. ${overIt()}`;
  }
  if (used >= limitNow()) {
    return `Your ${limitLabel()} of storage is full. Delete files you no longer need to add more.`;
  }
  if (used >= NEARLY_FULL * limitNow()) {
    return `You've used ${usedLabel(used)} of your ${limitLabel()} of storage.`;
  }
  return "";
}

/** What Settings says about storage, whatever state it is in. */
export function storageSummary(used: number): string {
  if (over(used)) {
    return `You're keeping ${usedLabel(used)}, which is over your ${limitLabel()}. ${overIt()}`;
  }
  return `${usedLabel(used)} of ${limitLabel()} used. Every file you add to a class counts, and deleting one frees its room.`;
}
