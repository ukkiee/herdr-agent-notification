// What the installer puts in a personal layout, and how the mod knows the copy it puts there.
// install.mjs and main.js both read these, so the two never name the block differently.
import { MOD } from "./install-record.js";

// The layout root's "toast": the mod Herdr opens for every notification.
export const TOAST_MOD = MOD;

export const WATCH_ID = `${MOD}-watch`;
export const WATCH_ROLE = "watch";

// The watch block: a copy of this mod that lives as long as the layout is shown. 0 px wide, as a
// hidden block never starts (Phase 0, P0-6).
export function watchBlock() {
  return { id: WATCH_ID, type: "block", size: { px: 0 }, content: { mod: MOD, props: { role: WATCH_ROLE } } };
}

// Whether a copy, or a layout block, with these props watches. Herdr gives a toast copy its
// overlay id and a block copy none, so a notification whose props say role "watch" is a toast.
export const isWatch = (props) => props?.role === WATCH_ROLE && props.overlay === undefined;
