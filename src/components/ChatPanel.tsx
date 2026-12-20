import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useScrollFades } from "../hooks/useScrollFades";
import type {
  ChatMessage as ChatMessageType,
  ExploreScope,
  Note,
} from "../types";
import { ChatMessage, ExploreLink } from "./ChatMessage";
import { ChatInput, type ChatInputHandle } from "./ChatInput";
import { AskScope, type ScopeChip } from "./AskScope";
import { COPY } from "../engine/copy";
import { systemClock } from "../engine/clock";
import { EMPTY_SCOPE, scopeLabel, type RequestScope } from "../engine/request";
import "../styles/ChatPanel.css";

interface ChatPanelProps {
  messages: ChatMessageType[];
  notes: Note[];
  onSubmit: (text: string, scope: RequestScope) => void;
  /** The Help control. Dispatches the help command without parsing text. */
  onHelp?: () => void;
  onJumpToNote: (noteId: string) => void;
  /** Runs an example question within the scope the bar shows, like typing it. */
  onExamplePrompt: (text: string, scope: RequestScope) => void;
  /** Opens Explore (AI 04). */
  onExplore?: (scope: ExploreScope) => void;
  isFirstAssistantMessage: (id: string) => boolean;
}

/* Time leads, because reaching back across years is the one question a
   general-purpose assistant cannot answer about your life. The others show
   the two remaining ways in: by tag and by topic. "How many notes do I have"
   was dropped; it asks the app about itself rather than asking the archive
   about its contents, which teaches the wrong first move. */
const EXAMPLE_PROMPTS = [
  "What did I write last week?",
  "Show me #work notes",
  "What did I write about postgres?",
];

