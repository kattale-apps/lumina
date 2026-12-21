import { fetchQuery } from "convex/nextjs";
import { api } from "../../../../convex/_generated/api";

/**
 * Checkout terms as a file to keep: /terms/download?option=<id> (a payment option's terms) or
 * /terms/download?standard=1 (the standard terms for payment plans). The same text buyers accept
 * at checkout. A plain file (not a blob made in the page) so it also downloads inside the app.
 */
function notFound() {
  return new Response("These terms are not available.", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const checkout = await fetchQuery(api.payments.checkoutOptions, {});
  // An option's terms, the standard terms, or both (an application: ?option=<id>&standard=1).
  const parts: { title: string; version: number; text: string }[] = [];
  const id = params.get("option");
  if (id) {
    const option = checkout.categories.flatMap((c) => c.options).find((o) => o.id === id);
    if (!option) return notFound();
    parts.push({ title: `${option.name}${option.providerName ? ` (${option.providerName})` : ""}: terms and conditions`, version: option.termsVersion, text: option.terms });
  }
  if (params.get("standard")) {
    if (!checkout.standardTerms) return notFound();
    parts.push({ title: "Standard terms for payment plans", version: checkout.standardTerms.version, text: checkout.standardTerms.text });
  }
  if (!parts.length || parts.some((p) => !p.text)) return notFound();
  const name = parts.length > 1 ? `${parts[0].title} - with standard terms` : `${parts[0].title} - version ${parts[0].version}`;
  const file = `Solar Switch - ${name.replace(/[^\w ().,-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 100)}.txt`;
  const body = `Solar Switch\n\n${parts.map((p) => `${p.title}\nVersion ${p.version}\n\n${p.text}\n`).join("\n----------\n\n")}`;
  return new Response(body, {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "content-disposition": `attachment; filename="${file}"`,
      "cache-control": "no-store"
    }
  });
}
