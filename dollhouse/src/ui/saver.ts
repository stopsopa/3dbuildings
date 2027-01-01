/*
 * Saving of one document while it is edited. Pure logic: the request and the timer are given.
 *
 * - edit() saves about a second after the last change, flush() at once
 * - saves go strictly one after another, each based on the revision the previous one returned
 * - server unreachable: keeps trying. Refused: waits for the next change. Changed elsewhere: waits for a decision
 * Nothing is kept in the browser: what is not saved lives in memory and the status says so.
 */
import { DollhouseApiError } from "../client/client.ts";

export type SaveStatus =
  | { state: "saved" }
  | { state: "waiting" }
  | { state: "saving" }
  | { state: "failed"; reason: string }
  | { state: "conflict"; reason: string };

export type SaverOptions<T> = {
  revision: string | undefined;
  write: (document: T, revision: string | undefined) => Promise<string>;
  after: (ms: number, run: () => void) => () => void;
  onStatus: (status: SaveStatus) => void;
};

export const SAVE_DELAY_MS = 1000;
export const RETRY_DELAY_MS = 5000;

export type Saver<T> = ReturnType<typeof createSaver<T>>;

export function createSaver<T>({ revision, write, after, onStatus }: SaverOptions<T>) {
  let current = revision;
  let pending: { document: T } | null = null;
  let running: Promise<void> | null = null;
  let status: SaveStatus = { state: "saved" };
  let cancelTimer: (() => void) | null = null;
  let stopped = false;

  function setStatus(next: SaveStatus): void {
    status = next;
    if (!stopped) {
      onStatus(next);
    }
  }

  function schedule(ms: number): void {
    cancelTimer?.();
    cancelTimer = after(ms, () => {
      cancelTimer = null;
      void flush();
    });
  }

  async function saveOnce(document: T): Promise<void> {
    setStatus({ state: "saving" });
    try {
      current = await write(document, current);
      setStatus(pending ? { state: "waiting" } : { state: "saved" });
    } catch (error) {
      // an edit made meanwhile is newer than what failed
      pending ??= { document };
      const reason = error instanceof Error ? error.message : String(error);
      const status = error instanceof DollhouseApiError ? error.status : 0;
      if (status === 412) {
        setStatus({ state: "conflict", reason });
      } else {
        setStatus({ state: "failed", reason });
        if ((status === 0 || status >= 500) && !stopped) {
          schedule(RETRY_DELAY_MS);
        }
      }
    }
  }

  async function run(): Promise<void> {
    while (pending && !stopped) {
      const { document } = pending;
      pending = null;
      await saveOnce(document);
      if (status.state === "failed" || status.state === "conflict") {
        return;
      }
    }
  }

  /** true = everything is on the server */
  async function flush(): Promise<boolean> {
    cancelTimer?.();
    cancelTimer = null;
    running ??= run().finally(() => {
      running = null;
    });
    await running;
    return status.state === "saved";
  }

  return {
    edit(document: T): void {
      pending = { document };
      // in a conflict nothing is sent until the user decides
      if (status.state !== "conflict") {
        setStatus({ state: "waiting" });
        schedule(SAVE_DELAY_MS);
      }
    },
    /** the edited text cannot be saved at all. Nothing older is sent in its place */
    block(reason: string): void {
      pending = null;
      cancelTimer?.();
      cancelTimer = null;
      setStatus({ state: "failed", reason });
    },
    async flush(): Promise<boolean> {
      return status.state === "conflict" ? false : flush();
    },
    /** decision after a conflict: mine wins */
    async overwrite(): Promise<boolean> {
      current = undefined;
      return flush();
    },
    status: () => status,
    revision: () => current,
    stop(): void {
      stopped = true;
      cancelTimer?.();
    },
  };
}

export function statusText(status: SaveStatus): string {
  switch (status.state) {
    case "saved":
      return "Saved";
    case "waiting":
    case "saving":
      return "Saving…";
    default:
      return `Not saved: ${status.reason}`;
  }
}
