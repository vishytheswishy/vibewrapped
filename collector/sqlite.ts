/**
 * Reads whole tables out of an SQLite file a piece at a time, so a history that runs to
 * gigabytes never has to fit in memory. The layout is at https://sqlite.org/fileformat2.html.
 */

/** A file that can be read from any point. */
export interface Pieces {
  size: number;
  slice(from: number, to: number): Promise<Uint8Array>;
}

export type Value = string | number | null;
export type Row<Column extends string> = Record<Column, Value>;

const PIECE = 1 << 20;
const KEPT = 48;
const WAL_HEADER = 32;
const FRAME_HEADER = 24;
/** A page of a table that points at other pages, and one that holds rows. */
const BRANCH = 5;
const LEAF = 13;

const text = new TextDecoder();
const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

class Reader {
  readonly #kept = new Map<number, Uint8Array>();
  readonly #seen = new Set<number>();

  constructor(
    readonly file: Pieces,
    readonly onRead: (bytes: number) => void,
  ) {}

  async #piece(index: number): Promise<Uint8Array> {
    const kept = this.#kept.get(index);
    if (kept) {
      // The oldest goes first, so using a piece makes it the newest.
      this.#kept.delete(index);
      this.#kept.set(index, kept);
      return kept;
    }
    const from = index * PIECE;
    const bytes = await this.file.slice(from, Math.min(from + PIECE, this.file.size));
    if (this.#kept.size >= KEPT) this.#kept.delete(this.#kept.keys().next().value ?? index);
    this.#kept.set(index, bytes);
    if (!this.#seen.has(index)) this.onRead(bytes.length);
    this.#seen.add(index);
    return bytes;
  }

  async read(from: number, length: number): Promise<Uint8Array> {
    const first = Math.floor(from / PIECE);
    const start = from - first * PIECE;
    const piece = await this.#piece(first);
    if (start + length <= PIECE) return piece.subarray(start, start + length);
    const joined = new Uint8Array(length);
    joined.set(piece.subarray(start));
    const rest = await this.read((first + 1) * PIECE, start + length - PIECE);
    joined.set(rest, PIECE - start);
    return joined;
  }
}

/** A number of one to nine bytes, and where it stopped. */
function varint(bytes: Uint8Array, from: number): [number, number] {
  let value = 0;
  for (let i = 0; i < 8; i += 1) {
    const byte = bytes[from + i] ?? 0;
    value = value * 128 + (byte & 127);
    if (byte < 128) return [value, from + i + 1];
  }
  return [value * 256 + (bytes[from + 8] ?? 0), from + 9];
}

/** How many bytes a value takes, given the number that says what it is. */
const widthOf = (type: number) =>
  type >= 12 ? Math.floor((type - 12) / 2) : ([0, 1, 2, 3, 4, 6, 8, 8][type] ?? 0);

function decoded(bytes: Uint8Array, type: number): Value {
  if (type >= 12) return type % 2 ? text.decode(bytes) : null;
  if (type === 9) return 1;
  if (type === 7) return view(bytes).getFloat64(0);
  if (type === 0) return null;
  let value = 0;
  for (const [i, byte] of bytes.entries())
    value = value * 256 + (i === 0 && byte > 127 ? byte - 256 : byte);
  return value;
}

/** The names in a CREATE TABLE statement, in the order its rows store them. */
function columnsOf(sql: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote = "";
  let part = "";
  for (const char of sql.slice(sql.indexOf("(") + 1, sql.lastIndexOf(")"))) {
    if (quote) quote = char === quote ? "" : quote;
    else if ("'\"`".includes(char)) quote = char;
    else if (char === "(") depth += 1;
    else if (char === ")") depth -= 1;
    if (char === "," && depth === 0 && !quote) {
      parts.push(part);
      part = "";
    } else part += char;
  }
  return [...parts, part]
    .map((one) => one.trim())
    .filter((one) => !/^(?:CONSTRAINT|PRIMARY|UNIQUE|CHECK|FOREIGN)\b/i.test(one))
    .map((one) => /^(?:"([^"]+)"|`([^`]+)`|\[([^\]]+)\]|(\S+))/.exec(one)?.slice(1).join("") ?? "");
}

/**
 * Where the newest copy of each changed page is. SQLite writes changes to a second file
 * first, and a program that's still open may have put everything there.
 */
async function newestPages(wal: Reader): Promise<{ pageSize: number; at: Map<number, number> }> {
  const at = new Map<number, number>();
  if (wal.file.size < WAL_HEADER) return { pageSize: 0, at };
  const header = view(await wal.read(0, WAL_HEADER));
  if (header.getUint32(0) >>> 1 !== 0x377f0682 >>> 1) return { pageSize: 0, at };
  const pageSize = header.getUint32(8);
  const [salt1, salt2] = [header.getUint32(16), header.getUint32(20)];
  const step = FRAME_HEADER + pageSize;
  const waiting = new Map<number, number>();
  for (let from = WAL_HEADER; from + step <= wal.file.size; from += step) {
    const frame = view(await wal.read(from, FRAME_HEADER));
    // Frames left over from an earlier round carry other salts.
    if (frame.getUint32(8) !== salt1 || frame.getUint32(12) !== salt2) break;
    waiting.set(frame.getUint32(0), from + FRAME_HEADER);
    if (frame.getUint32(4) === 0) continue;
    // Changes count once the one that finishes the group is there.
    for (const [page, place] of waiting) at.set(page, place);
    waiting.clear();
  }
  return { pageSize, at };
}

interface Table {
  root: number;
  columns: string[];
}

export class Database {
  readonly #tables = new Map<string, Table>();

