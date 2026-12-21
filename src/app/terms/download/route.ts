import { fetchQuery } from "convex/nextjs";
import { api } from "../../../../convex/_generated/api";

/**
 * Checkout terms as a file to keep: /terms/download?option=<id> (a payment option's terms) or
 * /terms/download?standard=1 (the standard terms for payment plans). The same text buyers accept
 * at checkout. A plain file (not a blob made in the page) so it also downloads inside the app.
 */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const checkout = await fetchQuery(api.payments.checkoutOptions, {});
  let title = "";
  let version = 0;
  let text = "";
  if (params.get("standard")) {
    if (checkout.standardTerms) {
      title = "Standard terms for payment plans";
      version = checkout.standardTerms.version;
      text = checkout.standardTerms.text;
    }
  } else {
    const id = params.get("option");
    const option = checkout.categories.flatMap((c) => c.options).find((o) => o.id === id);
    if (option) {
      title = `${option.name}${option.providerName ? ` (${option.providerName})` : ""}: terms and conditions`;
      version = option.termsVersion;
      text = option.terms;
    }
  }
  if (!text) return new Response("These terms are not available.", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
  const file = `Solar Switch - ${title.replace(/[^\w ().,-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80)} - version ${version}.txt`;
  const body = `Solar Switch\n${title}\nVersion ${version}\n\n${text}\n`;
  return new Response(body, {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "content-disposition": `attachment; filename="${file}"`,
      "cache-control": "no-store"
    }
  });
}
