"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { apiUrl } from "@/lib/api";
import { initials, useSession } from "@/lib/session";

type InboxItem = {
  otherId: string;
  fullName: string;
  photoPath: string | null;
  clientType: string;
  body: string;
  createdAt: string;
  unread: number;
};

type DirectMessage = {
  messageId: string;
  senderId: string;
  body: string;
  createdAt: string;
  mine: boolean;
  imagePath?: string | null;
};

type Person = {
  kind: string;
  id: string;
  name: string;
  detail: string | null;
  photoPath: string | null;
};

type Other = { id: string; name: string; photoPath?: string | null };

export default function Page() {
  const session = useSession();
  const [inbox, setInbox] = useState<InboxItem[]>([]);
  const [thread, setThread] = useState<DirectMessage[]>([]);
  const [other, setOther] = useState<Other | null>(null);
  const [draft, setDraft] = useState("");
  const [query, setQuery] = useState("");
  const [people, setPeople] = useState<Person[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const id = params.get("with");
    const name = params.get("name");
    const photo = params.get("photo");
    if (id) setOther({ id, name: name || "Conversation", photoPath: photo });
  }, []);

  useEffect(() => {
    if (!session?.clientId) return;
    let ignore = false;
    async function load() {
      try {
        const response = await fetch(`${apiUrl}/api/messages/${session?.clientId}`);
        const rows = (await response.json().catch(() => null)) as InboxItem[] | { message?: string } | null;
        if (ignore) return;
        if (!response.ok || !Array.isArray(rows)) {
          setMessage((rows as { message?: string } | null)?.message ?? "Could not read your messages.");
          return;
        }
        setInbox(rows);
        setMessage(null);
      } catch {
        if (!ignore) setMessage("The Volunteer API is not running yet.");
      } finally {
        if (!ignore) setReady(true);
      }
    }
    void load();
    const timer = window.setInterval(() => void load(), 8000);
    return () => {
      ignore = true;
      window.clearInterval(timer);
    };
  }, [session?.clientId]);

  useEffect(() => {
    if (!session?.clientId || !other) {
      setThread([]);
      return;
    }
    let ignore = false;
    async function load() {
      try {
        const response = await fetch(`${apiUrl}/api/messages/${session?.clientId}/${other?.id}`);
        const rows = (await response.json().catch(() => null)) as DirectMessage[] | { message?: string } | null;
        if (ignore) return;
        if (!response.ok || !Array.isArray(rows)) {
          setMessage((rows as { message?: string } | null)?.message ?? "Could not read this conversation.");
          return;
        }
        setThread(rows);
        setMessage(null);
      } catch {
        if (!ignore) setMessage("The Volunteer API is not running yet.");
      }
    }
    void load();
    const timer = window.setInterval(() => void load(), 4000);
    return () => {
      ignore = true;
      window.clearInterval(timer);
    };
  }, [other, session?.clientId]);

  useEffect(() => {
    const needle = query.trim();
    if (!session?.clientId || needle.length === 0) {
      setPeople([]);
      return;
    }
    let ignore = false;
    const timer = window.setTimeout(() => {
      void fetch(`${apiUrl}/api/community/${session.clientId}/search?q=${encodeURIComponent(needle)}`)
        .then(async (response) => {
          const rows = (await response.json().catch(() => null)) as Person[] | null;
          if (ignore) return;
          const people = Array.isArray(rows) ? rows : [];
          setPeople(people.filter((person) => person.kind !== "organisation" && person.id !== session.clientId));
        })
        .catch(() => {
          if (!ignore) setPeople([]);
        });
    }, 200);
    return () => {
      ignore = true;
      window.clearTimeout(timer);
    };
  }, [query, session?.clientId]);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session?.clientId || !other) return;
    const body = draft.trim();
    if (!body) return;
    setSending(true);
    setMessage(null);
    try {
      const form = new FormData();
      form.append("recipientId", other.id);
      form.append("body", body);
      const response = await fetch(`${apiUrl}/api/messages/${session.clientId}`, {
        method: "POST",
        body: form,
      });
      const payload = (await response.json().catch(() => null)) as { message?: string } | null;
      if (!response.ok) {
        setMessage(payload?.message ?? "Could not send this message.");
        return;
      }
      setDraft("");
      const [threadResponse, inboxResponse] = await Promise.all([
        fetch(`${apiUrl}/api/messages/${session.clientId}/${other.id}`),
        fetch(`${apiUrl}/api/messages/${session.clientId}`),
      ]);
      const notes = (await threadResponse.json().catch(() => null)) as DirectMessage[] | null;
      const rows = (await inboxResponse.json().catch(() => null)) as InboxItem[] | null;
      if (threadResponse.ok && Array.isArray(notes)) setThread(notes);
      if (inboxResponse.ok && Array.isArray(rows)) setInbox(rows);
    } catch {
      setMessage("The Volunteer API is not running yet.");
    } finally {
      setSending(false);
    }
  }

  function openPerson(person: Person) {
    setOther({ id: person.id, name: person.name, photoPath: person.photoPath });
    setQuery("");
    setPeople([]);
  }

  return (
    <div className="px-4 py-5 sm:px-6 sm:py-6">
      <p className="text-sm text-ink/45">
        Workspace <span aria-hidden>›</span> <span className="text-ink/80">Messages</span>
      </p>
      <header className="mt-3 max-w-2xl">
        <h1 className="text-3xl font-semibold tracking-tight text-teal">Messages</h1>
        <p className="mt-1 text-sm text-ink/55">Write privately to a volunteer or an organisation.</p>
      </header>
      {!session ? (
        <p className="mt-4 text-sm text-ink/60">
          <Link href="/login" className="font-semibold text-teal underline">
            Log in
          </Link>{" "}
          to send messages.
        </p>
      ) : null}
      {message ? <p className="mt-4 text-sm font-medium text-teal">{message}</p> : null}
      {session?.clientId && other ? (
        <section className="mt-5 max-w-2xl rounded-3xl border border-line bg-white p-5">
          <div className="flex items-center gap-3">
            <button type="button" onClick={() => setOther(null)} aria-label="Back to messages" className="grid h-8 w-8 shrink-0 place-items-center text-teal">
              <span aria-hidden className="block h-2.5 w-2.5 -translate-x-px rotate-45 border-b-2 border-l-2 border-current" />
            </button>
            <Avatar name={other.name} photoPath={other.photoPath ?? null} />
            <h2 className="truncate text-base font-semibold text-ink">{other.name}</h2>
          </div>
          <ul className="mt-4 grid max-h-[28rem] gap-2 overflow-y-auto">
            {thread.length === 0 ? <li className="text-sm text-ink/55">No messages yet. Say hello.</li> : null}
            {thread.map((item) => (
              <li key={item.messageId} className={`max-w-[80%] rounded-2xl px-3 py-2 text-sm ${item.mine ? "ml-auto bg-teal text-white" : "bg-teal/10 text-ink"}`}>
                {item.imagePath ? <img src={`${apiUrl}/uploads/${item.imagePath}`} alt="" className="mb-1 max-h-52 w-full rounded-xl object-cover" /> : null}
                {item.body ? <p>{item.body}</p> : null}
                <p className={`mt-1 text-xs ${item.mine ? "text-white/75" : "text-ink/45"}`}>{showWhen(item.createdAt)}</p>
              </li>
            ))}
          </ul>
          <form onSubmit={(event) => void send(event)} className="mt-4 flex gap-2">
            <input
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              maxLength={1000}
              placeholder="Write a message"
              className="min-w-0 flex-1 rounded-lg border border-line px-3 py-2 text-sm text-ink outline-none focus:border-teal"
            />
            <button type="submit" disabled={sending} className="rounded-lg bg-teal px-3 py-2 text-sm font-semibold text-white hover:bg-teal/90 disabled:opacity-60">
              {sending ? "Sending" : "Send"}
            </button>
          </form>
        </section>
      ) : null}
      {session?.clientId && !other ? (
        <div className="mt-5 max-w-2xl">
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Find a volunteer or organisation to message"
            aria-label="Find a volunteer or organisation to message"
            className="w-full rounded-lg border border-line bg-white px-3 py-2 text-sm text-ink outline-none focus:border-teal"
          />
          {people.length > 0 ? (
            <ul className="mt-3 grid gap-2">
              {people.map((person) => (
                <li key={`${person.kind}-${person.id}`}>
                  <button type="button" onClick={() => openPerson(person)} className="flex w-full items-center gap-3 rounded-2xl border border-line bg-white p-3 text-left hover:bg-teal/5">
                    <Avatar name={person.name} photoPath={person.photoPath} />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-ink">{person.name}</span>
                      <span className="block text-xs text-ink/45">{person.kind === "volunteer" ? "Volunteer" : "Organisation"}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          {ready && inbox.length === 0 && query.trim().length === 0 ? (
            <p className="mt-6 text-sm text-ink/60">No messages yet. Find someone above to start a conversation.</p>
          ) : null}
          {inbox.length > 0 ? (
            <ul className="mt-4 grid gap-2">
              {inbox.map((item) => (
                <li key={item.otherId}>
                  <button type="button" onClick={() => setOther({ id: item.otherId, name: item.fullName, photoPath: item.photoPath })} className="flex w-full items-center gap-3 rounded-2xl border border-line bg-white p-3 text-left hover:bg-teal/5">
                    <Avatar name={item.fullName} photoPath={item.photoPath} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-semibold text-ink">{item.fullName}</span>
                        <span className="shrink-0 text-xs text-ink/45">{showWhen(item.createdAt)}</span>
                      </span>
                      <span className="mt-0.5 block truncate text-sm text-ink/60">{item.body}</span>
                    </span>
                    {item.unread > 0 ? <span className="grid h-5 min-w-5 place-items-center rounded-full bg-teal px-1 text-xs font-semibold text-white">{item.unread}</span> : null}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function Avatar({ name, photoPath }: { name: string; photoPath: string | null }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [photoPath]);
  if (photoPath && !failed) {
    return (
      <img
        src={`${apiUrl}/uploads/${photoPath}`}
        alt=""
        onError={() => setFailed(true)}
        className="h-10 w-10 shrink-0 rounded-full object-cover"
      />
    );
  }
  return <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-teal/10 text-xs font-semibold text-teal">{initials(name)}</span>;
}

function showWhen(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}
