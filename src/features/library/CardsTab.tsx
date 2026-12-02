import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import { PencilSimple, Plus, Sparkle, Trash } from "@phosphor-icons/react";
import { useAuth } from "@data/auth";
import {
  keys,
  useCreateDeck,
  useDeleteDeck,
  useSaveDeckCards,
} from "@data/queries";
import { readable } from "@data/generate";
import type { StudyCard } from "@data/memory";
import type { Card, ClassRow, DeckRow, FileRow } from "@data/types";
import { Button } from "@ui/Button";
import { ConfirmDialog } from "@ui/Dialog";
import { Input } from "@ui/Field";
import { Highlight } from "@ui/Highlight";
import { toast } from "@ui/Toast";
import { glide } from "@ui/motion";
import { plural, sourceNames, whenLabel } from "@features/shared/format";
import { useUrlState } from "@shared/hooks/useUrlState";
import { AddCardsDialog, type AddedCards } from "./AddCardsDialog";
import { CardDialog, type CardDraft } from "./CardDialog";

/** Cards that need attention first; the comfortably remembered ones last. */
const STATE_ORDER = { due: 0, fading: 1, new: 2, fresh: 3 } as const;

/** A short list is quicker to scan than to search. */
const SEARCH_FROM = 12;

function statusOf(card: StudyCard, now: number): string {
  if (card.state === "due") return "Due";
  if (card.state === "new") return "New";
  return `Back ${whenLabel(card.dueAt ?? now, now)}`;
}

interface Props {
  classRow: ClassRow;
  cards: StudyCard[];
  decks: DeckRow[];
  files: FileRow[];
  now: number;
  /** Open the "add cards" dialog with these files ticked (after an upload). */
  addWith: string[] | null;
  onAddClosed: () => void;
  /** Go to where material is added. */
  onAddMaterial: () => void;
}

