// The mod's files under the app home: the install record and the failure folder.
import { readTextFile } from "herdr";
// Herdr's built-in module: it lists, reads and removes files under the app home.
import * as fs from "fs/promises";
import { RECORD } from "../../core/domain/install-record.js";
import { FAILED } from "../../core/domain/failure.js";

// appFiles(home) → the ports core/app/watch.js takes, for the app home `home`.
export function appFiles(home) {
  const failed = `${home}/${FAILED}`;
  return {
    // The record's text, or null when there is none.
    readRecordText: () => readTextFile(`${home}/${RECORD}`),
    // The folder is made by the first failed send, so its absence is "no failures".
    list: async () => ((await fs.exists(failed)) ? fs.readdir(failed) : []),
    read: (name) => fs.readFile(`${failed}/${name}`, "utf8"),
    remove: (name) => fs.unlink(`${failed}/${name}`),
  };
}

// The folder whose changes wake the watch copy: the record and the failure folder are under it.
export const dataFolder = (home) => `${home}/${RECORD.slice(0, RECORD.lastIndexOf("/"))}`;
