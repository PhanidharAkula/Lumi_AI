import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Plus } from "@phosphor-icons/react";
import { useFiles, useStudy } from "@data/queries";
import { Button } from "@ui/Button";
import { Highlight } from "@ui/Highlight";
import { PageSpinner } from "@ui/PageSpinner";
import { usePageMeta } from "@shared/hooks/usePageMeta";
import { NewClassDialog } from "./NewClassDialog";
import { plural } from "@features/shared/format";

export default function Library() {
  usePageMeta({ title: "Library - Lumi AI", path: "/library" });
  const { classes, byClass, loading, error, refetch } = useStudy();
  const files = useFiles();
  const [creating, setCreating] = useState(false);

  const fileCount = useMemo(() => {
    const counts = new Map<string, number>();
    for (const f of files.data ?? [])
      counts.set(f.class_id, (counts.get(f.class_id) ?? 0) + 1);
    return counts;
  }, [files.data]);

  if (loading) return <PageSpinner label="Loading your library" />;

  return (
    <div className="page-column">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-heading font-bold lg:text-display">Library</h1>
        <Button
          icon={<Plus size={18} weight="bold" />}
          onClick={() => setCreating(true)}
        >
          New class
        </Button>
      </div>

      {error ? (
        <div className="mt-10">
          <p className="text-lead text-pencil">
            Couldn't load your classes. Check your connection, then try again.
          </p>
          <div className="mt-5">
            <Button variant="soft" onClick={refetch}>
              Try again
            </Button>
          </div>
        </div>
      ) : classes.length === 0 ? (
        <p className="mt-10 max-w-xl text-lead text-pencil">
          A class holds your material for one subject, and the cards Lumi makes
          from it. Create one to get started.
        </p>
      ) : (
        <div className="mt-8 flex flex-col">
          {classes.map((row, i) => {
            const memory = byClass.get(row.id);
            const cards = memory?.total ?? 0;
            const docs = fileCount.get(row.id) ?? 0;
            return (
              <Link
                key={row.id}
                to={`/library/${row.id}`}
                className="-mx-3 flex flex-col gap-1 rounded-control px-3 py-3.5 transition-colors duration-100 hover:bg-wash active:bg-wash sm:flex-row sm:items-center sm:justify-between sm:gap-6"
              >
                <span className="min-w-0">
                  <span className="block text-title font-semibold text-ink">
                    <Highlight
                      fill={memory?.fill ?? 0}
                      soft={memory?.soft ?? 0}
                      delay={100 + i * 80}
                    >
                      {row.name}
                    </Highlight>
                  </span>
                  {row.description && (
                    <span className="mt-0.5 block truncate text-body text-pencil">
                      {row.description}
                    </span>
                  )}
                </span>
                <span className="tnum flex shrink-0 gap-6 text-body text-pencil">
                  <span className="sm:w-20 sm:text-right">
                    {cards} {plural(cards, "card", "cards")}
                  </span>
                  <span className="sm:w-16 sm:text-right">
                    {/* No number until the files have been read: "0 files"
                        beside a class that has some would be a guess. */}
                    {files.data
                      ? `${docs} ${plural(docs, "file", "files")}`
                      : ""}
                  </span>
                </span>
              </Link>
            );
          })}
        </div>
      )}

      <NewClassDialog open={creating} onClose={() => setCreating(false)} />
    </div>
  );
}