export function CardsTab({
  classRow,
  cards,
  decks,
  files,
  now,
  addWith,
  onAddClosed,
  onAddMaterial,
}: Props) {
  const saveCards = useSaveDeckCards();
  const createDeck = useCreateDeck();
  const deleteDeck = useDeleteDeck();
  const client = useQueryClient();
  const { userId } = useAuth();
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<StudyCard | null>(null);
  const [writing, setWriting] = useState(false);
  // What is being searched for is part of the address, so it is still there
  // after a refresh. The box is ordinary state, so typing is never held up.
  const url = useUrlState();
  const [query, setQueryText] = useState(() => url.params.get("q") ?? "");
  const setQuery = (text: string) => {
    setQueryText(text);
    url.set({ q: text.trim() || null });
  };
  // The set Lumi wrote most recently in this visit. It stays on screen (no
  // countdown) so the cards can be read before deciding whether to keep them.
  const [added, setAdded] = useState<AddedCards | null>(null);
  // Asked before a whole set goes: one press used to remove up to thirty
  // cards for good, with nothing to bring them back.
  const [removingAdded, setRemovingAdded] = useState(false);

  const sorted = useMemo(
    () =>
      [...cards].sort(
        (a, b) =>
          STATE_ORDER[a.state] - STATE_ORDER[b.state] ||
          (a.dueAt ?? 0) - (b.dueAt ?? 0)
      ),
    [cards]
  );

  // Where a card came from, said when the card is opened: the files its
  // set was written from, a practice test, a chat, or the person's own hand.
  // (Neither cards nor tests used to say what they were made from.)
  const fromOf = (card: StudyCard): string => {
    const deck = decks.find((d) => d.id === card.deckId);
    if (!deck) return "";
    if (deck.card_style === "manual") return "Written by you";
    if (deck.card_style === "missed") return "From a practice test";
    const names = sourceNames(deck.source_files ?? []);
    if (deck.card_style === "chat") return "From a chat with Lumi";
    return names ? `From ${names}` : "";
  };

  const needle = query.trim().toLowerCase();
  const shown = needle
    ? sorted.filter(
        (c) =>
          c.front.toLowerCase().includes(needle) ||
          c.back.toLowerCase().includes(needle) ||
          (c.topic ?? "").toLowerCase().includes(needle)
      )
    : sorted;

  // The set as it stands now, read at the moment it is needed. Read from
  // what this screen was drawn with, an "Undo" pressed a few seconds after
  // it was offered wrote the set back as it had been then, over anything
  // changed in between (a card edited in those seconds lost its edit).
  const deckOf = (card: StudyCard) =>
    (client.getQueryData<DeckRow[]>(keys.decks(userId)) ?? decks).find(
      (d) => d.id === card.deckId
    );

  const removeAdded = () => {
    setRemovingAdded(false);
    if (!added) return;
    const { deckId, count } = added;
    setAdded(null);
    deleteDeck.mutate(deckId, {
      onSuccess: () =>
        toast(`${count} ${plural(count, "card", "cards")} removed`),
      onError: () => toast("Couldn't remove those cards. Try again."),
    });
  };

  const patchCard = async (card: StudyCard, patch: Partial<Card>) => {
    const deck = deckOf(card);
    if (!deck) throw new Error("Deck not found");
    const next = deck.cards.map((c, i) =>
      i === card.index ? { ...c, ...patch } : c
    );
    await saveCards.mutateAsync({ deckId: deck.id, cards: next });
  };

  // "Undo", after a card was deleted. If the card cannot be brought back it
  // says so and offers to try again: it used to fail without a word, and
  // the card stayed deleted behind an "Undo" that had seemed to work.
  const bringBack = (card: StudyCard) =>
    void patchCard(card, { deleted: false }).catch(() =>
      toast("Couldn't bring the card back.", {
        label: "Try again",
        onClick: () => bringBack(card),
      })
    );

  const remove = async (card: StudyCard) => {
    setOpen(null);
    try {
      await patchCard(card, { deleted: true });
      toast("Card deleted", {
        label: "Undo",
        onClick: () => bringBack(card),
      });
    } catch {
      toast("Couldn't delete the card. Try again.");
    }
  };

  const saveEdit = (draft: CardDraft) => patchCard(editing!, draft);

  // Handwritten cards live together in one set per class.
  const saveNew = async (draft: CardDraft) => {
    const manual = decks.find((d) => d.card_style === "manual");
    if (manual) {
      await saveCards.mutateAsync({
        deckId: manual.id,
        cards: [...manual.cards, { ...draft, id: manual.cards.length + 1 }],
      });
    } else {
      await createDeck.mutateAsync({
        classId: classRow.id,
        cards: [{ ...draft, id: 1 }],
        sources: [],
        style: "manual",
      });
    }
    toast("Card added");
  };

  const dialogs = (
    <>
      <AddCardsDialog
        open={adding || addWith !== null}
        onClose={() => {
          setAdding(false);
          onAddClosed();
        }}
        classRow={classRow}
        files={files}
        existing={cards.map((c) => c.front)}
        preselect={addWith}
        onAdded={setAdded}
      />
      <CardDialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        initial={editing ? { front: editing.front, back: editing.back } : null}
        onSave={saveEdit}
      />
      <CardDialog
        open={writing}
        onClose={() => setWriting(false)}
        initial={null}
        onSave={saveNew}
      />
      <ConfirmDialog
        open={removingAdded}
        onClose={() => setRemovingAdded(false)}
        onConfirm={removeAdded}
        title={
          added?.count === 1
            ? "Remove the new card?"
            : `Remove the ${added?.count ?? ""} new cards?`
        }
        message="The cards Lumi just added will be deleted. This can't be undone."
        confirmLabel={added?.count === 1 ? "Remove card" : "Remove cards"}
        danger
      />
    </>
  );

  if (cards.length === 0) {
    // With nothing Lumi can read, the first thing to do is add something.
    // (This used to offer cards "from the class name alone".)
    const hasMaterial = readable(files).length > 0;
    return (
      <div className="max-w-xl">
        <p className="text-lead text-pencil">
          {hasMaterial
            ? "Lumi can write cards from the material in this class."
            : "Add your notes, slides or readings and Lumi writes cards from them. You can also write cards yourself, or ask for some on a topic you name."}
        </p>
        <div className="mt-6 flex flex-wrap gap-2">
          {hasMaterial ? (
            <Button
              icon={<Sparkle size={18} weight="fill" />}
              onClick={() => setAdding(true)}
            >
              Make cards
            </Button>
          ) : (
            <Button onClick={onAddMaterial}>Add material</Button>
          )}
          <Button variant="quiet" onClick={() => setWriting(true)}>
            Write one yourself
          </Button>
          {!hasMaterial && (
            <Button variant="quiet" onClick={() => setAdding(true)}>
              Cards on a topic
            </Button>
          )}
        </div>
        {dialogs}
      </div>
    );
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-body text-pencil">
          Highlighted cards are still in your memory.
        </p>
        <div className="flex gap-2">
          <Button
            variant="soft"
            size="sm"
            icon={<Sparkle size={16} weight="fill" />}
            onClick={() => setAdding(true)}
          >
            Add cards
          </Button>
          <Button
            variant="quiet"
            size="sm"
            icon={<Plus size={16} weight="bold" />}
            onClick={() => setWriting(true)}
          >
            Write a card
          </Button>
        </div>
      </div>

      {added && decks.some((d) => d.id === added.deckId) && (
        <p
          role="status"
          className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-body text-ink"
        >
          <span>
            {added.count} new {plural(added.count, "card", "cards")} added.
            {added.topic
              ? ` They are on "${added.topic}", from general knowledge and not from your material.`
              : added.sampled
                ? " The material was long, so Lumi worked from a sample of it."
                : ""}
          </span>
          <Button
            variant="quiet"
            size="sm"
            onClick={() => setRemovingAdded(true)}
          >
            Remove {added.count === 1 ? "it" : "them"}
          </Button>
        </p>
      )}

      {cards.length > SEARCH_FROM && (
        <div className="mt-4 max-w-sm">
          <Input
            // A plain field with a search keyboard: the browser's own search
            // box brings a clear button drawn in its colors, not this app's.
            type="text"
            inputMode="search"
            enterKeyHint="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Find a card"
            aria-label="Find a card"
            autoComplete="off"
          />
        </div>
      )}

      {shown.length === 0 && (
        <p className="mt-6 text-body text-pencil">
          No card matches "{query.trim()}".
        </p>
      )}

      <ul className="mt-4 flex flex-col">
        {shown.map((card) => {
          const isOpen = open === card.key;
          return (
            <li key={card.key} className="-mx-3">
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => setOpen(isOpen ? null : card.key)}
                className={`flex w-full items-baseline justify-between gap-6 rounded-control px-3 py-3 text-left transition-colors duration-100 hover:bg-wash ${
                  isOpen ? "bg-wash" : ""
                }`}
              >
                <span className="read min-w-0 text-ink">
                  <Highlight
                    draw={false}
                    fill={card.state === "fresh" ? 1 : 0}
                    soft={card.state === "fading" ? 1 : 0}
                  >
                    {card.front}
                  </Highlight>
                </span>
                <span
                  className={`tnum shrink-0 text-body ${
                    card.state === "due"
                      ? "font-semibold text-ink"
                      : "text-pencil"
                  }`}
                >
                  {statusOf(card, now)}
                </span>
              </button>
              <AnimatePresence initial={false}>
                {isOpen && (
                  <motion.div
                    className="overflow-hidden"
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={glide}
                  >
                    <div className="px-3 pb-4 pt-1">
                      <p className="read max-w-2xl text-pencil">{card.back}</p>
                      {fromOf(card) && (
                        <p className="mt-2 max-w-2xl text-caption text-pencil wrap-anywhere">
                          {fromOf(card)}
                        </p>
                      )}
                      <div className="mt-3 flex gap-1">
                        <Button
                          variant="quiet"
                          size="sm"
                          icon={<PencilSimple size={16} />}
                          onClick={() => setEditing(card)}
                        >
                          Edit
                        </Button>
                        <Button
                          variant="quiet"
                          size="sm"
                          icon={<Trash size={16} />}
                          onClick={() => void remove(card)}
                        >
                          Delete
                        </Button>
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </li>
          );
        })}
      </ul>
      {dialogs}
    </div>
  );
}