  private constructor(
    readonly main: Reader,
    readonly wal: Reader | undefined,
    readonly changed: Map<number, number>,
    readonly pageSize: number,
    /** Bytes of a page that hold data. */
    readonly usable: number,
  ) {}

  static async open(
    file: Pieces,
    log: Pieces | undefined,
    onRead: (bytes: number) => void = () => {},
  ): Promise<Database> {
    const main = new Reader(file, onRead);
    const wal = log && new Reader(log, onRead);
    const { pageSize: walPage, at } = wal
      ? await newestPages(wal)
      : { pageSize: 0, at: new Map<number, number>() };
    const first = at.get(1);
    const head = wal && first !== undefined ? await wal.read(first, 100) : await main.read(0, 100);
    if (text.decode(head.subarray(0, 15)) !== "SQLite format 3")
      throw new Error("This isn't an SQLite file.");
    const written = view(head).getUint16(16);
    const pageSize = walPage || (written === 1 ? 65_536 : written);
    const made = new Database(main, wal, at, pageSize, pageSize - (head[20] ?? 0));
    const columns = ["type", "name", "tbl_name", "rootpage", "sql"];
    for await (const row of made.#rows({ root: 1, columns }, ["type", "name", "rootpage", "sql"]))
      if (row.type === "table" && typeof row.rootpage === "number")
        made.#tables.set(String(row.name), {
          root: row.rootpage,
          columns: columnsOf(String(row.sql)),
        });
    return made;
  }

  has(table: string): boolean {
    return this.#tables.has(table);
  }

  /** Every row of a table, with only the columns asked for. A missing column reads as null. */
  rows<Column extends string>(name: string, wanted: Column[]): AsyncGenerator<Row<Column>> {
    const table = this.#tables.get(name);
    return this.#rows(table ?? { root: 0, columns: [] }, wanted);
  }

  #page(number: number): Promise<Uint8Array> {
    const place = this.changed.get(number);
    return this.wal && place !== undefined
      ? this.wal.read(place, this.pageSize)
      : this.main.read((number - 1) * this.pageSize, this.pageSize);
  }

  async *#rows<Column extends string>(
    { root, columns }: Table,
    wanted: Column[],
  ): AsyncGenerator<Row<Column>> {
    const places = wanted.map((name) => columns.indexOf(name));
    const left = root === 0 ? [] : [root];
    const visited = new Set<number>();
    for (let number = left.pop(); number !== undefined; number = left.pop()) {
      if (visited.has(number)) throw new Error("This SQLite file is damaged.");
      visited.add(number);
      const page = await this.#page(number);
      const data = view(page);
      const start = number === 1 ? 100 : 0;
      const kind = page[start];
      const cells = data.getUint16(start + 3);
      if (kind === BRANCH) {
        left.push(data.getUint32(start + 8));
        for (let i = cells - 1; i >= 0; i -= 1)
          left.push(data.getUint32(data.getUint16(start + 12 + i * 2)));
      } else if (kind === LEAF) {
        for (let i = 0; i < cells; i += 1) {
          const cell = data.getUint16(start + 8 + i * 2);
          const record = await this.#record(page, cell);
          const values = fields(record, places);
          yield Object.fromEntries(
            wanted.map((name, at) => [name, values[at] ?? null]),
          ) as Row<Column>;
        }
      } else throw new Error("This SQLite file is damaged.");
    }
  }

  /** A row's bytes. A long one starts in its page and carries on through a chain of others. */
  async #record(page: Uint8Array, cell: number): Promise<Uint8Array> {
    const [length, afterLength] = varint(page, cell);
    const [, start] = varint(page, afterLength);
    const most = this.usable - 35;
    if (length <= most) return page.subarray(start, start + length);
    const least = Math.floor(((this.usable - 12) * 32) / 255) - 23;
    const some = least + ((length - least) % (this.usable - 4));
    const here = some <= most ? some : least;
    const whole = new Uint8Array(length);
    whole.set(page.subarray(start, start + here));
    let next = view(page).getUint32(start + here);
    for (let filled = here; filled < length; ) {
      if (next === 0) throw new Error("This SQLite file is damaged.");
      const more = await this.#page(next);
      const take = Math.min(length - filled, this.usable - 4);
      whole.set(more.subarray(4, 4 + take), filled);
      filled += take;
      next = view(more).getUint32(0);
    }
    return whole;
  }
}

function fields(record: Uint8Array, places: number[]): Value[] {
  const [headerEnd, first] = varint(record, 0);
  const found: Value[] = places.map(() => null);
  let body = headerEnd;
  let index = 0;
  for (let at = first; at < headerEnd; index += 1) {
    const [type, next] = varint(record, at);
    const width = widthOf(type);
    const place = places.indexOf(index);
    if (place !== -1) found[place] = decoded(record.subarray(body, body + width), type);
    body += width;
    at = next;
  }
  return found;
}
