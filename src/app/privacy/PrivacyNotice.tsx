"use client";

import Link from "next/link";
import { ADDRESS, OWNERS, SiteFooter } from "@/components/SiteFooter";
import { LanguagePicker, useT } from "@/lib/i18n";
import { setConsent, useConsent } from "@/lib/consent";

/**
 * The privacy notice. Legal text, kept in English only (like the owners' names and address), so
 * every reader sees the same wording. Update UPDATED whenever the content changes.
 */
export const DPO_NAME = "Bannet Akampa";
export const DPO_ROLE = "Founder";
export const PRIVACY_EMAIL = "baaktechug@gmail.com";
const UPDATED = "16 December 2026";

const MAIL = `mailto:${PRIVACY_EMAIL}?subject=${encodeURIComponent("Solar Switch personal data request")}`;

export function PrivacyNotice() {
  const t = useT();
  return (
    <div className="public-bg">
      <main className="shell landing">
        <header className="topbar">
          <Link className="brand" href="/" aria-label={t("common.brandHome")}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="brand-logo" src="/icons/switchuplogo.png" alt="" width={38} height={38} />
            <span>SOLAR SWITCH</span>
          </Link>
          <div className="topbar-actions">
            <LanguagePicker />
          </div>
        </header>

        <article className="privacy-page">
          <h1>Privacy notice</h1>
          <p className="privacy-updated">Last updated {UPDATED}</p>
          <p>
            Solar Switch helps people check their electricity use, size a solar or battery system, and buy it.
            This notice explains what personal data we collect, why, who we share it with, how we protect it,
            how long we keep it, and your rights under Uganda&apos;s Data Protection and Privacy Act, 2019.
          </p>

          <h2>Who we are</h2>
          <p>
            Solar Switch (solarswitchapp.com and the Solar Switch Android app) is run by {OWNERS}, {ADDRESS.join(", ")}.
            We decide how your personal data is used, and we are responsible for it.
          </p>
          <div className="privacy-box">
            <strong>Data Protection Officer</strong>
            <span>{DPO_NAME}, {DPO_ROLE}</span>
            <span>
              Email: <a href={MAIL}>{PRIVACY_EMAIL}</a>
            </span>
            <span>Post: {OWNERS}, {ADDRESS.join(", ")}</span>
          </div>

          <h2>What we collect</h2>
          <ul>
            <li><strong>Account details:</strong> your name, email address and/or phone number, and your password (stored only in a scrambled, one-way form). Optionally a profile photo and your language.</li>
            <li><strong>Verification codes:</strong> one-time codes sent to your email or phone to confirm it is yours, or to reset your password.</li>
            <li><strong>Energy and system details:</strong> the appliances, lights and hours of use you enter, your power situation, and the results of the checks you run.</li>
            <li><strong>Requests, orders and after-sales:</strong> quote and item requests, photos you upload (for example appliance nameplates or proof of payment), orders, invoices, installations, warranties and reported product problems.</li>
            <li><strong>Installation sites:</strong> the address and region of an installation, and its GPS location only if you agree to it being captured.</li>
            <li><strong>Referrals:</strong> who joined with your referral link, and any commission earned.</li>
            <li><strong>Activity, only if you accept:</strong> the pages and products you look at, kept against a random number stored in your browser, with a short description of your device (for example &quot;Android phone&quot;).</li>
            <li><strong>Staff and partners:</strong> for brand managers, distributors, resellers and sales staff, also their role, the brands they work with, training results and certificates, and a log of the actions they take in the app.</li>
          </ul>
          <p>We do not ask for or store bank card numbers or mobile money PINs.</p>

          <h2>Why we use it</h2>
          <ul>
            <li>To create and secure your account and confirm your email or phone (to provide the service you ask for).</li>
            <li>To estimate your power needs, recommend a system, prepare quotations and process, deliver, install and support your order (to perform our agreement with you).</li>
            <li>To keep financial and warranty records (to meet our legal obligations).</li>
            <li>To protect accounts, prevent fraud and investigate problems (our legitimate interest in a safe service).</li>
            <li>To understand which pages and products are useful and follow up on what you looked at, only if you accept activity recording (your consent, which you can withdraw below).</li>
          </ul>
          <p>We do not sell your personal data. We do not make decisions about you by automated means alone.</p>

          <h2>Who we share it with</h2>
          <p>Only with people and services that need it to deliver Solar Switch:</p>
          <ul>
            <li><strong>Our staff and partners</strong> handling your request or order: sales staff, and the brand manager, distributor or reseller fulfilling it. Each sees only what their role needs.</li>
            <li><strong>Vercel</strong> (website hosting) and <strong>Convex</strong> (database and file storage).</li>
            <li><strong>Resend</strong> (sends emails, such as verification codes).</li>
            <li><strong>eSMS Africa</strong> and <strong>Africa&apos;s Talking</strong> (send SMS verification codes).</li>
            <li><strong>WhatsApp</strong>, only when you choose to message our customer care there.</li>
            <li>A payment provider, once online payment is switched on; it will receive only what is needed to take your payment.</li>
            <li>Authorities, where the law requires it.</li>
          </ul>
          <p>
            Some of these providers store data on servers outside Uganda. We use providers that protect data with
            encryption and access controls, and we share only what each one needs.
          </p>

          <h2>How we protect it</h2>
          <ul>
            <li>All traffic to Solar Switch is encrypted (HTTPS), and stored data is encrypted by our hosting providers.</li>
            <li>Every account has a password; new emails and phone numbers are confirmed with a one-time code.</li>
            <li>Access is limited by role: staff and partners see only the customers, brands and orders their role allows, and these rules are checked on our servers.</li>
            <li>Actions by staff are recorded in an audit log, and repeated code requests are limited.</li>
            <li>Verification codes and full phone numbers are kept out of our system logs.</li>
            <li>Staff see customers&apos; phone numbers and emails hidden in lists, and open them one customer at a time. Every opening is recorded, unusual numbers of openings alert our management and are stopped, and customer lists cannot be exported.</li>
            <li>Every quotation, invoice, receipt and recommendation we send is marked with the customer&apos;s name, the staff member who prepared it and the date, so a copy cannot be passed on without trace.</li>
          </ul>

          <h2>How long we keep it</h2>
          <ul>
            <li>Verification codes: 10 minutes.</li>
            <li>Sign-ups never confirmed with their code: deleted after 1 hour.</li>
            <li>Activity not linked to an account: deleted after 90 days.</li>
            <li>Your account and its details: while your account is open. When you ask us to delete it, we do so within 30 days.</li>
            <li>Orders, invoices, payment and warranty records: five years after the sale, or until the warranty ends if that is later, because tax and consumer law require them.</li>
          </ul>

          <h2>Your rights</h2>
          <p>Under the Data Protection and Privacy Act, 2019, you may:</p>
          <ul>
            <li>be told what personal data we hold about you and get a copy;</li>
            <li>have wrong or incomplete data corrected;</li>
            <li>have your data deleted when we no longer need it or have no right to keep it;</li>
            <li>object to, or ask us to stop, using your data, including for marketing;</li>
            <li>withdraw your consent at any time (this does not affect what was done before);</li>
            <li>complain to us, and to the Personal Data Protection Office.</li>
          </ul>

          <h2>Requests and complaints</h2>
          <p>
            Email our Data Protection Officer at <a href={MAIL}>{PRIVACY_EMAIL}</a>, or use the Customer care button to
            message us on WhatsApp. Tell us what you want, and the email or phone number of your account. We may ask you to
            confirm it is you before we act. We reply within 30 days, at no charge.
          </p>
          <p>
            If you are not satisfied with our answer, you can complain to the Personal Data Protection Office (PDPO) at{" "}
            <a href="https://pdpo.go.ug" target="_blank" rel="noreferrer">pdpo.go.ug</a>.
          </p>
          <p>
            If a breach of security puts your personal data at risk, we will tell the PDPO and, where needed, you, as the
            law requires.
          </p>

          <h2>Activity recording</h2>
          <ActivityChoice />

          <h2>Children</h2>
          <p>Solar Switch is meant for adults. We do not knowingly collect data from anyone under 18.</p>

          <h2>Changes</h2>
          <p>When we change this notice, we update the date at the top of this page.</p>
        </article>

        <SiteFooter />
      </main>
    </div>
  );
}

/** Shows the visitor's current tracking choice and lets them change it. */
function ActivityChoice() {
  const consent = useConsent();
  if (consent === "unknown") return null;
  const status =
    consent === "accepted"
      ? "You have allowed us to record the pages and products you look at."
      : consent === "declined"
        ? "You have declined: we do not record the pages and products you look at."
        : "You have not chosen yet, so nothing is recorded.";
  return (
    <div className="privacy-box">
      <span>{status}</span>
      <div className="consent-actions">
        {consent !== "declined" ? (
          <button type="button" className="button button-small button-secondary" onClick={() => setConsent("declined")}>
            {consent === "accepted" ? "Stop recording" : "Decline"}
          </button>
        ) : null}
        {consent !== "accepted" ? (
          <button type="button" className="button button-small" onClick={() => setConsent("accepted")}>Allow recording</button>
        ) : null}
      </div>
      <span className="privacy-updated">To have activity already recorded deleted, send us a request as described above.</span>
    </div>
  );
}
