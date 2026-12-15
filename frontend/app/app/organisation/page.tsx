"use client";

import { ChangeEvent, FormEvent, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { apiUrl } from "@/lib/api";
import { initials, useSession, writeSession } from "@/lib/session";

type Organisation = {
  name: string;
  email: string;
  country: string | null;
  city: string | null;
  status: string;
  memberRole: string;
  address: string | null;
  mission: string | null;
  vision: string | null;
  description: string | null;
  logoPath: string | null;
  donationLabel: string | null;
  donationValue: string | null;
};

type Draft = {
  name: string;
  city: string;
  country: string;
  address: string;
  mission: string;
  vision: string;
  description: string;
  donationLabel: string;
  donationValue: string;
};

const emptyDraft: Draft = {
  name: "",
  city: "",
  country: "",
  address: "",
  mission: "",
  vision: "",
  description: "",
  donationLabel: "",
  donationValue: "",
};

export default function Page() {
  const session = useSession();
  const [organisation, setOrganisation] = useState<Organisation | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [editing, setEditing] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [removeLogo, setRemoveLogo] = useState(false);
  const [logoVersion, setLogoVersion] = useState(0);
  const openedAt = useRef(0);
  const name = editing ? draft.name || "Your organisation" : organisation?.name || session?.fullName || "Your organisation";
  const approved = organisation?.status === "approved";
  const canEdit = organisation?.memberRole === "org_admin";
  const shownLogo = logoPreview || (removeLogo ? null : logoAddress(organisation?.logoPath, logoVersion));

  useEffect(() => {
    if (!session?.clientId) return;
    let ignore = false;
    async function load() {
      try {
        const response = await fetch(`${apiUrl}/api/organisation/${session?.clientId}`);
        const body = (await response.json().catch(() => null)) as (Organisation & { message?: string }) | null;
        if (ignore) return;
        if (!response.ok || !body?.name) {
          setMessage(body?.message ?? "Your organisation is not on file yet.");
          return;
        }
        setOrganisation(body);
        setDraft(draftFrom(body, session?.fullName));
      } catch {
        if (!ignore) setMessage("The Volunteer API is not running yet.");
      }
    }
    void load();
    return () => {
      ignore = true;
    };
  }, [session?.clientId]);

  function startEdit() {
    openedAt.current = Date.now();
    setDraft(draftFrom(organisation, session?.fullName));
    setLogoFile(null);
    setRemoveLogo(false);
    setLogoPreview((current) => {
      if (current) URL.revokeObjectURL(current);
      return null;
    });
    setMessage(null);
    setEditing(true);
  }

  function stopEdit() {
    setLogoFile(null);
    setRemoveLogo(false);
    setLogoPreview((current) => {
      if (current) URL.revokeObjectURL(current);
      return null;
    });
    setEditing(false);
    setMessage(null);
  }

  function pickLogo(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    event.target.value = "";
    if (!file) return;
    const allowed = ["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.type);
    if (!allowed) {
      setMessage("Choose a JPEG, PNG, WEBP, or GIF image.");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setMessage("That image is larger than 2 MB.");
      return;
    }
    const url = URL.createObjectURL(file);
    setLogoPreview((current) => {
      if (current) URL.revokeObjectURL(current);
      return url;
    });
    setLogoFile(file);
    setRemoveLogo(false);
    setMessage(null);
  }

  function clearLogo() {
    setLogoFile(null);
    setRemoveLogo(true);
    setLogoPreview((current) => {
      if (current) URL.revokeObjectURL(current);
      return null;
    });
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (Date.now() - openedAt.current < 600) return;
    if (!session?.clientId) return;
    const problem = validateDraft(draft);
    if (problem) {
      setMessage(problem);
      return;
    }
    setPending(true);
    setMessage(null);
    let logoPath = organisation?.logoPath ?? null;
    try {
      if (logoFile || (removeLogo && logoPath)) {
        const logoResponse = logoFile
          ? await fetch(`${apiUrl}/api/organisation/${session.clientId}/logo`, {
              method: "PUT",
              body: logoBody(logoFile),
            })
          : await fetch(`${apiUrl}/api/organisation/${session.clientId}/logo`, { method: "DELETE" });
        const logoResult = (await logoResponse.json().catch(() => null)) as { message?: string; logoPath?: string | null } | null;
        if (!logoResponse.ok) {
          setMessage(logoResult?.message ?? "Could not save the logo.");
          return;
        }
        logoPath = logoFile ? logoResult?.logoPath ?? logoPath : null;
        setOrganisation((current) => (current ? { ...current, logoPath } : current));
        setLogoVersion(Date.now());
        setLogoFile(null);
        setRemoveLogo(false);
        setLogoPreview((current) => {
          if (current) URL.revokeObjectURL(current);
          return null;
        });
      }

      const response = await fetch(`${apiUrl}/api/organisation/${session.clientId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draft),
      });
      const body = (await response.json().catch(() => null)) as { message?: string } | null;
      if (!response.ok) {
        setMessage(body?.message ?? "Could not save the profile.");
        return;
      }
      const saved = savedOrganisation(draft, logoPath);
      setOrganisation((current) => (current ? { ...current, ...saved } : current));
      writeSession({ fullName: saved.name });
      setEditing(false);
      setMessage("Profile saved.");
    } catch {
      setMessage("The Volunteer API is not running yet.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="px-4 py-5 sm:px-6 sm:py-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink/45">
          Workspace <span aria-hidden>›</span> <span className="text-ink/80">Profile</span>
        </p>
        {canEdit && !editing ? (
          <button type="button" onClick={startEdit} className="rounded-lg bg-teal px-3 py-2 text-sm font-semibold text-white hover:bg-teal/90">
            Edit profile
          </button>
        ) : null}
      </div>
      <form id="organisation-profile" onSubmit={save} className="mt-3 rounded-2xl border border-line bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-4">
          <Logo shown={shownLogo} name={name} />
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-tight text-ink">{name}</h1>
            {editing ? (
              <>
                <label className="cursor-pointer rounded-lg bg-[#178a45] px-3 py-2 text-sm font-semibold text-white hover:bg-[#14763b]">
                  Choose logo
                  <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="sr-only" onChange={pickLogo} />
                </label>
                {shownLogo ? (
                  <button type="button" onClick={clearLogo} className="rounded-lg bg-[#d92d20] px-3 py-2 text-sm font-semibold text-white hover:bg-[#b42318]">
                    Remove
                  </button>
                ) : null}
              </>
            ) : null}
          </div>
        </div>
        <div className="mt-5 grid gap-4">
          <section className="rounded-xl border border-line p-4">
            <h2 className="text-sm font-semibold text-ink">Organisation</h2>
            <dl className="mt-3 grid gap-4 md:grid-cols-2">
              <ProfileField label="Name" editing={editing} value={draft.name} shown={organisation?.name} maxLength={200} onChange={(value) => setDraft({ ...draft, name: value })} />
              <Field label="Email" value={organisation?.email || session?.email} />
              <ProfileField label="City" editing={editing} value={draft.city} shown={organisation?.city} maxLength={120} onChange={(value) => setDraft({ ...draft, city: value })} />
              <ProfileField label="Country" editing={editing} value={draft.country} shown={organisation?.country} maxLength={120} onChange={(value) => setDraft({ ...draft, country: value })} />
              <ProfileArea label="Address" editing={editing} value={draft.address} shown={organisation?.address} maxLength={400} rows={2} onChange={(value) => setDraft({ ...draft, address: value })} />
            </dl>
          </section>
          <section className="rounded-xl border border-line p-4">
            <h2 className="text-sm font-semibold text-ink">About</h2>
            <dl className="mt-3 grid gap-4 md:grid-cols-2">
              <ProfileArea label="Mission" editing={editing} value={draft.mission} shown={organisation?.mission} maxLength={1000} rows={4} onChange={(value) => setDraft({ ...draft, mission: value })} />
              <ProfileArea label="Vision" editing={editing} value={draft.vision} shown={organisation?.vision} maxLength={1000} rows={4} onChange={(value) => setDraft({ ...draft, vision: value })} />
              <ProfileArea label="Description" editing={editing} value={draft.description} shown={organisation?.description} maxLength={2000} rows={5} onChange={(value) => setDraft({ ...draft, description: value })} />
            </dl>
          </section>
          <div className="grid gap-4 md:grid-cols-2">
            <section className="rounded-xl border border-line p-4">
              <h2 className="text-sm font-semibold text-ink">Donation</h2>
              <p className="mt-1 text-sm leading-6 text-ink/55">Add a link, an account, or another detail people can use to donate.</p>
              {editing ? (
                <dl className="mt-3 grid gap-4">
                  <ProfileField label="Donation description" editing value={draft.donationLabel} shown={draft.donationLabel} maxLength={120} placeholder="How people can donate" onChange={(value) => setDraft({ ...draft, donationLabel: value })} />
                  <ProfileField label="Donation link or account" editing value={draft.donationValue} shown={draft.donationValue} maxLength={500} placeholder="https://… or an account number" onChange={(value) => setDraft({ ...draft, donationValue: value })} />
                </dl>
              ) : (
                <div className="mt-3">
                  <Donation label={organisation?.donationLabel} value={organisation?.donationValue} />
                </div>
              )}
            </section>
            <section className="rounded-xl border border-line p-4">
              <h2 className="text-sm font-semibold text-ink">Account</h2>
              <dl className="mt-3 grid gap-4">
                <Field label="Role" value={organisation ? (organisation.memberRole === "org_admin" ? "Admin" : "Member") : session ? "Admin" : undefined} />
                <Field label="Status" value={organisation ? statusLabel(organisation.status) : undefined} />
              </dl>
              <p className="mt-4 text-sm leading-6 text-ink/60">
                {organisation
                  ? approved
                    ? "Your organisation is approved and can be shown publicly."
                    : "Your organisation stays pending until a staff admin approves it."
                  : "Sign in to see your organisation."}
              </p>
            </section>
          </div>
        </div>
        {editing ? (
          <div className="mt-4 flex items-center gap-2">
            <button type="submit" disabled={pending} className="rounded-lg bg-teal px-3 py-2 text-sm font-semibold text-white hover:bg-teal/90 disabled:opacity-60">
              {pending ? "Saving" : "Save"}
            </button>
            <button type="button" onClick={stopEdit} className="rounded-lg border border-line bg-white px-3 py-2 text-sm font-medium text-ink hover:bg-teal/5">
              Cancel
            </button>
          </div>
        ) : null}
        {message ? <p className="mt-4 text-sm font-medium text-teal">{message}</p> : null}
        {session ? null : (
          <p className="mt-4 text-sm text-ink/60">
            <Link href="/login" className="font-semibold text-teal underline">
              Log in
            </Link>{" "}
            to see your organisation.
          </p>
        )}
      </form>
    </div>
  );
}

function draftFrom(organisation: Organisation | null, fullName?: string | null): Draft {
  return {
    name: organisation?.name || fullName || "",
    city: organisation?.city ?? "",
    country: organisation?.country ?? "",
    address: organisation?.address ?? "",
    mission: organisation?.mission ?? "",
    vision: organisation?.vision ?? "",
    description: organisation?.description ?? "",
    donationLabel: organisation?.donationLabel ?? "",
    donationValue: organisation?.donationValue ?? "",
  };
}

function savedOrganisation(draft: Draft, logoPath: string | null) {
  const trim = (value: string) => value.trim();
  return {
    name: trim(draft.name),
    city: trim(draft.city) || null,
    country: trim(draft.country) || null,
    address: trim(draft.address) || null,
    mission: trim(draft.mission) || null,
    vision: trim(draft.vision) || null,
    description: trim(draft.description) || null,
    donationLabel: trim(draft.donationLabel) || null,
    donationValue: trim(draft.donationValue) || null,
    logoPath,
  };
}

function validateDraft(draft: Draft) {
  if (draft.name.trim().length === 0) return "Enter the organisation name.";
  if (draft.name.trim().length > 200) return "Enter an organisation name of 200 characters or fewer.";
  if (draft.city.trim().length > 120) return "Enter a city of 120 characters or fewer.";
  if (draft.country.trim().length > 120) return "Enter a country of 120 characters or fewer.";
  if (draft.address.trim().length > 400) return "Enter an address of 400 characters or fewer.";
  if (draft.mission.trim().length > 1000) return "Enter a mission of 1000 characters or fewer.";
  if (draft.vision.trim().length > 1000) return "Enter a vision of 1000 characters or fewer.";
  if (draft.description.trim().length > 2000) return "Enter a description of 2000 characters or fewer.";
  const label = draft.donationLabel.trim();
  const donation = draft.donationValue.trim();
  if (label && !donation) return "Enter a donation link or account.";
  if (label.length > 120) return "Enter a donation description of 120 characters or fewer.";
  if (donation.length > 500) return "Enter a donation link or account of 500 characters or fewer.";
  if (donation && /^[a-z][a-z0-9+.-]*:\/\//i.test(donation) && !/^https?:\/\//i.test(donation)) {
    return "A donation link must start with http:// or https://.";
  }
  if (/^https?:\/\//i.test(donation) && /\s/.test(donation)) return "Enter a donation link without spaces.";
  return null;
}

function statusLabel(status: string) {
  return status.charAt(0).toUpperCase() + status.slice(1);
}

function Logo({ shown, name }: { shown: string | null; name: string }) {
  if (shown) {
    return (
      <span className="grid h-16 w-16 shrink-0 overflow-hidden rounded-2xl bg-white">
        <img src={shown} alt="" className="h-full w-full object-contain" />
      </span>
    );
  }
  return <span className="grid h-16 w-16 place-items-center rounded-2xl bg-teal/10 text-lg font-semibold text-teal">{initials(name)}</span>;
}

function ProfileField({
  label,
  editing,
  value,
  shown,
  onChange,
  maxLength,
  placeholder,
}: {
  label: string;
  editing: boolean;
  value: string;
  shown?: string | null;
  onChange: (value: string) => void;
  maxLength?: number;
  placeholder?: string;
}) {
  if (!editing) return <Field label={label} value={shown} />;
  return (
    <div>
      <label className="grid gap-1 text-xs text-ink/45">
        {label}
        <input
          value={value}
          required={label === "Name"}
          maxLength={maxLength}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder ?? (label === "Name" ? "Organisation name" : label)}
          className="rounded-lg border border-line bg-[#f3f4f6] px-3 py-2 text-sm font-semibold text-ink outline-none focus:border-teal"
        />
      </label>
    </div>
  );
}

function ProfileArea({
  label,
  editing,
  value,
  shown,
  onChange,
  maxLength,
  rows,
}: {
  label: string;
  editing: boolean;
  value: string;
  shown?: string | null;
  onChange: (value: string) => void;
  maxLength: number;
  rows: number;
}) {
  if (!editing) return <Field label={label} value={shown} long />;
  return (
    <label className="grid gap-1 text-xs text-ink/45">
      {label}
      <textarea
        value={value}
        maxLength={maxLength}
        rows={rows}
        onChange={(event) => onChange(event.target.value)}
        className="resize-y rounded-lg border border-line bg-[#f3f4f6] px-3 py-2 text-sm font-semibold text-ink outline-none focus:border-teal"
      />
    </label>
  );
}

function Donation({ label, value }: { label?: string | null; value?: string | null }) {
  const shown = value?.trim();
  if (!shown) return <Field label="Donation" value={null} />;
  const href = donationHref(shown);
  const title = label?.trim() || "Donate";
  if (href) {
    return (
      <div>
        <dt className="text-xs text-ink/45">Donation</dt>
        <dd className="mt-1">
          <a href={href} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold text-teal underline">
            {title}
          </a>
        </dd>
      </div>
    );
  }
  return (
    <div>
      <dt className="text-xs text-ink/45">{title}</dt>
      <dd className="mt-1 text-sm font-semibold break-words text-ink">{shown}</dd>
    </div>
  );
}

function Field({ label, value, long = false }: { label: string; value?: string | null; long?: boolean }) {
  const shown = value?.trim();
  return (
    <div>
      <dt className="text-xs text-ink/45">{label}</dt>
      <dd className={`mt-1 text-sm ${long ? "whitespace-pre-wrap leading-6" : ""} ${shown ? "font-semibold text-ink" : "text-ink/40"}`}>{shown || "Not added"}</dd>
    </div>
  );
}

function donationHref(value: string) {
  if (!/^https?:\/\//i.test(value) || /\s/.test(value)) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.toString();
  } catch {
    return null;
  }
}

function logoAddress(path: string | null | undefined, version: number) {
  if (!path) return null;
  const stamp = version ? `?v=${version}` : "";
  return `${apiUrl}/uploads/${path}${stamp}`;
}

function logoBody(file: File) {
  const form = new FormData();
  form.append("logo", file);
  return form;
}
