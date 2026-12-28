import { Database as Real } from "bun:sqlite";
import { expect, test } from "bun:test";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database, type Pieces } from "../collector/sqlite.ts";

const pieces = (path: string): Pieces => {
  const file = Bun.file(path);
  return { size: file.size, slice: async (from, to) => file.slice(from, to).bytes() };
};

const open = (path: string, onRead?: (bytes: number) => void) =>
  Database.open(
    pieces(path),
    existsSync(`${path}-wal`) ? pieces(`${path}-wal`) : undefined,
    onRead,
  );

/** Reads a table both ways: with this code, and with SQLite itself. */
async function compare(path: string, real: Real, table: string, columns: string[]) {
  const ours = await Array.fromAsync((await open(path)).rows(table, columns));
  const list = columns.map((name) => `"${name}"`).join(", ");
  expect(ours).toEqual(real.query(`select ${list} from "${table}" order by rowid`).all() as never);
  return ours.length;
}

const fresh = () => join(mkdtempSync(join(tmpdir(), "vibewrapped-")), "a.db");

for (const pageSize of [512, 4096, 65_536])
  test(`reads what SQLite wrote, in pages of ${pageSize}`, async () => {
    const path = fresh();
    const real = new Real(path);
    real.run(`pragma page_size = ${pageSize}`);
    real.run(
      'create table t ("a, b" text, n integer, x real default (1.5), constraint c check (n > -9e18))',
    );
    const insert = real.query("insert into t values (?, ?, ?)");
    real.transaction(() => {
      for (let i = 0; i < 3000; i += 1)
        insert.run(
          i % 7 === 0 ? null : "é🦆 ".repeat(i % 97 === 0 ? i * 9 : i % 40),
          [0, 1, -1, 127, -129, 40_000, -9_000_000, 2 ** 31, 1_798_490_457_385, -(2 ** 47)][
            i % 10
          ] ?? 0,
          i / 3,
        );
    })();
    real.run("delete from t where n = 127");
    real.run("alter table t add later text default null");
    expect(await compare(path, real, "t", ["a, b", "n", "x", "later"])).toBe(2700);
  });

test("reads changes that are only in the second file, and only finished ones", async () => {
  const path = fresh();
  const real = new Real(path);
  real.run("pragma journal_mode = wal");
  real.run("pragma wal_autocheckpoint = 0");
  real.run("create table t (id text primary key, data text)");
  const insert = real.query("insert into t values (?, ?)");
  for (let i = 0; i < 500; i += 1) insert.run(`a${i}`, "x".repeat(i * 20));
  expect(await compare(path, real, "t", ["id", "data"])).toBe(500);
  // Starting the second file over leaves old pages past the new ones.
  real.run("pragma wal_checkpoint(restart)");
  real.run("update t set data = 'new' where id < 'a2'");
  expect(await compare(path, real, "t", ["data", "id"])).toBe(500);
  // Something half written: a big change that spills to disk and is never finished.
  real.run("pragma cache_size = 1");
  real.run("begin");
  real.run("update t set data = data || 'unfinished'");
  const other = new Real(path, { readonly: true });
  await compare(path, other, "t", ["id", "data"]);
  real.run("rollback");
});

test("reads each part of the file once and says how much", async () => {
  const path = fresh();
  const real = new Real(path);
  real.run("create table t (data text)");
  const insert = real.query("insert into t values (?)");
  for (let i = 0; i < 60; i += 1) insert.run("y".repeat(100_000));
  let read = 0;
  const made = await open(path, (bytes) => {
    read += bytes;
  });
  expect((await Array.fromAsync(made.rows("t", ["data"]))).length).toBe(60);
  expect(read).toBe(Bun.file(path).size);
});

test("a table that isn't there has no rows, and another kind of file is refused", async () => {
  const path = fresh();
  new Real(path).run("create table t (a)");
  const made = await open(path);
  expect([made.has("t"), made.has("u")]).toEqual([true, false]);
  expect(await Array.fromAsync(made.rows("u", ["a"]))).toEqual([]);
  expect(open(import.meta.path)).rejects.toThrow("isn't an SQLite file");
});
