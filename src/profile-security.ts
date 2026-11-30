import { constants } from "node:fs";
import { chmod, lstat, mkdir, open } from "node:fs/promises";

/**
 * Create or harden a persistent Chromium profile directory.
 * On POSIX, the opened directory handle is used for chmod so a symlink swap
 * cannot redirect the permission change to another path.
 */
export async function ensurePrivateProfileDirectory(profileDir: string): Promise<void> {
  let before;
  try {
    before = await lstat(profileDir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    await mkdir(profileDir, { recursive: true, mode: 0o700 });
    before = await lstat(profileDir);
  }
  if (before.isSymbolicLink() || !before.isDirectory()) {
    throw new Error("Browser profile path must be a real directory, not a symlink or file.");
  }

  const expectedUid = typeof process.getuid === "function" ? process.getuid() : undefined;
  if (expectedUid !== undefined && before.uid !== expectedUid) {
    throw new Error("Browser profile directory must be owned by the current user.");
  }

  const flags = constants.O_RDONLY |
    (constants.O_DIRECTORY ?? 0) |
    (constants.O_NOFOLLOW ?? 0);
  const handle = await open(profileDir, flags);
  try {
    const opened = await handle.stat();
    if (!opened.isDirectory()) {
      throw new Error("Browser profile path is not a directory.");
    }
    if (expectedUid !== undefined && opened.uid !== expectedUid) {
      throw new Error("Browser profile directory must be owned by the current user.");
    }

    await handle.chmod(0o700);
    const secured = await handle.stat();
    if (process.platform !== "win32" && (secured.mode & 0o077) !== 0) {
      throw new Error("Browser profile directory permissions are not private (expected 0700).");
    }
  } finally {
    await handle.close();
  }
}
