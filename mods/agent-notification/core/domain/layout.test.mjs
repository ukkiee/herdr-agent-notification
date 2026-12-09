import { test } from "node:test";
import assert from "node:assert/strict";
import { isWatch, watchBlock } from "./layout.js";

test("only a block copy with the watch role watches; a toast copy whose props say role watch is a toast", () => {
  assert.equal(isWatch(watchBlock().content.props), true);
  // notify({ ..., role: "watch" }): Herdr adds the overlay id to what it was given.
  assert.equal(isWatch({ title: "t", role: "watch", overlay: "o3" }), false);
  for (const props of [{}, null, undefined, { role: "toast" }]) assert.equal(isWatch(props), false, JSON.stringify(props));
});
