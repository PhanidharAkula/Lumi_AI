import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { DotsThree, PencilSimple, Trash } from "@phosphor-icons/react";
import { useDeleteClass, useFiles, useQuizzes, useStudy } from "@data/queries";
import { readable } from "@data/generate";
import { waitingCount } from "@data/memory";
import { BackLink } from "@ui/BackLink";
import { Button, IconButton } from "@ui/Button";
import { ConfirmDialog } from "@ui/Dialog";
import { Highlight } from "@ui/Highlight";
import { Menu, MenuItem } from "@ui/Menu";
import { PageSpinner } from "@ui/PageSpinner";
import { Tabs } from "@ui/Tabs";
import { toast } from "@ui/Toast";
import { usePageMeta } from "@shared/hooks/usePageMeta";
import { useUrlChoice, useUrlState } from "@shared/hooks/useUrlState";
import { useBack } from "@app/origin";
import { fullDate, plural } from "@features/shared/format";
import { writeDraft } from "@features/test/draft";
import { NewTestDialog } from "@features/test/NewTestDialog";
import { CardsTab } from "./CardsTab";
import { MaterialsTab } from "./MaterialsTab";
import { NewClassDialog } from "./NewClassDialog";
import { TestsTab } from "./TestsTab";

const TABS = ["cards", "materials", "tests"] as const;

/**
 * What deleting a class takes with it, in words. Only what is really there
 * is named: an empty class used to be described as "its 0 cards, 0 files, 0
 * tests".
 */
function whatGoesWith(cards: number, files: number, tests: number): string {
  const parts = [
    cards > 0 ? `${cards} ${plural(cards, "card", "cards")}` : "",
    files > 0 ? `${files} ${plural(files, "file", "files")}` : "",
    tests > 0 ? `${tests} ${plural(tests, "test", "tests")}` : "",
  ].filter(Boolean);
  if (parts.length === 0) {
    return "It has no cards, files or tests. Any chats about it are deleted too. This can't be undone.";
  }
  const list =
    parts.length === 1
      ? parts[0]
      : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
  return `Deleting it also deletes its ${list}, and any chats about it. This can't be undone.`;
}
type Tab = (typeof TABS)[number];

