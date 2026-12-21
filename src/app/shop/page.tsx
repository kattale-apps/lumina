"use client";

import Link from "next/link";
import { CustomerShell } from "@/components/CustomerShell";
import { useEffect, useMemo, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { brandColours, keyOf, looseBrandKey, oneSpellingPerBrand, shopBrandName } from "@/lib/shopLook";
import { PartIcon } from "@/components/PartIcon";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { hasPendingRequests } from "@/lib/pendingRequests";
import { readPendingEstimate } from "@/lib/pendingEstimate";
import { clearPendingCart, readPendingCart } from "@/lib/pendingCart";
import { rememberContinue, signUpHref, takeContinue } from "@/lib/continueAfterSignIn";
import { useRouter } from "next/navigation";
import { useT } from "@/lib/i18n";
import { SpecText } from "@/components/SpecText";
import { PhotoZoom } from "@/components/PhotoZoom";
import { useTrack } from "@/components/VisitorTracker";
import { Pager, pageFor } from "@/components/Pager";
import { SearchSuggest } from "@/components/SearchSuggest";
import { ConnectionDiag } from "@/components/ConnectionDiag";
import { CheckoutPayment, type PaymentChoice } from "@/components/CheckoutPayment";
import { useStaffRole } from "@/components/StaffFrame";
import { requestReference, WhatsAppSend } from "@/components/WhatsAppSend";
import { NEAREST_STEPS, countInto, hasSize, searchItems, searchWords, sizeDistance, type Suggestion } from "@/lib/search";
import { byPartOrder } from "../../../convex/lib/shopParts";
import { forgetReferral, pendingReferral } from "@/lib/referral";
import { LogoLoader } from "@/components/LogoLoader";

const CARDS_PER_PAGE = 12;
type Detail = { id: string; imageUrl: string | null; priceMinor: number | null; currency: string | null };

function msg(e: unknown, fallback: string) {
  return e instanceof ConvexError && typeof e.data === "string" ? e.data : fallback;
}

function money(minor: number, exponent: number, currency: string) {
  return `${currency} ${(minor / 10 ** exponent).toLocaleString("en-US", { maximumFractionDigits: exponent })}`;
}

/** A product's storefront page: photos, price, specifications, warranty and spec sheets. */
function ProductDetails({ productId, onClose, onAdd, inCart, brandColour, logoOf }: {
  productId: string;
  onClose: () => void;
  onAdd: () => void;
  inCart: boolean;
  brandColour: (brand: string) => string;
  logoOf: (brand: string) => string | undefined;
}) {
  const t = useT();
  const page = useQuery(api.shop.productPage, { productId: productId as Id<"products"> });
  const [photo, setPhoto] = useState(0);
  const [zoom, setZoom] = useState(false);
  useEffect(() => {
    // Escape closes the zoomed photo first, then the sheet.
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !zoom && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, zoom]);
  return (
    <div className="product-sheet-backdrop" onClick={onClose}>
      <section className="product-sheet" role="dialog" aria-modal="true" aria-label={page?.name ?? t("shop.details")} onClick={(e) => e.stopPropagation()}>
        <button type="button" className="shop-cart-close product-sheet-close" aria-label={t("common.close")} onClick={onClose}>×</button>
        {page === undefined ? <LogoLoader variant="inline" message={t("shop.loading")} /> : null}
        {page === null ? <p className="muted">{t("shop.notAvailable")}</p> : null}
        {page ? (
          <>
            {page.images.length ? (
              <div className="product-sheet-photos">
                <button type="button" className="product-sheet-zoom" aria-label={t("shop.zoomPhoto")} onClick={() => setZoom(true)}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img className="product-sheet-photo" src={page.images[Math.min(photo, page.images.length - 1)]} alt={page.name} />
                  <span className="product-sheet-zoom-hint" aria-hidden="true">🔍 {t("shop.zoomHint")}</span>
                </button>
                {zoom ? <PhotoZoom src={page.images[Math.min(photo, page.images.length - 1)]} alt={page.name} onClose={() => setZoom(false)} /> : null}
                {page.images.length > 1 ? (
                  <div className="quick-row">
                    {page.images.map((url, i) => (
                      <button key={url} type="button" className={`photo-thumb${i === photo ? " photo-thumb-on" : ""}`} aria-label={t("shop.photo", { n: i + 1 })} onClick={() => setPhoto(i)}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={url} alt="" />
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
            <p className="eyebrow">{logoOf(page.brand) ? <img className="brand-logo-inline" src={logoOf(page.brand)} alt="" /> : null}<span className="brand-name" style={{ "--brand": brandColour(page.brand) } as CSSProperties}>{shopBrandName(page.brand)}</span> · <PartIcon part={page.type} /> {page.type}</p>
            <h2>{page.name}</h2>
            <p className="muted">{page.model} · {page.sku}</p>
            <p className="stat-value">{page.priceMinor !== null && page.currency ? `${money(page.priceMinor, page.exponent, page.currency)}${page.perMetre ? t("shop.perMetre") : ""}` : t("shop.priceOnRequest")}</p>
            {page.volts ? <p className="shop-volts">⚡ {page.volts}</p> : null}
            <p><strong>{page.warrantyMonths ? t("shop.warrantyFull", { months: page.warrantyMonths }) : t("shop.warrantyAsk")}</strong></p>
            {page.description ? <SpecText text={page.description} first={8} className="" /> : null}
            {page.specs.length ? (
              <>
                <h3>{t("shop.specs")}</h3>
                <table className="estimate-table spec-table">
                  <tbody>
                    {page.specs.map((sp) => (
                      <tr key={sp.label}><th scope="row">{sp.label}</th><td>{sp.value}{sp.unit ? ` ${sp.unit}` : ""}</td></tr>
                    ))}
                  </tbody>
                </table>
              </>
            ) : null}
            {page.datasheets.length ? (
              <>
                <h3>{t("shop.datasheets")}</h3>
                <ul className="record-list">
                  {page.datasheets.map((d) => (
                    <li key={d.url}><a className="link-summary" href={d.url} target="_blank" rel="noopener noreferrer">📄 {d.name}</a></li>
                  ))}
                </ul>
              </>
            ) : null}
            {page.priceMinor !== null ? (
              <button type="button" className="button" disabled={inCart} onClick={() => { onAdd(); onClose(); }}>
                {inCart ? t("shop.inBasket") : t("shop.add")}
              </button>
            ) : null}
          </>
        ) : null}
      </section>
    </div>
  );
}

function Page({ children, signedIn }: { children: ReactNode; signedIn?: boolean }) {
  return <CustomerShell signedIn={signedIn}>{children}</CustomerShell>;
}

function CompleteAccount() {
  const t = useT();
  const register = useMutation(api.shop.registerCustomer);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState("");
  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    try {
      await register({ name, phone, ref: pendingReferral() });
      forgetReferral();
    } catch (err) {
      setError(msg(err, t("common.genericError")));
    }
  }
  return (
    <form className="panel-form" onSubmit={submit}>
      <h2>{t("shop.finishTitle")}</h2>
      <p className="hint">{t("shop.finishHint")}</p>
      <label htmlFor="ca-name">{t("signup.name")}</label>
      <input id="ca-name" required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
      <label htmlFor="ca-phone">{t("signup.phone")}</label>
      <input id="ca-phone" required type="tel" placeholder="+256 700 000000" value={phone} onChange={(e) => setPhone(e.target.value)} />
      {error ? <p className="auth-message" role="alert">{error}</p> : null}
      <button className="button" type="submit">{t("shop.continue")}</button>
    </form>
  );
}

import { CART_KEY, clearReplacing, readReplacing, type Replacing } from "@/lib/basket";

function Shop() {
  const t = useT();
  const rawCatalogue = useQuery(api.shop.catalogue, {});
  // A brand typed differently on some products ("Alltop", "ALLTOP") is one brand in the shop.
  const unified = useMemo(() => (rawCatalogue ? oneSpellingPerBrand(rawCatalogue.products) : null), [rawCatalogue]);
  const data = useMemo(() => (rawCatalogue && unified ? { ...rawCatalogue, products: unified.products } : rawCatalogue), [rawCatalogue, unified]);
  const orders = useQuery(api.shop.myOrders, {});
  const place = useMutation(api.shop.placeOrder);
  // Payment options at checkout (none switched on = the order is placed and staff confirm it).
  const checkout = useQuery(api.payments.checkoutOptions, {});
  const startCheckout = useMutation(api.payments.startCheckout);
  const [payChoice, setPayChoice] = useState<PaymentChoice | null>(null);
  const withPayment = Boolean(checkout && checkout.categories.length > 0);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [search, setSearch] = useState("");
  const [brand, setBrand] = useState("");
  const [part, setPart] = useState("");
  const [location, setLocation] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  // A "choose / accept first" message goes once the buyer changes their payment choice.
  useEffect(() => {
    setError("");
  }, [payChoice?.optionId, payChoice?.accepted, payChoice?.problem]);
  // After an order: the WhatsApp message for it (null when WhatsApp is not set up).
  const [placed, setPlaced] = useState<null | { whatsappText: string | null }>(null);
  const me = useQuery(api.shop.myAccount, {});
  const account = me?.signedIn ? me.account : null;
  const [guest, setGuest] = useState({ name: "", phone: "", website: "" });
  // Staff buy for a customer or for themselves (their own orders and wallet): they choose.
  const staff = Boolean(useStaffRole());
  const [forWho, setForWho] = useState<"" | "me" | "customer">("");
  const forCustomer = staff && forWho === "customer";
  const forSelf = staff && forWho === "me" ? true : undefined;
  // Typed details: a customer's (staff ordering for one), or the buyer's own when not on their account.
  const typedName = forCustomer || !account ? guest.name : undefined;
  const typedPhone = forCustomer || !account?.phone ? guest.phone : undefined;
  const [busy, setBusy] = useState(false);
  const [paging, setPaging] = useState({ key: "", page: 1 });
  const [known, setKnown] = useState<Record<string, Detail>>({});
  const [cartOpen, setCartOpen] = useState(false);
  // Changing an order from "My orders": placing this basket replaces that order.
  const [replacing, setReplacing] = useState<Replacing | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [offerAccount, setOfferAccount] = useState(false);
  const track = useTrack();
  useEffect(() => {
    if (detailId) track("product", { productId: detailId });
  }, [detailId, track]);
  // A basket saved before signing up (older versions of the shop) is restored after sign-in.
  const { isAuthenticated } = useConvexAuth();
  const signUpState = useQuery(api.access.signUpStatus, {});
  const router = useRouter();
  // The basket is kept in this browser, so a reload or a visit later finds it as it was.
  const [cartLoaded, setCartLoaded] = useState(false);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(CART_KEY) ?? "{}") as Record<string, number>;
      setCart((c) => (Object.keys(c).length ? c : saved));
    } catch {
      // A damaged saved basket is simply ignored.
    }
    const changing = readReplacing();
    if (changing) {
      setReplacing(changing);
      setLocation((l) => l || changing.deliveryLocation);
      setNote((n) => n || changing.note);
    }
    // From "My orders" (order again, change an order): open the basket straight away.
    if (new URLSearchParams(window.location.search).get("basket") === "open") setCartOpen(true);
    setCartLoaded(true);
  }, []);
  useEffect(() => {
    if (!cartLoaded) return;
    try {
      localStorage.setItem(CART_KEY, JSON.stringify(cart));
    } catch {
      // Private browsing: the basket lasts only this visit.
    }
  }, [cart, cartLoaded]);
  useEffect(() => {
    if (!isAuthenticated) return;
    const saved = readPendingCart();
    if (!saved) return;
    clearPendingCart();
    takeContinue();
    setCart(saved.cart);
    setPart(saved.part);
    setBrand(saved.brand);
    setSearch(saved.search);
    setPaging({ key: `${saved.search.trim().toLowerCase()}|${saved.part}|${saved.brand}`, page: saved.page });
    if (Object.keys(saved.cart).length > 0) setCartOpen(true);
  }, [isAuthenticated]);
  // A brand's storefront link (/shop?brand=Deye) opens the shop on that brand.
  const [linkedBrand] = useState(() => (typeof window === "undefined" ? "" : new URLSearchParams(window.location.search).get("brand") ?? ""));
  useEffect(() => {
    if (!linkedBrand || !data) return;
    const match = data.products.find((p) => looseBrandKey(p.brand) === looseBrandKey(linkedBrand));
    if (match) setBrand(match.brand);
  }, [linkedBrand, data]);

  const parts = useMemo(() => [...new Set((data?.products ?? []).map((p) => p.type))].sort(byPartOrder), [data]);
  // Every brand in the catalogue takes its own colour, kept while filtering.
  const brandColour = useMemo(() => brandColours((data?.products ?? []).map((p) => p.brand)), [data]);
  // Brand logos set by the super admin or the brand's manager.
  const logos = useQuery(api.brandLogos.shopLogos, {});
  // The logo may be saved under any of the brand's spellings.
  const logoOf = (b: string) =>
    logos?.[keyOf(b)] ?? (unified?.spellings.get(looseBrandKey(b)) ?? []).map((n) => logos?.[keyOf(n)]).find(Boolean);
  // Brands follow the chosen part, so a brand chip never leads to an empty list.
  const brands = useMemo(
    () => [...new Set((data?.products ?? []).filter((p) => !part || p.type === part).map((p) => p.brand))].sort(),
    [data, part]
  );

  // What the search box offers as you type: part groups, brands and product names.
  const searchOptions = useMemo<Suggestion[]>(() => {
    const products = data?.products ?? [];
    return [
      ...countInto("category", products.map((p) => ({ value: p.type }))),
      ...countInto("brand", products.map((p) => ({ value: p.brand }))),
      ...countInto("product", products.map((p) => ({ value: p.name })))
    ];
  }, [data]);

  // The same item from different brands is one card, with each brand’s price as an option.
  const grouped = useMemo(() => {
    if (!data) return [];
    const words = searchWords(search);
    const products = data.products;
    const inFilters = products.filter((p) => (!part || p.type === part) && (!brand || looseBrandKey(p.brand) === looseBrandKey(brand)));
    const textOf = (p: (typeof products)[number]) => `${p.name} ${p.brand} ${p.model} ${p.description} ${p.category} ${p.type} ${p.specText}`;
    // Exact words first; misspellings ("baterry", "solarpannels") only when they find nothing.
    let found = searchItems(inFilters, textOf, words);
    // A size nobody sells (e.g. "550w panel"): show the nearest sizes instead of nothing.
    for (const widen of NEAREST_STEPS) {
      if (found.length || !hasSize(words)) break;
      found = searchItems(inFilters, textOf, words, widen);
    }
    // Typed a size: the closest sizes first ("5kwh": 5 kWh, then 5.12 kWh, then 4.8 kWh).
    if (hasSize(words)) {
      const gap = new Map(found.map((p) => [p.id, sizeDistance(textOf(p), words)]));
      found = [...found].sort((a, b) => gap.get(a.id)! - gap.get(b.id)!);
    }
    const map = new Map<string, Map<string, typeof data.products>>();
    for (const p of found) {
      const cards = map.get(p.type) ?? new Map<string, typeof data.products>();
      const key = p.name.trim().toLowerCase();
      cards.set(key, [...(cards.get(key) ?? []), p]);
      map.set(p.type, cards);
    }
    return [...map.entries()]
      .sort(([a], [b]) => byPartOrder(a, b))
      .map(([category, cards]) => [category, [...cards.values()]] as const);
  }, [data, search, brand, part]);

  // Cards are shown a page at a time; prices and photos are fetched for that page and the basket.
  const cards = grouped.flatMap(([category, list]) => list.map((variants) => ({ category, variants })));
  const pageCount = Math.ceil(cards.length / CARDS_PER_PAGE);
  const filterKey = `${search.trim().toLowerCase()}|${part}|${brand}`;
  const page = pageFor(paging, filterKey, pageCount);
  const pageCards = cards.slice((page - 1) * CARDS_PER_PAGE, page * CARDS_PER_PAGE);
  const pageGroups: [string, (typeof cards)[number]["variants"][]][] = [];
  for (const c of pageCards) {
    const last = pageGroups[pageGroups.length - 1];
    if (last && last[0] === c.category) last[1].push(c.variants);
    else pageGroups.push([c.category, [c.variants]]);
  }
  const wanted = [...new Set([...pageCards.flatMap((c) => c.variants.map((p) => p.id as string)), ...Object.keys(cart)])].slice(0, 150);
  const details = useQuery(api.shop.catalogueDetails, data ? { ids: wanted as Id<"products">[] } : "skip");
  if (details && details.some((d) => known[d.id] !== d)) {
    setKnown((k) => ({ ...k, ...Object.fromEntries(details.map((d) => [d.id as string, d])) }));
  }

  if (data === undefined)
    return (
      <>
        <LogoLoader message={t("shop.loading")} />
        <ConnectionDiag waitingFor="catalogue" />
      </>
    );

  if (data === null)
    return (
      <>
        <h1>{t("shop.notOpen")}</h1>
        <p className="muted">{t("shop.notOpenHint")}</p>
      </>
    );

  const byId = new Map(data.products.map((p) => [p.id as string, p]));
  const lines = Object.entries(cart)
    .map(([id, qty]) => ({ id, qty, p: byId.get(id), d: known[id] }))
    .filter((l): l is { id: string; qty: number; p: NonNullable<typeof l.p>; d: Detail } => Boolean(l.p && l.d));
  const total = lines.reduce((sum, l) => sum + (l.d.priceMinor ?? 0) * l.qty, 0);
  const currency = lines[0]?.d.currency ?? "";

  /** Adds an item, or (signed out) keeps the basket and view and goes to create an account first. */
  // Decided 2026-12-09: anyone may fill the basket and place the order (name and phone) without an
  // account; a free account is offered afterwards to follow the order.
  /** Sets a line's quantity; 0 removes it. */
  function setQty(id: string, qty: number) {
    setCart((c) => {
      const next = { ...c };
      if (qty < 1) delete next[id];
      else next[id] = Math.min(1000, qty);
      return next;
    });
  }

  /** No longer changing an order: the basket becomes a new order of its own. */
  function stopReplacing() {
    clearReplacing();
    setReplacing(null);
  }

  function addItem(id: string) {
    track("add_to_order", { productId: id });
    setPlaced(null);
    setCart((c) => ({ ...c, [id]: c[id] ?? 1 }));
  }

  /** After a filter or page change, bring the first product into view (not the top of the page). */
  function toProducts() {
    requestAnimationFrame(() => document.getElementById("shop-products")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }
  function goTo(next: number) {
    setPaging({ key: filterKey, page: next });
    toProducts();
  }
  function pickPart(next: string) {
    setPart(next);
    setBrand("");
    toProducts();
  }
  function pickBrand(next: string) {
    setBrand(next);
    // Keep the address in step, so a brand's store can be shared as a link.
    const url = new URL(window.location.href);
    if (next) url.searchParams.set("brand", next); else url.searchParams.delete("brand");
    window.history.replaceState(null, "", url.toString());
    toProducts();
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (staff && !forWho) return setError(t("shop.forWhoFirst"));
    if (withPayment) {
      if (!payChoice) return setError(t("pay.chooseFirst"));
      if (payChoice.problem) return setError(payChoice.problem);
      if (!payChoice.accepted) return setError(t("pay.acceptFirst"));
    }
    setBusy(true);
    try {
      if (withPayment && payChoice) {
        const started = await startCheckout({
          items: lines.map((l) => ({ productId: l.id as Id<"products">, quantity: l.qty })),
          deliveryLocation: location,
          note: note || undefined,
          name: typedName,
          phone: typedPhone,
          forSelf,
          website: guest.website || undefined,
          optionId: payChoice.optionId,
          termsVersion: payChoice.termsVersion,
          answers: payChoice.answers,
          contributionMinor: payChoice.contributionMinor,
          proposal: payChoice.proposal,
          standardTermsVersion: payChoice.standardTermsVersion,
          reminderConsent: payChoice.reminderConsent,
          replacesOrderId: (replacing?.orderId as Id<"shopOrders"> | undefined) ?? undefined
        });
        if (started) {
          stopReplacing();
          track("order", { label: `${lines.length} item${lines.length === 1 ? "" : "s"}, ${money(total, data!.exponent, currency)}, with payment` });
          setCart({});
          // Save in app: the buyer saves from their wallet.
          router.push(started.saveInApp ? "/wallet" : `/pay/${started.planId}?k=${encodeURIComponent(started.accessKey)}`);
        }
        return;
      }
      const sent = await place({
        items: lines.map((l) => ({ productId: l.id as Id<"products">, quantity: l.qty })),
        deliveryLocation: location,
        note: note || undefined,
        name: typedName,
        // An account made with an email has no phone yet: the one typed here is saved to it.
        phone: typedPhone,
        forSelf,
        website: guest.website || undefined,
        replacesOrderId: (replacing?.orderId as Id<"shopOrders"> | undefined) ?? undefined
      });
      if (sent.orderId) stopReplacing();
      const who = account && !forCustomer ? { name: account.name, phone: account.phone ?? guest.phone } : guest;
      const text = sent.orderId
        ? [
            `Hello ${data!.companyName}, I have placed an order:`,
            "",
            ...lines.map((l, i) => `${i + 1}. ${l.qty}${l.p.perMetre ? " m" : ""} × ${l.p.brand} ${l.p.name} (${l.p.model}) - ${money((l.d.priceMinor ?? 0) * l.qty, data!.exponent, l.d.currency ?? currency)}`),
            "",
            `Total: ${money(total, data!.exponent, currency)}`,
            `Name: ${who.name}`,
            `Phone: ${who.phone}`,
            `Deliver to: ${location}`,
            note.trim() ? `Note: ${note.trim()}` : "",
            `Reference: ${requestReference(sent.orderId)}`
          ].filter((line, i, all) => line !== "" || all[i - 1] !== "").join("\n")
        : null;
      setCart({});
      setOfferAccount(!account && signUpState?.publicSignUpOpen === true);
      setPlaced({ whatsappText: text });
      track("order", { label: `${lines.length} item${lines.length === 1 ? "" : "s"}, ${money(total, data!.exponent, currency)}` });
      setTimeout(() => window.scrollTo({ top: 0, behavior: "smooth" }), 50);
    } catch (err) {
      setError(msg(err, t("common.genericError")));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {/* A way back to the landing page for everyone, on every screen size. */}
      <p className="shop-home-row">
        <Link className="button button-small button-secondary shop-home" href="/"><span aria-hidden="true">🏠</span> {t("common.home")}</Link>
      </p>
      <p className="eyebrow">{data.companyName.toUpperCase()}</p>
      <h1 className={brand && logoOf(brand) ? "brand-store-title" : undefined}>
        {brand && logoOf(brand) ? <img className="brand-store-logo" src={logoOf(brand)} alt="" /> : null}
        {brand ? t("shop.brandStore", { brand }) : t("shop.title")}
      </h1>
      <p className="muted">{brand ? t("shop.brandStoreIntro", { brand }) : t("shop.intro")}</p>

      {placed ? (
        <>
          <p className="form-success" role="status">{t("shop.thanks")}</p>
          {data.whatsappNumber && placed.whatsappText ? <WhatsAppSend number={data.whatsappNumber} text={placed.whatsappText} /> : null}
          {offerAccount ? (
            <p className="hint">
              {t("shop.followOrder")}{" "}
              <button type="button" className="link-button" onClick={() => { rememberContinue("/shop"); router.push(signUpHref("/shop")); }}>
                {t("shop.createAccount")}
              </button>
            </p>
          ) : null}
        </>
      ) : null}

      <SearchSuggest
        id="shop-search"
        className="shop-search"
        label={t("shop.search")}
        placeholder={t("shop.searchPlaceholder")}
        value={search}
        onChange={setSearch}
        suggestions={searchOptions}
        kindLabels={{ category: t("shop.kind.category"), brand: t("shop.kind.brand"), supplier: "", product: t("shop.kind.product") }}
        onPick={(s) => {
          // A group or brand becomes the matching chip; a product name searches for that item.
          if (s.kind === "category") { setSearch(""); pickPart(s.value); }
          else if (s.kind === "brand") { setSearch(""); setPart(""); pickBrand(s.value); }
          else { setSearch(s.value); toProducts(); }
        }}
      />

      {parts.length > 1 ? (
        <div className="quick-row shop-parts" role="group" aria-label={t("shop.part")}>
          <button type="button" className={`chip part-chip${part === "" ? " chip-on" : ""}`} aria-pressed={part === ""} onClick={() => pickPart("")}><span aria-hidden="true">🛒</span> {t("shop.allParts")}</button>
          {parts.map((x) => (
            <button key={x} type="button" className={`chip part-chip${part === x ? " chip-on" : ""}`} aria-pressed={part === x} onClick={() => pickPart(x)}><PartIcon part={x} /> {x}</button>
          ))}
        </div>
      ) : null}

      {brands.length > 1 ? (
        <div className="quick-row shop-brands" role="group" aria-label={t("shop.brand")}>
          <button type="button" className={`chip brand-chip brand-chip-all${brand === "" ? " brand-chip-on" : ""}`} aria-pressed={brand === ""} onClick={() => pickBrand("")}>{t("shop.allBrands")}</button>
          {brands.map((b) => (
            <button key={b} type="button" className={`chip brand-chip${brand === b ? " brand-chip-on" : ""}`} style={{ "--brand": brandColour(b) } as CSSProperties} aria-pressed={brand === b} onClick={() => pickBrand(b)}>{logoOf(b) ? <img className="brand-chip-logo" src={logoOf(b)} alt="" /> : null}{b}</button>
          ))}
        </div>
      ) : null}

      <div id="shop-products" className="scroll-anchor" />
      {grouped.length === 0 ? <p className="muted">{t("shop.none")}</p> : null}
      {pageGroups.map(([category, items]) => (
        <section key={category} className="workspace-section">
          <h2>{category}</h2>
          <div className="shop-grid">
            {items.map((variants) => {
              const first = variants[0];
              const photo = variants.map((v) => known[v.id]?.imageUrl).find(Boolean);
              return (
                <article className="option-card shop-card" key={first.id}>
                  {photo ? (
                    <button type="button" className="shop-photo-button" aria-label={t("shop.detailsOf", { name: first.name })} onClick={() => setDetailId(first.id)}>
                      <img className="shop-photo" src={photo} alt={first.name} loading="lazy" />
                    </button>
                  ) : null}
                  <h3>{first.name}</h3>
                  {variants.length === 1 && first.volts ? <p className="shop-volts">⚡ {first.volts}</p> : null}
                  {variants.length === 1 && first.cable ? <p className="shop-cable">{first.cable}</p> : null}
                  {variants.length === 1 && first.ratings.length ? <p className="muted">{first.ratings.join(" · ")}</p> : null}
                  {variants.length === 1 && first.description ? <SpecText text={first.description} /> : null}
                  {variants.length > 1 ? <p className="muted">{t("shop.brandOptions", { count: variants.length })}</p> : null}
                  <ul className="shop-variants">
                    {variants.map((p) => {
                      const d = known[p.id];
                      return (
                      <li key={p.id}>
                        <div>
                          <strong className="brand-name" style={{ "--brand": brandColour(p.brand) } as CSSProperties}>{p.brand}</strong>
                          <span className="muted">
                            {" "}{p.model}
                            {p.warrantyMonths ? t("shop.warranty", { months: p.warrantyMonths }) : ""}
                          </span>
                          {variants.length > 1 && p.volts ? <div className="shop-volts">⚡ {p.volts}</div> : null}
                          {variants.length > 1 && p.cable ? <div className="shop-cable">{p.cable}</div> : null}
                          {variants.length > 1 && p.ratings.length ? <div className="muted">{p.ratings.join(" · ")}</div> : null}
                          {variants.length > 1 && p.description ? <div className="shop-variant-note"><SpecText text={p.description} first={3} /></div> : null}
                          <button type="button" className="link-button" onClick={() => setDetailId(p.id)}>{t("shop.details")}</button>
                          <p className="stat-value">
                            {!d ? "…" : d.priceMinor !== null && d.currency ? `${money(d.priceMinor, data.exponent, d.currency)}${p.perMetre ? t("shop.perMetre") : ""}` : t("shop.priceOnRequest")}
                          </p>
                        </div>
                        {d && d.priceMinor !== null ? (
                          cart[p.id] && p.perMetre ? (
                            // A cable sold by the metre: type how many metres; the line shows metres × price.
                            <div className="metre-edit">
                              <label htmlFor={`m-${p.id}`}>{t("shop.metres")}</label>
                              <input
                                id={`m-${p.id}`}
                                className="cart-qty"
                                type="number"
                                inputMode="numeric"
                                min={1}
                                max={1000}
                                value={cart[p.id]}
                                onChange={(e) => { const n = Math.floor(Number(e.target.value)); if (Number.isFinite(n) && n >= 1) setQty(p.id, n); }}
                              />
                              <span className="muted">{t("shop.metreTotal", { metres: cart[p.id], amount: money((d.priceMinor ?? 0) * cart[p.id], data.exponent, d.currency ?? "") })}</span>
                            </div>
                          ) : cart[p.id] ? (
                            <div className="quick-row">
                              <button type="button" className="chip" aria-label={t("shop.fewer", { name: `${p.brand} ${p.name}` })} onClick={() => setCart((c) => { const n = { ...c, [p.id]: c[p.id] - 1 }; if (n[p.id] < 1) delete n[p.id]; return n; })}>−</button>
                              <strong>{cart[p.id]}</strong>
                              <button type="button" className="chip" aria-label={t("shop.more", { name: `${p.brand} ${p.name}` })} onClick={() => setCart((c) => ({ ...c, [p.id]: Math.min(1000, c[p.id] + 1) }))}>+</button>
                            </div>
                          ) : (
                            <button type="button" className="button button-small" onClick={() => addItem(p.id)}>
                              {t("shop.add")}
                            </button>
                          )
                        ) : null}
                      </li>
                      );
                    })}
                  </ul>
                </article>
              );
            })}
          </div>
        </section>
      ))}

      {detailId ? (
        <ProductDetails
          productId={detailId}
          inCart={Boolean(cart[detailId])}
          brandColour={brandColour}
          logoOf={logoOf}
          onClose={() => setDetailId(null)}
          onAdd={() => addItem(detailId)}
        />
      ) : null}

      <Pager
        page={page}
        pageCount={pageCount}
        onPage={goTo}
        labels={{ previous: t("shop.previous"), next: t("shop.next"), status: (p, n) => t("shop.pageOf", { page: p, pages: n }) }}
      />

      {lines.length > 0 ? (
        <>
          <button
            type="button"
            className="shop-cart-float-button"
            aria-expanded={cartOpen}
            aria-controls="shop-cart-panel"
            onClick={() => setCartOpen((open) => !open)}
          >
            <span aria-hidden="true">🛒</span>
            <strong>{t("shop.yourOrder")}</strong>
            <span>{lines.reduce((sum, line) => sum + line.qty, 0)}</span>
            <b>{money(total, data.exponent, currency)}</b>
          </button>
          {cartOpen ? (
            <form id="shop-cart-panel" className="shop-cart-float panel-form" onSubmit={submit}>
              <div className="shop-cart-head">
                <h2>{t("shop.yourOrder")}</h2>
                <button type="button" className="shop-cart-close" aria-label={t("shop.closeCart")} onClick={() => setCartOpen(false)}>×</button>
              </div>
              {replacing ? (
                <div className="changing-order" role="note">
                  <p>{t("orders.changingNote", { number: replacing.number })}</p>
                  <button type="button" className="link-button" onClick={stopReplacing}>{t("orders.keepOld", { number: replacing.number })}</button>
                </div>
              ) : null}
              <ul className="component-list cart-lines">
                {lines.map((l) => (
                  <li key={l.id}>
                    <strong>{l.p.brand} {l.p.name}</strong>
                    {l.p.perMetre ? <span className="muted">{t("shop.metresTimes", { metres: l.qty, price: money(l.d.priceMinor ?? 0, data.exponent, l.d.currency ?? currency) })}</span> : null}
                    <span>{money((l.d.priceMinor ?? 0) * l.qty, data.exponent, l.d.currency ?? currency)}</span>
                    <div className="cart-line-edit">
                      <button type="button" className="chip" aria-label={t("shop.fewer", { name: `${l.p.brand} ${l.p.name}` })} onClick={() => setQty(l.id, l.qty - 1)}>−</button>
                      <label className={l.p.perMetre ? "cart-qty-unit" : "visually-hidden"} htmlFor={`qty-${l.id}`}>{l.p.perMetre ? t("shop.metres") : `${l.p.brand} ${l.p.name}`}</label>
                      <input
                        id={`qty-${l.id}`}
                        className="cart-qty"
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={1000}
                        value={l.qty}
                        onChange={(e) => { const n = Math.floor(Number(e.target.value)); if (Number.isFinite(n) && n >= 1) setQty(l.id, n); }}
                      />
                      <button type="button" className="chip" aria-label={t("shop.more", { name: `${l.p.brand} ${l.p.name}` })} onClick={() => setQty(l.id, l.qty + 1)}>+</button>
                      <button type="button" className="link-button cart-remove" aria-label={t("shop.removeItem", { name: `${l.p.brand} ${l.p.name}` })} onClick={() => setQty(l.id, 0)}>
                        {t("shop.remove")}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
              <div className="record-actions">
                <button type="button" className="button button-small button-secondary" onClick={() => setCartOpen(false)}>{t("shop.keepShopping")}</button>
                <button
                  type="button"
                  className="button button-small button-danger-outline"
                  onClick={() => { if (window.confirm(t("shop.emptyCartConfirm"))) { setCart({}); setCartOpen(false); } }}
                >
                  {t("shop.emptyCart")}
                </button>
              </div>
              <p className="stat-value">{t("shop.total", { amount: money(total, data.exponent, currency) })}</p>
              {staff ? (
                <div className="for-who" role="radiogroup" aria-label={t("shop.forWho")}>
                  <span className="pay-subhead">{t("shop.forWho")}</span>
                  <div className="quick-row">
                    {(["me", "customer"] as const).map((who) => (
                      <button key={who} type="button" role="radio" aria-checked={forWho === who} className={forWho === who ? "chip chip-on" : "chip"} onClick={() => setForWho(who)}>
                        {t(who === "me" ? "shop.forMe" : "shop.forCustomer")}
                      </button>
                    ))}
                  </div>
                  {forWho === "me" ? <span className="hint">{t("shop.forMeHint")}</span> : null}
                </div>
              ) : null}
              {staff && !forWho ? null : forCustomer ? (
                <>
                  <label htmlFor="o-name">{t("shop.customerName")}</label>
                  <input id="o-name" required maxLength={100} autoComplete="off" value={guest.name} onChange={(e) => setGuest({ ...guest, name: e.target.value })} />
                  <label htmlFor="o-phone">{t("shop.customerPhone")}</label>
                  <input id="o-phone" required type="tel" maxLength={20} autoComplete="off" placeholder="+256 700 000000" value={guest.phone} onChange={(e) => setGuest({ ...guest, phone: e.target.value })} />
                </>
              ) : account && !account.phone ? (
                <>
                  <label htmlFor="o-phone">{t("estimate.phone")}</label>
                  <input id="o-phone" required type="tel" maxLength={20} autoComplete="tel" placeholder="+256 700 000000" value={guest.phone} onChange={(e) => setGuest({ ...guest, phone: e.target.value })} />
                </>
              ) : account ? null : (
                <>
                  <label htmlFor="o-name">{t("estimate.yourName")}</label>
                  <input id="o-name" required maxLength={100} autoComplete="name" value={guest.name} onChange={(e) => setGuest({ ...guest, name: e.target.value })} />
                  <label htmlFor="o-phone">{t("estimate.phone")}</label>
                  <input id="o-phone" required type="tel" maxLength={20} autoComplete="tel" placeholder="+256 700 000000" value={guest.phone} onChange={(e) => setGuest({ ...guest, phone: e.target.value })} />
                </>
              )}
              <div className="honeypot" aria-hidden="true">
                <label htmlFor="o-site">Website</label>
                <input id="o-site" tabIndex={-1} autoComplete="off" value={guest.website} onChange={(e) => setGuest({ ...guest, website: e.target.value })} />
              </div>
              <label htmlFor="o-loc">{t("shop.delivery")}</label>
              <input id="o-loc" required maxLength={200} value={location} onChange={(e) => setLocation(e.target.value)} />
              <label htmlFor="o-note">{t("shop.note")}</label>
              <input id="o-note" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
              {withPayment && checkout ? (
                <CheckoutPayment
                  checkout={checkout}
                  totalMinor={total}
                  money={(minor) => money(minor, data.exponent, currency)}
                  signedIn={Boolean(account)}
                  onChange={setPayChoice}
                />
              ) : null}
              {error ? <p className="auth-message" role="alert">{error}</p> : null}
              <button className="button" type="submit" disabled={busy}>
                {busy
                  ? t("requests.sending")
                  : withPayment && payChoice
                    ? payChoice.saveInApp
                      ? t("save.start")
                      : payChoice.applicationFee
                      ? t("pay.payApplicationFee", { amount: money(payChoice.payMinor, data.exponent, currency) })
                      : payChoice.kind === "financier"
                      ? t("pay.apply")
                      : t("pay.continue", { amount: money(payChoice.payMinor, data.exponent, currency) })
                    : t("shop.place")}
              </button>
            </form>
          ) : null}
        </>
      ) : null}

      {orders && orders.length > 0 ? (
        <section className="workspace-section">
          <h2>{t("shop.yourOrders")}</h2>
          <ul className="company-list">
            {orders.map((o) => (
              <li className="company-card" key={o.id}>
                <ul className="order-items">
                  {o.items.map((i) => <li key={i.productId}><strong>{i.quantity}{i.perMetre ? " m" : ""} × {i.name}</strong></li>)}
                </ul>
                <span className="company-role">
                  {money(o.totalMinor, data.exponent, o.currency)} · {o.status === "new" ? t("shop.status.new") : o.status === "confirmed" ? t("shop.status.confirmed") : t("shop.status.cancelled")}
                </span>
                <span className="company-meta">{new Date(o.createdAt).toLocaleString()}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

function Gate() {
  const t = useT();
  const { isLoading, isAuthenticated } = useConvexAuth();
  const me = useQuery(api.shop.myAccount, isAuthenticated ? {} : "skip");
  const access = useQuery(api.shop.shopAccess, isAuthenticated ? {} : "skip");
  const router = useRouter();
  const ready = Boolean(me?.signedIn && me.account);
  // Someone who asked for a recommendation before signing up goes to see it; that page attaches it.
  useEffect(() => {
    // (Not when they came back to finish a basket: that is restored here.)
    if (ready && !readPendingCart() && (hasPendingRequests() || readPendingEstimate())) router.replace("/my-requests");
  }, [ready, router]);

  if (isLoading || (isAuthenticated && (me === undefined || access === undefined))) return <Page><LogoLoader /></Page>;
  return <Page signedIn={Boolean(me?.signedIn)}><Shop /></Page>;
}

export default function ShopPage() {
  if (!process.env.NEXT_PUBLIC_CONVEX_URL) return <Unavailable />;
  return <Gate />;
}

function Unavailable() {
  const t = useT();
  return (
    <main className="auth-shell">
      <section className="auth-card">
        <h1>{t("shop.unavailable")}</h1>
        <p>{t("common.tryLater")}</p>
      </section>
    </main>
  );
}
