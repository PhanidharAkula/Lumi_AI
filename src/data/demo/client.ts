/**
 * An in-memory stand-in for the Supabase client, used only in demo mode.
 *
 * It implements the slice of the client the app actually calls (table
 * queries, auth, storage, rpc) on top of plain arrays, so every screen runs
 * unchanged on sample data. State is mirrored to sessionStorage so a refresh
 * keeps what the visitor did.
 */
import { DEMO_USER, seedDemo, type DemoTables } from "./fixtures";
import { leaveDemo, onDemoSwitch } from "./mode";

type Row = Record<string, any>;
type Result = { data: any; error: any; count?: number | null };

const STORE = "lumi:demo:data";

function load(): DemoTables {
  try {
    const raw = sessionStorage.getItem(STORE);
    if (raw) return JSON.parse(raw) as DemoTables;
  } catch {
    /* fall through to a fresh seed */
  }
  return seedDemo();
}

const tables: DemoTables = load();
const blobs = new Map<string, Blob>();

// The demo can start more than once in the life of a page now that starting
// it loads nothing. Each start gets the sample data as new, not what the
// last visit left.
onDemoSwitch((demo) => {
  if (!demo) return;
  for (const name of Object.keys(tables)) delete tables[name];
  Object.assign(tables, seedDemo());
  blobs.clear();
});

function persist() {
  try {
    sessionStorage.setItem(STORE, JSON.stringify(tables));
  } catch {
    /* quota or blocked storage: the demo still works for this page view */
  }
}

const uid = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `demo-${Date.now()}-${Math.random().toString(16).slice(2)}`;

const table = (name: string): Row[] => (tables[name] ??= []) as Row[];

/** Rows that go away with their parent, like ON DELETE CASCADE. */
const CASCADES: Record<string, [child: string, column: string][]> = {
  classes: [
    ["files", "class_id"],
    ["flashcard_history", "class_id"],
    ["quiz_history", "class_id"],
    ["conversations", "class_id"],
    ["notes", "class_id"],
  ],
  flashcard_history: [["flashcard_srs", "deck_id"]],
};

function removeRows(name: string, doomed: Row[]) {
  if (doomed.length === 0) return;
  const ids = new Set(doomed.map((r) => r.id));
  tables[name] = table(name).filter((r) => !ids.has(r.id));
  for (const [child, column] of CASCADES[name] ?? []) {
    removeRows(
      child,
      table(child).filter((r) => ids.has(r[column]))
    );
  }
}

class Query implements PromiseLike<Result> {
  private filters: ((r: Row) => boolean)[] = [];
  private sorts: { column: string; ascending: boolean }[] = [];
  private max: number | null = null;
  private action: "select" | "insert" | "update" | "delete" | "upsert" =
    "select";
  private payload: any = null;
  private columns = "*";
  private returning = false;
  private one: "single" | "maybe" | null = null;
  private conflict: string[] = ["id"];

  constructor(private name: string) {}

  select(columns = "*") {
    if (this.action === "select") this.columns = columns;
    else this.returning = true;
    return this;
  }
  insert(rows: Row | Row[]) {
    this.action = "insert";
    this.payload = Array.isArray(rows) ? rows : [rows];
    return this;
  }
  update(patch: Row) {
    this.action = "update";
    this.payload = patch;
    return this;
  }
  delete() {
    this.action = "delete";
    return this;
  }
  upsert(rows: Row | Row[], opts?: { onConflict?: string }) {
    this.action = "upsert";
    this.payload = Array.isArray(rows) ? rows : [rows];
    if (opts?.onConflict)
      this.conflict = opts.onConflict.split(",").map((s) => s.trim());
    return this;
  }

  eq(column: string, value: unknown) {
    this.filters.push((r) => String(r[column]) === String(value));
    return this;
  }
  neq(column: string, value: unknown) {
    this.filters.push((r) => String(r[column]) !== String(value));
    return this;
  }
  in(column: string, values: unknown[]) {
    const set = new Set(values.map(String));
    this.filters.push((r) => set.has(String(r[column])));
    return this;
  }
  is(column: string, value: unknown) {
    this.filters.push((r) => (r[column] ?? null) === value);
    return this;
  }
  gte(column: string, value: any) {
    this.filters.push((r) => r[column] >= value);
    return this;
  }
  lte(column: string, value: any) {
    this.filters.push((r) => r[column] <= value);
    return this;
  }
  order(column: string, opts: { ascending?: boolean } = {}) {
    this.sorts.push({ column, ascending: opts.ascending !== false });
    return this;
  }
  limit(n: number) {
    this.max = n;
    return this;
  }
  single() {
    this.one = "single";
    return this;
  }
  maybeSingle() {
    this.one = "maybe";
    return this;
  }
  abortSignal() {
    return this;
  }
  returns() {
    return this;
  }

