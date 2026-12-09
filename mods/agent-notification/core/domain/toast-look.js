// What an in-window toast shows, as Herdr's own toast mod shows it (herdrdev/herdr-app v0.1.21
// defaults/mods/toast): a dot in the level's color or the given icon, the title, the body's
// lines, and for a machine that needs a login, the command with a Copy button.

// The theme color of each level's dot; any other level is "accent".
const DOT = { error: "blocked", warning: "working", success: "done", info: "accent" };
export const dotColor = (level) => (Object.prototype.hasOwnProperty.call(DOT, level) ? DOT[level] : "accent");

// Herdr's toast for a machine that needs a login says "<machine> needs login; run hc machine login
// <machine>". loginOf(body) → { machine, command } for that body, else null.
export function loginOf(body) {
  const match = /^([a-z0-9][a-z0-9_.-]{0,31}) needs login; run hc machine login ([a-z0-9][a-z0-9_.-]{0,31})$/.exec(typeof body === "string" ? body : "");
  if (!match || match[1] !== match[2]) return null;
  return { machine: match[1], command: `hc machine login ${match[1]}` };
}

// The first line of a text, as a one-line row shows it.
export const firstLine = (text) => String(text ?? "").split("\n", 1)[0];

// bodyLines(body) → the body's lines, each drawn as a row. Herdr fits its own toast's card to
// every line; this mod's card stays 340×72, so the rows past its bottom are cut off.
export const bodyLines = (body) => String(body ?? "").split("\n");
