import { useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { useClasses, useFiles } from "@data/queries";
import { isSupportedForAI } from "@shared/lib/fileExtract";
import { usePageMeta } from "@shared/hooks/usePageMeta";
import Chat from "./Chat";

/**
 * The Ask page: a conversation with Lumi. `?class=` attaches a class's
 * material from the start, `?c=` opens a saved conversation.
 */
export default function Ask() {
  usePageMeta({ title: "Ask - Lumi AI", path: "/ask" });
  const [params] = useSearchParams();
  const classId = params.get("class");
  const conversationId = params.get("c");
  const classes = useClasses();
  const files = useFiles();

  // The chat wants each class with the files Lumi can read (a class can also
  // hold files it can't, which have no place in a list of things to read).
  const withFiles = useMemo(
    () =>
      (classes.data ?? []).map((c) => ({
        ...c,
        files: (files.data ?? []).filter(
          (f) => f.class_id === c.id && isSupportedForAI(f.name)
        ),
      })),
    [classes.data, files.data]
  );

  return (
    // Keyed so opening the chat from another class starts a clean instance.
    <Chat
      key={`${classId ?? "all"}:${conversationId ?? ""}`}
      initialClassId={classId}
      allClasses={withFiles}
      materialKnown={classes.data !== undefined && files.data !== undefined}
      // Not read at all, as opposed to not read yet: the list of what Lumi
      // can read then says so, where it used to say there were no classes.
      materialFailed={
        (classes.isError && classes.data === undefined) ||
        (files.isError && files.data === undefined)
      }
      onRetryMaterial={() => {
        void classes.refetch();
        void files.refetch();
      }}
      conversationId={conversationId}
    />
  );
}