export default function ClassPage() {
  const { classId = "" } = useParams();
  const navigate = useNavigate();
  const { classes, cards, decks, byClass, now, loading, error, refetch } =
    useStudy();
  const allFiles = useFiles();
  const allQuizzes = useQuizzes();
  const deleteClass = useDeleteClass();

  const classRow = classes.find((c) => c.id === classId) ?? null;

  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  // Files to offer in "add cards" right after an upload.
  const [addWith, setAddWith] = useState<string[] | null>(null);

  const classCards = useMemo(
    () => cards.filter((c) => c.classId === classId),
    [cards, classId]
  );
  const classDecks = useMemo(
    () => decks.filter((d) => d.class_id === classId),
    [decks, classId]
  );
  const files = useMemo(
    () => (allFiles.data ?? []).filter((f) => f.class_id === classId),
    [allFiles.data, classId]
  );
  const quizzes = useMemo(
    () => (allQuizzes.data ?? []).filter((q) => q.class_id === classId),
    [allQuizzes.data, classId]
  );

  const [tab, setTab] = useUrlChoice<Tab>("tab", TABS, "cards");
  // Back to wherever this class was opened from (Today, Progress, the
  // library), and the link says which.
  const back = useBack("/library", "Library");

  const url = useUrlState();

  // A practice test is set up in a dialog on this page, the way new cards
  // are. Its questions are written while the dialog is open, kept as a
  // draft, and only then does the screen the test is taken on open.
  const [testing, setTesting] = useState(false);
  const forTest = useMemo(
    () => classCards.map((c) => ({ front: c.front, back: c.back })),
    [classCards]
  );
  const canTest = readable(files).length > 0 || classCards.length > 0;
  // A link from elsewhere can ask for a new test of this class
  // ("?tab=tests&new=test": the test screen sends people here when it is
  // opened with no test to show). The dialog opens once, and the request is
  // taken out of the address, so a refresh does not ask again.
  const wantsTest = url.params.get("new") === "test";
  const read = !loading && !allFiles.isPending;
  useEffect(() => {
    if (!wantsTest || !read) return;
    url.set({ new: null });
    if (canTest) setTesting(true);
    // Once, when the request is seen and the class has been read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantsTest, read]);

  usePageMeta({
    title: classRow ? `${classRow.name} - Lumi AI` : "Class - Lumi AI",
    path: `/library/${classId}`,
  });

  // The files are part of what this page says about the class: how many
  // there are, and whether cards and tests can be made from them. Drawn
  // before they had arrived, a class with material said it had none and
  // offered the wrong first step, then changed its mind.
  const filesUnread = allFiles.isError && allFiles.data === undefined;
  if (loading || allFiles.isPending) {
    return <PageSpinner label="Opening the class" />;
  }

  // Before "This class isn't here": with the classes unread, none is here.
  if (error || filesUnread) {
    return (
      <div className="page-column">
        <h1 className="text-heading font-bold lg:text-display">
          Couldn't load this class
        </h1>
        <p className="mt-3 text-lead text-pencil">
          Check your connection, then try again.
        </p>
        <div className="mt-7">
          <Button
            onClick={() => {
              refetch();
              void allFiles.refetch();
            }}
          >
            Try again
          </Button>
        </div>
      </div>
    );
  }

  if (!classRow) {
    return (
      <div className="page-column">
        <h1 className="text-heading font-bold lg:text-display">
          This class isn't here
        </h1>
        <p className="mt-3 text-lead text-pencil">
          It may have been deleted, or the link is wrong.
        </p>
        <div className="mt-7">
          <Button to="/library">Go to the library</Button>
        </div>
      </div>
    );
  }

  const memory = byClass.get(classId);
  const waiting = waitingCount(cards, classId).total;
  const total = memory?.total ?? 0;

  const confirmDelete = () => {
    const { id, name } = classRow;
    setDeleting(false);
    // To the library at once. The class is already out of every list (the
    // delete is applied to what is on screen first, see useDeleteClass), so
    // staying here until the database had finished showed "This class isn't
    // here" for the half second that took. The message waits for the answer,
    // and if the answer is no the class is put back.
    navigate("/library", { replace: true });
    deleteClass.mutateAsync(id).then(
      () => toast(`${name} deleted`),
      () => toast(`Couldn't delete ${name}. It's back in your library.`)
    );
  };

  return (
    <div className="page-column">
      <BackLink to={back.to} label={back.label} go={back.go} />

      <div className="mt-3 flex items-start justify-between gap-4">
        <h1 className="min-w-0 text-heading font-bold lg:text-display">
          <Highlight fill={memory?.fill ?? 0} soft={memory?.soft ?? 0}>
            {classRow.name}
          </Highlight>
        </h1>
        <Menu
          trigger={(props) => (
            <IconButton label="Class options" {...props}>
              <DotsThree size={24} weight="bold" />
            </IconButton>
          )}
        >
          <MenuItem icon={<PencilSimple />} onSelect={() => setRenaming(true)}>
            Rename
          </MenuItem>
          <MenuItem icon={<Trash />} danger onSelect={() => setDeleting(true)}>
            Delete class
          </MenuItem>
        </Menu>
      </div>

      <p className="tnum mt-3 text-lead text-pencil">
        {classRow.description
          ? `${classRow.description.trim().replace(/[.!?]+$/, "")}. `
          : ""}
        {/* What the class is (its code, when it was made), then how it
            stands: the figure that changes, next to the Review button. */}
        {classRow.created_at && `Created ${fullDate(classRow.created_at)}. `}
        {total === 0
          ? "No cards."
          : `${memory!.remembered} of ${total} ${plural(total, "card", "cards")} remembered.`}
      </p>

      <div className="mt-6 flex flex-wrap gap-2">
        {waiting > 0 && (
          <Button variant="mark" size="lg" to={`/review?class=${classRow.id}`}>
            Review {waiting} {plural(waiting, "card", "cards")}
          </Button>
        )}
        <Button variant="soft" size="lg" to={`/ask?class=${classRow.id}`}>
          Ask about this class
        </Button>
      </div>

      <Tabs
        id="class"
        className="mt-10"
        value={tab}
        onChange={setTab}
        items={[
          { value: "cards", label: "Cards", count: classCards.length },
          { value: "materials", label: "Materials", count: files.length },
          {
            value: "tests",
            label: "Tests",
            // No number until the tests have been read: "0" would be a guess.
            count: allQuizzes.data ? quizzes.length : undefined,
          },
        ]}
      />

      <div className="mt-6" role="tabpanel">
        {tab === "cards" && (
          <CardsTab
            classRow={classRow}
            cards={classCards}
            decks={classDecks}
            files={files}
            now={now}
            addWith={addWith}
            onAddClosed={() => setAddWith(null)}
            onAddMaterial={() => setTab("materials")}
          />
        )}
        {tab === "materials" && (
          <MaterialsTab
            classRow={classRow}
            files={files}
            onMakeCards={(ids) => {
              // In one change to the address: "Make cards" is on a message
              // that can be pressed with a file open over this tab, and a
              // file left in the address would open again with the tab.
              url.set({ tab: null, file: null });
              setAddWith(ids);
            }}
          />
        )}
        {tab === "tests" && (
          <TestsTab
            classRow={classRow}
            quizzes={quizzes}
            canTest={canTest}
            onNew={() => setTesting(true)}
            state={
              allQuizzes.data
                ? "read"
                : allQuizzes.isError
                  ? "failed"
                  : "reading"
            }
            onRetry={() => void allQuizzes.refetch()}
          />
        )}
      </div>

      <NewTestDialog
        open={testing}
        onClose={() => setTesting(false)}
        classRow={classRow}
        files={files}
        cards={forTest}
        onReady={(test) => {
          // Kept for the screen it is taken on, which opens with it.
          writeDraft(classRow.id, test);
          navigate(`/library/${classRow.id}/test`);
        }}
      />
      <NewClassDialog
        open={renaming}
        onClose={() => setRenaming(false)}
        existing={classRow}
      />
      <ConfirmDialog
        open={deleting}
        onClose={() => setDeleting(false)}
        onConfirm={confirmDelete}
        title={`Delete ${classRow.name}?`}
        message={whatGoesWith(total, files.length, quizzes.length)}
        confirmLabel="Delete class"
        danger
      />
    </div>
  );
}
