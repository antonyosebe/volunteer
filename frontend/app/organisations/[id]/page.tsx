import { Suspense } from "react";
import { PageFrame, Notice } from "@/components/page-frame";
import { apiUrl, getJson } from "@/lib/api";

type PublicOrganisation = {
  name?: string;
  country?: string | null;
  city?: string | null;
  address?: string | null;
  mission?: string | null;
  vision?: string | null;
  description?: string | null;
  logoPath?: string | null;
  donationLabel?: string | null;
  donationValue?: string | null;
};

async function Organisation({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const result = await getJson<PublicOrganisation>(`/api/organisations/${id}`);
  const organisation = result.data;
  const place = [organisation?.city, organisation?.country].filter(Boolean).join(", ");
  const logo = organisation?.logoPath ? `${apiUrl}/uploads/${organisation.logoPath}` : null;
  const donation = organisation?.donationValue?.trim() ?? "";
  const href = donationHref(donation);
  const sections = [
    organisation?.mission ? { label: "Mission", value: organisation.mission } : null,
    organisation?.vision ? { label: "Vision", value: organisation.vision } : null,
    organisation?.description ? { label: "Description", value: organisation.description } : null,
  ].filter((item): item is { label: string; value: string } => Boolean(item));

  return (
    <PageFrame title={organisation?.name ?? "Organisation"}>
      {result.error ? <Notice>{result.error === "The server returned 404." ? "This organisation is not public." : result.error}</Notice> : null}
      {organisation?.name ? (
        <div className="grid gap-6">
          <div className="flex items-center gap-4">
            {logo ? (
              <span className="grid h-16 w-16 shrink-0 overflow-hidden rounded-2xl bg-white">
                <img src={logo} alt="" className="h-full w-full object-contain" />
              </span>
            ) : null}
            <div>
              {place ? <p className="text-sm text-ink/60">{place}</p> : null}
              {organisation.address ? <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-ink">{organisation.address}</p> : null}
            </div>
          </div>
          {sections.length > 0 ? (
            <div className="grid gap-4">
              {sections.map((section) => (
                <section key={section.label}>
                  <h2 className="text-sm font-semibold text-ink">{section.label}</h2>
                  <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-ink/80">{section.value}</p>
                </section>
              ))}
            </div>
          ) : (
            <p className="text-sm leading-6 text-ink/60">This organisation has not added a description yet.</p>
          )}
          {donation ? (
            <div>
              {href ? (
                <a href={href} target="_blank" rel="noopener noreferrer" className="inline-block rounded-full bg-teal px-5 py-3 text-sm font-medium text-white hover:bg-teal/90">
                  {organisation.donationLabel?.trim() || "Donate"}
                </a>
              ) : (
                <div className="rounded-xl border border-line bg-white p-4">
                  <p className="text-xs text-ink/45">{organisation.donationLabel?.trim() || "Donate"}</p>
                  <p className="mt-1 text-sm font-semibold break-words text-ink">{donation}</p>
                </div>
              )}
            </div>
          ) : null}
        </div>
      ) : null}
    </PageFrame>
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

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<p className="px-4 py-10">Loading organisation</p>}>
      <Organisation params={params} />
    </Suspense>
  );
}
