// The watch copy's queue of notifications to recall (AgentWatch.observe's recall), removed one at
// a time through the notification app.
import { readLists, recallNow } from "../domain/recall.js";

// A removal that failed is tried again after FIRST_RETRY_MS, then after twice as long each time,
// up to LONGEST_RETRY_MS. After RECALL_TRIES failures it is dropped, so an app that keeps failing
// for one group does not run every minute until Herdr quits (about five minutes of tries).
export const FIRST_RETRY_MS = 2000;
export const LONGEST_RETRY_MS = 60000;
export const RECALL_TRIES = 10;

export class RecallQueue {
  constructor() {
    // address → { tries, at }: the failed removals so far, and the epoch ms it may be tried from.
    this.queued = new Map();
    this.running = false;
  }

  get size() {
    return this.queued.size;
  }

  // add(addresses): queues each address not queued yet. One already waiting to be tried again
  // keeps its wait.
  add(addresses) {
    for (const address of addresses) {
      if (!this.queued.has(address)) this.queued.set(address, { tries: 0, at: 0 });
    }
  }

  // run({ live, remove, now }) → resolves once each queued address due by now was handled; a run
  //   already going makes this one do nothing.
  //   live() → Herdr's { agents, terminals, machines } now. They are read again right before each
  //     removal: the removals before it take time, and an agent that calls the person again by
  //     then has a new notification under the same group.
  //   remove(address) → resolves once its notification is removed; rejects when it was not.
  //   now() → epoch ms.
  //   An address whose agent cannot be judged gone yet stays queued untried (recallNow "wait").
  async run({ live, remove, now }) {
    if (this.running) return;
    this.running = true;
    try {
      // A Map visits what is added while it is walked, so an address queued meanwhile is not left.
      for (const [address, entry] of this.queued) {
        if (entry.at > now()) continue;
        const verdict = recallNow(readLists(live()), address);
        if (verdict === "wait") continue;
        if (verdict === "keep") {
          this.queued.delete(address);
          continue;
        }
        try {
          await remove(address);
          this.queued.delete(address);
        } catch {
          entry.tries += 1;
          if (entry.tries >= RECALL_TRIES) this.queued.delete(address);
          else entry.at = now() + Math.min(FIRST_RETRY_MS * 2 ** (entry.tries - 1), LONGEST_RETRY_MS);
        }
      }
    } finally {
      this.running = false;
    }
  }
}