export const ChatPanel = ({
  messages,
  notes,
  onSubmit,
  onHelp,
  onJumpToNote,
  onExamplePrompt,
  onExplore,
  isFirstAssistantMessage,
}: ChatPanelProps) => {
  const logRef = useRef<HTMLOListElement>(null);
  const inputRef = useRef<ChatInputHandle>(null);
  /* Scope lives for this pane session only. Each answer stores the request it
     ran, so a saved conversation still shows what it was scoped to. */
  const [askScope, setAskScope] = useState<RequestScope>(EMPTY_SCOPE);
  const [dismissedPhraseFor, setDismissedPhraseFor] = useState<string | null>(
    null,
  );
  const hasNotes = notes.length > 0;

  /* Years come from the notes themselves rather than a stored "since", so a
     library that is imported, pruned or restored always describes its real
     span. Undated notes would parse to NaN and poison the min/max, so they
     are dropped before comparing, as are imports whose source gave no date:
     their createdAt is the import time, not a year anything was written. */
  const archiveLine = useMemo(() => {
    const years = notes
      .filter((note) => !note.dateUnknown)
      .map((note) => new Date(note.createdAt).getFullYear())
      .filter((year) => Number.isFinite(year));
    if (years.length === 0) return null;
    return COPY.archiveLine(
      notes.length,
      Math.min(...years),
      Math.max(...years),
    );
  }, [notes]);
  const isEmpty = messages.length === 0;

  useEffect(() => {
    const el = logRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [messages.length]);

  // Declared after the auto-scroll so its effect runs once the log has already
  // jumped to the bottom, otherwise it would measure the old position.
  useScrollFades(logRef, [messages.length]);

  const priorUserByMessageId = useMemo(() => {
    const map = new Map<string, string>();
    let lastUser: string | null = null;
    for (const m of messages) {
      if (m.role === "user") {
        lastUser = m.text;
      } else if (lastUser !== null) {
        map.set(m.id, lastUser);
      }
    }
    return map;
  }, [messages]);

  const latestAssistant = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === "assistant") return messages[i];
    }
    return null;
  }, [messages]);

  /* One polite region for the pane, worded by result kind so a screen reader
     hears whether it got passages, a question back, or nothing. */
  const latestAssistantAnnouncement = useMemo(() => {
    if (!latestAssistant) return "";
    const answer = latestAssistant.answer;
    if (answer?.kind === "clarify-meaning") {
      const n = new Set(
        (answer.decisions ?? [])
          .filter((d) => d.eligible)
          .map((d) => d.chunk.noteId),
      ).size;
      return `${COPY.clarifyHeading} ${Math.min(n, 3)} passages share your words.`;
    }
    const source = answer?.sources[0];
    if (source) {
      const title = source.noteTitle.trim() || "untitled note";
      return `${COPY.matchingPassages} from ${title}. ${source.text}`;
    }
    return latestAssistant.text;
  }, [latestAssistant]);

  const submit = useCallback(
    (text: string) => onSubmit(text, askScope),
    [onSubmit, askScope],
  );

  const searchAgain = useCallback((raw: string) => {
    inputRef.current?.restore(raw);
  }, []);

  const searchMeaning = useCallback(
    (raw: string, terms: string[]) => {
      const next = { ...askScope, contextTerms: terms };
      setAskScope(next);
      onSubmit(raw, next);
      inputRef.current?.focus();
    },
    [askScope, onSubmit],
  );

  const focusInput = useCallback(() => inputRef.current?.focus(), []);

  /* The pane's own way into Explore: this pane's From and To, and whatever
     is typed as the topic, read at the moment it is followed. */
  const paneScope = (topic: string): ExploreScope => {
    const clock = systemClock();
    return {
      topic: topic.trim(),
      from: askScope.from,
      to: askScope.to,
      basis: "created",
      tags: [],
      collections: [],
      timeZone: clock.timeZone,
      capturedNow: clock.now.toISOString(),
      compare: null,
    };
  };

  /* The date chip shows a From/To filter when one is set. Otherwise it shows
     the interval the last question's own date phrase resolved to, so the
     reader can see which dates "recently" meant. Removing that one puts the
     question back without its date, ready to run wider. */
  const dateChip = useMemo((): ScopeChip | null => {
    const filter = scopeLabel(askScope, systemClock());
    if (filter)
      return {
        label: filter,
        onRemove: () => setAskScope((s) => ({ ...s, from: null, to: null })),
      };
    const answer = latestAssistant?.answer;
    const request = answer?.request;
    if (
      !latestAssistant ||
      latestAssistant.id === dismissedPhraseFor ||
      request?.date?.source !== "phrase" ||
      typeof answer?.interval !== "string"
    )
      return null;
    const id = latestAssistant.id;
    const withoutDate = [request.topic, request.tag ? `#${request.tag}` : ""]
      .filter(Boolean)
      .join(" ");
    return {
      label: answer.interval,
      onRemove: () => {
        setDismissedPhraseFor(id);
        inputRef.current?.restore(withoutDate);
      },
    };
  }, [askScope, latestAssistant, dismissedPhraseFor]);

  return (
    <section
      id="chat-panel"
      aria-label={COPY.chatRegion}
      className={isEmpty ? "chat chat--empty" : "chat"}
    >
      {isEmpty ? (
        <div className="chat__empty">
          <h2 className="chat__empty-title">{COPY.askTitle}</h2>
          {/* No second check for notes existing: an empty library yields no
              years, and archiveLine is already null in that case. */}
          {archiveLine && <p className="chat__empty-archive">{archiveLine}</p>}
          <p className="chat__empty-body">
            {hasNotes ? COPY.archiveContract : COPY.emptyNotesChat}
          </p>
          {hasNotes && (
            <div className="chat__examples">
              {EXAMPLE_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  className="chat__example"
                  onClick={() => onExamplePrompt(prompt, askScope)}
                >
                  {prompt}
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <>
          <h2 className="sr-only">Conversation</h2>
          <ol
            ref={logRef}
            className="chat__log scroll-fades"
            aria-label="Conversation"
          >
            {messages.map((message) => (
              <ChatMessage
                key={message.id}
                message={message}
                userQuery={priorUserByMessageId.get(message.id) ?? null}
                notes={notes}
                onJumpToNote={onJumpToNote}
                onSearchAgain={searchAgain}
                onSearchMeaning={searchMeaning}
                onHelp={onHelp}
                onExplore={onExplore}
                defaultReasoningExpanded={
                  message.role === "assistant" &&
                  isFirstAssistantMessage(message.id)
                }
              />
            ))}
          </ol>
          <div className="sr-only" aria-live="polite" aria-atomic="true">
            {latestAssistantAnnouncement}
          </div>
        </>
      )}

      <ChatInput ref={inputRef} disabled={!hasNotes} onSubmit={submit}>
        <AskScope
          dateChip={dateChip}
          meaningTerms={askScope.contextTerms}
          onRemoveMeaning={() =>
            setAskScope((s) => ({ ...s, contextTerms: [] }))
          }
          from={askScope.from}
          to={askScope.to}
          onChangeDates={(from, to) => setAskScope((s) => ({ ...s, from, to }))}
          onFocusInput={focusInput}
          disabled={!hasNotes}
        />
        {hasNotes && (
          <ExploreLink
            scope={paneScope("")}
            onExplore={
              onExplore &&
              (() => onExplore(paneScope(inputRef.current?.getText() ?? "")))
            }
            className="chat__explore"
            label={COPY.explore.paneLink}
          />
        )}
      </ChatInput>
    </section>
  );
};