  then<A = Result, B = never>(
    onFulfilled?: ((value: Result) => A | PromiseLike<A>) | null,
    onRejected?: ((reason: unknown) => B | PromiseLike<B>) | null
  ): PromiseLike<A | B> {
    // A change takes a moment, which keeps each screen's handling of a save
    // in flight honest. A read is answered at once: the sample data is
    // already in hand. It used to wait the same 120 ms, in front of every
    // screen's first drawing, which made the demo slower than the app it is
    // there to show (that opens on what it last read) and left the page
    // empty for that long each time the demo was started.
    const pause = this.action === "select" ? 0 : 120;
    return new Promise<Result>((resolve) =>
      window.setTimeout(() => resolve(this.run()), pause)
    ).then(onFulfilled, onRejected);
  }

  private matches(): Row[] {
    return table(this.name).filter((r) => this.filters.every((f) => f(r)));
  }

  private shape(rows: Row[]): Result {
    if (this.one) {
      if (rows.length === 0 && this.one === "single") {
        return { data: null, error: { code: "PGRST116", message: "No rows" } };
      }
      return { data: rows[0] ?? null, error: null };
    }
    return { data: rows, error: null };
  }

  private run(): Result {
    const stamp = new Date().toISOString();

    if (this.action === "select") {
      let rows = this.matches().map((r) => ({ ...r }));
      // The two embedded relations the app asks for.
      if (/\bfiles\s*\(/.test(this.columns)) {
        rows = rows.map((r) => ({
          ...r,
          files: table("files").filter((f) => f.class_id === r.id),
        }));
      }
      if (/\bclasses\s*\(/.test(this.columns)) {
        rows = rows.map((r) => {
          const c = table("classes").find((x) => x.id === r.class_id);
          return { ...r, classes: c ? { name: c.name } : null };
        });
      }
      for (const s of [...this.sorts].reverse()) {
        rows.sort((a, b) => {
          const x = a[s.column] ?? "";
          const y = b[s.column] ?? "";
          return (x < y ? -1 : x > y ? 1 : 0) * (s.ascending ? 1 : -1);
        });
      }
      if (this.max !== null) rows = rows.slice(0, this.max);
      return this.shape(rows);
    }

    if (this.action === "insert") {
      const created = (this.payload as Row[]).map((r) => ({
        id: uid(),
        created_at: stamp,
        updated_at: stamp,
        ...r,
      }));
      table(this.name).push(...created);
      persist();
      return this.returning ? this.shape(created) : { data: null, error: null };
    }

    if (this.action === "upsert") {
      const out: Row[] = [];
      for (const r of this.payload as Row[]) {
        const existing = table(this.name).find((x) =>
          this.conflict.every((c) => String(x[c]) === String(r[c]))
        );
        if (existing) {
          Object.assign(existing, r, { updated_at: stamp });
          out.push(existing);
        } else {
          const row = { id: uid(), created_at: stamp, updated_at: stamp, ...r };
          table(this.name).push(row);
          out.push(row);
        }
      }
      persist();
      return this.returning ? this.shape(out) : { data: null, error: null };
    }

    if (this.action === "update") {
      const rows = this.matches();
      for (const r of rows)
        Object.assign(r, this.payload, { updated_at: stamp });
      persist();
      return this.returning ? this.shape(rows) : { data: null, error: null };
    }

    // delete
    const rows = this.matches();
    removeRows(this.name, rows);
    persist();
    return this.returning ? this.shape(rows) : { data: null, error: null };
  }
}

const session = {
  access_token: "demo",
  refresh_token: "demo",
  token_type: "bearer",
  expires_in: 3600,
  user: DEMO_USER,
};

export const demoSession = session;

export function createDemoClient() {
  return {
    from: (name: string) => new Query(name),

    rpc: async (fn: string) => {
      if (fn === "user_delete_own_account")
        return {
          data: { ok: false, error: "Not available in the demo" },
          error: null,
        };
      return { data: null, error: null };
    },

    auth: {
      getUser: async () => ({ data: { user: DEMO_USER }, error: null }),
      getSession: async () => ({ data: { session }, error: null }),
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe() {} } },
      }),
      signOut: async () => {
        leaveDemo("/");
        return { error: null };
      },
      signInWithOAuth: async () => ({ data: null, error: null }),
      setSession: async () => ({ data: { session }, error: null }),
    },

    storage: {
      from: () => ({
        upload: async (path: string, file: Blob) => {
          blobs.set(path, file);
          return { data: { path }, error: null };
        },
        remove: async (paths: string[]) => {
          for (const p of paths) blobs.delete(p);
          return { data: [], error: null };
        },
        download: async (path: string) => {
          const blob = blobs.get(path);
          if (blob) return { data: blob, error: null };
          if (path.startsWith("samples/")) {
            try {
              const resp = await fetch(`/${path}`);
              if (!resp.ok) throw new Error(String(resp.status));
              return { data: await resp.blob(), error: null };
            } catch (error) {
              return { data: null, error: error as Error };
            }
          }
          return { data: null, error: new Error("File not found") };
        },
        createSignedUrl: async (path: string) => {
          const blob = blobs.get(path);
          if (blob)
            return {
              data: { signedUrl: URL.createObjectURL(blob) },
              error: null,
            };
          if (path.startsWith("samples/"))
            return { data: { signedUrl: `/${path}` }, error: null };
          return { data: null, error: new Error("File not found") };
        },
        getPublicUrl: (path: string) => ({
          data: { publicUrl: path.startsWith("samples/") ? `/${path}` : "" },
        }),
      }),
    },
  };
}
