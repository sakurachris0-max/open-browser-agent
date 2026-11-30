import test from "node:test";
import assert from "node:assert/strict";
import { chmod, lstat, mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { ensurePrivateProfileDirectory } from "../src/profile-security.js";

test("creates a persistent browser profile with private 0700 permissions", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "oba-profile-security-"));
  const profile = path.join(root, "profile");
  try {
    await ensurePrivateProfileDirectory(profile);
    const stat = await lstat(profile);
    assert.equal(stat.isDirectory(), true);
    if (process.platform !== "win32") assert.equal(stat.mode & 0o777, 0o700);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("hardens an existing profile directory that is too permissive", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "oba-profile-security-"));
  const profile = path.join(root, "profile");
  try {
    await mkdir(profile, { mode: 0o755 });
    await chmod(profile, 0o755);
    await ensurePrivateProfileDirectory(profile);
    const stat = await lstat(profile);
    if (process.platform !== "win32") assert.equal(stat.mode & 0o777, 0o700);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("rejects a profile path that is a symbolic link", async (t) => {
  if (process.platform === "win32") return t.skip("POSIX symlink semantics are required for this test");
  const root = await mkdtemp(path.join(tmpdir(), "oba-profile-security-"));
  const target = path.join(root, "target");
  const link = path.join(root, "profile-link");
  try {
    await mkdir(target, { mode: 0o700 });
    await symlink(target, link, "dir");
    await assert.rejects(ensurePrivateProfileDirectory(link), /real directory/);
    const targetStat = await lstat(target);
    assert.equal(targetStat.mode & 0o777, 0o700, "symlink rejection must not change target permissions");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("rejects a regular file as a browser profile path", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "oba-profile-security-"));
  const profile = path.join(root, "not-a-directory");
  try {
    await writeFile(profile, "not a directory");
    await assert.rejects(ensurePrivateProfileDirectory(profile), /real directory/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
