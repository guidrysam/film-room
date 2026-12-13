"use client";

import { useEffect, useRef, useState } from "react";
import {
  limitToLast,
  onChildAdded,
  push,
  query,
  ref,
  serverTimestamp,
} from "firebase/database";
import { db } from "@/lib/firebase";

type ChatMessage = {
  id: string;
  uid: string;
  name: string;
  text: string;
  createdAt: number | null;
};

const MAX_LEN = 400;

/**
 * Signed-in text chat for a watch-together room (RTDB `rooms/{id}/chat`).
 * Coach voice remains a separate optional path.
 */
export default function RoomChat(props: {
  roomId: string;
  uid: string;
  displayName?: string | null;
}) {
  const { roomId, uid, displayName } = props;
  const [open, setOpen] = useState(true);
  const [draft, setDraft] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const seen = useRef(new Set<string>());

  useEffect(() => {
    seen.current.clear();
    setMessages([]);
    if (!roomId) return;
    const chatQuery = query(
      ref(db, `rooms/${roomId}/chat`),
      limitToLast(80),
    );
    const unsub = onChildAdded(chatQuery, (snap) => {
      const id = snap.key;
      if (!id || seen.current.has(id)) return;
      seen.current.add(id);
      const raw = snap.val() as Record<string, unknown> | null;
      if (!raw || typeof raw.text !== "string") return;
      const text = raw.text.trim();
      if (!text) return;
      const msg: ChatMessage = {
        id,
        uid: typeof raw.uid === "string" ? raw.uid : "",
        name:
          typeof raw.name === "string" && raw.name.trim()
            ? raw.name.trim()
            : "Watcher",
        text,
        createdAt: typeof raw.createdAt === "number" ? raw.createdAt : null,
      };
      setMessages((prev) => [...prev, msg].slice(-80));
    });
    return () => unsub();
  }, [roomId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, open]);

  const send = async () => {
    const text = draft.trim().slice(0, MAX_LEN);
    if (!text || !roomId || sending) return;
    setSending(true);
    setError(null);
    try {
      await push(ref(db, `rooms/${roomId}/chat`), {
        uid,
        name: (displayName || "Watcher").trim().slice(0, 48) || "Watcher",
        text,
        createdAt: serverTimestamp(),
      });
      setDraft("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not send.");
    } finally {
      setSending(false);
    }
  };

  if (!roomId || !uid) return null;

  return (
    <div className="pointer-events-auto fixed bottom-4 left-4 z-[10040] w-[min(20rem,calc(100vw-2rem))]">
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="rounded-lg border border-white/15 bg-zinc-950/95 px-3 py-2 text-xs font-semibold text-zinc-100 shadow-xl backdrop-blur-md"
        >
          Chat{messages.length ? ` (${messages.length})` : ""}
        </button>
      ) : (
        <div className="flex max-h-[min(22rem,50vh)] flex-col overflow-hidden rounded-xl border border-white/12 bg-zinc-950/95 shadow-2xl shadow-black/50 ring-1 ring-white/[0.06] backdrop-blur-md">
          <div className="flex items-center justify-between border-b border-white/[0.08] px-3 py-2">
            <p className="text-xs font-semibold text-zinc-100">Room chat</p>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-[11px] text-zinc-400 hover:text-zinc-200"
            >
              Hide
            </button>
          </div>
          <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto px-3 py-2">
            {messages.length === 0 ? (
              <p className="text-[11px] text-zinc-500">
                Say something — everyone in this room can see it.
              </p>
            ) : (
              messages.map((m) => (
                <div key={m.id} className="text-[11px] leading-snug">
                  <span
                    className={
                      m.uid === uid
                        ? "font-semibold text-blue-200"
                        : "font-semibold text-zinc-300"
                    }
                  >
                    {m.name}
                  </span>{" "}
                  <span className="text-zinc-200">{m.text}</span>
                </div>
              ))
            )}
            <div ref={bottomRef} />
          </div>
          {error ? (
            <p className="px-3 pb-1 text-[10px] text-rose-300">{error}</p>
          ) : null}
          <form
            className="flex gap-1.5 border-t border-white/[0.08] p-2"
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <input
              type="text"
              value={draft}
              maxLength={MAX_LEN}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Message the room…"
              className="min-w-0 flex-1 rounded-md border border-white/10 bg-black/40 px-2 py-1.5 text-xs text-zinc-50 placeholder:text-zinc-500 focus:border-blue-500/40 focus:outline-none"
              autoComplete="off"
            />
            <button
              type="submit"
              disabled={sending || !draft.trim()}
              className="rounded-md border border-blue-500/40 bg-blue-600/90 px-2.5 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
            >
              Send
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
