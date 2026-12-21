"use client";

import Link from "next/link";
import { useEffect } from "react";
import { TwoStepGate } from "@/components/TwoStepGate";
import { useRouter } from "next/navigation";
import { useConvexAuth, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import {
  ROLE_LABELS,
  SignOutButton,
  StatusCard,
  WorkspaceHeader
} from "./workspace";
import { LoadingScreen } from "@/components/LogoLoader";

type Role = string | undefined;
const SALES = ["super_admin", "sales_manager", "sales_agent"];
// Every staff role can answer requests.
const REQUEST_HANDLERS = [...SALES, "technician", "inventory_admin"];

/** Live sales tools on the home page, by role (the same rules as the menu). */
function salesModules(role: Role) {
  const applications = { href: "/dashboard/applications", title: "Applications", text: "Payment-plan applications: give them to finance agents, approve or decline, and see payments due and missed", show: role === "super_admin" };
  // Finance agents only review the applications given to them.
  if (role === "finance_agent") return [{ ...applications, text: "Payment-plan applications given to you: review, approve with the plan, or decline", show: true }];
  const crm = role !== undefined && role !== "inventory_admin" && role !== "brand_manager" && role !== "distributor" && role !== "reseller";
  const brand = role === "brand_manager";
  const supplier = brand || role === "distributor" || role === "reseller";
  return [
    { href: "/dashboard/sourcing", title: "Sourcing shop", text: "Buy stock at the source price: the brand's distribution price plus our source margin", show: role === "reseller" },
    { href: "/dashboard/brand-catalogue", title: "My products, stock & costs", text: "Your warehouses and shops, stock, cost prices, photos, specs and spec sheets", show: supplier },
    { href: "/dashboard/supplier-prices", title: "Supplier prices", text: "Every supplier's cost, stock and location side by side; set the shop price", show: role === "super_admin" || role === "inventory_admin" },
    { href: "/dashboard/staff", title: "My team", text: "The sales managers, agents and technicians the super admin assigned to you", show: supplier },
    // Brand technician numbers no longer receive customers' problems (customer care does).
    { href: "/dashboard/support", title: "Support numbers", text: "Your technicians' WhatsApp numbers for customers' product problems", show: false },
    { href: "/dashboard/leads", title: "Quote requests", text: "Energy and upgrade checks from customers", show: REQUEST_HANDLERS.includes(role ?? "") },
    { href: "/dashboard/item-requests", title: "Item price requests", text: "Parts people asked prices for", show: REQUEST_HANDLERS.includes(role ?? "") },
    { href: "/dashboard/orders", title: role === "super_admin" ? "App orders" : "My order items", text: role === "super_admin" ? "Everyone's orders in the app: payments, costs, suppliers, and who handles each item" : "Order items the super admin gave you to handle", show: role !== undefined },
    { href: "/my-orders", title: "My orders", text: "Orders you placed yourself, for you or for a customer: pay, change or order again", show: role !== undefined },
    { href: "/dashboard/issues", title: "Product problems", text: "Problems customers reported with products they bought", show: brand || SALES.includes(role ?? "") || role === "technician" },
    { href: "/dashboard/quotations", title: "Quotations", text: "Priced quotations and approvals", show: crm },
    { href: "/dashboard/installations", title: "Installations", text: "Jobs from order to handover", show: crm },
    { href: "/dashboard/commissions", title: "Commissions", text: "What each agent has earned", show: SALES.includes(role ?? "") },
    { href: "/dashboard/referrals", title: "Referrals", text: role === "super_admin" ? "Sign-up links, the referral rate and commissions to pay" : "Your sign-up link, who joined and what you earned", show: role !== undefined },
    { href: "/dashboard/overview", title: "Overview", text: "Sales and pipeline at a glance", show: role === "super_admin" || role === "sales_manager" },
    applications,
    { href: "/shop", title: "Shop", text: "The public storefront: every brand with prices, specs and warranties", show: true }
  ].filter((m) => m.show);
}

function Workspace() {
  const router = useRouter();
  const { isLoading, isAuthenticated } = useConvexAuth();
  const viewer = useQuery(api.users.viewerContext, isAuthenticated ? {} : "skip");

  const customer = useQuery(api.shop.myAccount, isAuthenticated ? {} : "skip");

  useEffect(() => {
    if (!isLoading && !isAuthenticated) router.replace("/sign-in");
  }, [isLoading, isAuthenticated, router]);

  // Customers have no company role; send them to their own home page instead of the staff workspace.
  useEffect(() => {
    if (viewer?.state === "awaiting_access" && customer?.signedIn && customer.account) router.replace("/");
  }, [viewer, customer, router]);

  if (isLoading || !isAuthenticated || viewer === undefined) {
    return (
      <LoadingScreen message="Loading your workspace…" />
    );
  }

  if (viewer.state === "signed_out") {
    return (
      <StatusCard eyebrow="SOLAR SWITCH WORKSPACE" title="Your session has ended">
        <p>Please sign in again to continue.</p>
        <Link className="button" href="/sign-in">Go to sign in</Link>
      </StatusCard>
    );
  }

  if (viewer.state === "disabled" || viewer.state === "profile_missing") {
    return (
      <StatusCard eyebrow="ACCOUNT UNAVAILABLE" title="This account cannot be used">
        <p>
          Your Solar Switch account is disabled or incomplete. Contact your Solar Switch
          administrator for help.
        </p>
        <SignOutButton />
      </StatusCard>
    );
  }

  if (viewer.state === "awaiting_access") {
    return (
      <StatusCard eyebrow="ACCOUNT CREATED" title="Waiting for company access">
        <p>
          You are signed in as <strong>{viewer.profile.email ?? viewer.profile.displayName}</strong>,
          but you have not been added to a company yet.
        </p>
        <p>
          Ask your Solar Switch administrator to activate your membership and role. This
          page updates automatically once access is granted.
        </p>
        {!viewer.profile.profileComplete ? (
          <p>
            While you wait, <Link href="/profile"><u>set up your profile</u></Link> with your photo and full name, so
            your administrator can recognise you.
          </p>
        ) : null}
        <SignOutButton />
      </StatusCard>
    );
  }

  if (viewer.twoStep) return <TwoStepGate to={viewer.twoStep.to} />;

  return (
    <div className="shell">
      <WorkspaceHeader role={viewer.companies[0]?.role} />
      <main className="workspace">
        <p className="eyebrow">WORKSPACE</p>
        <h1>Welcome, {viewer.profile.displayName}</h1>
        {viewer.companies[0]?.role === "super_admin" ? <ContactAlerts tenantId={viewer.companies[0].tenantId} /> : null}
        {viewer.companies[0]?.role === "super_admin" ? <ReviewDue tenantId={viewer.companies[0].tenantId} /> : null}

        <section aria-labelledby="companies-heading" className="workspace-section">
          <h2 id="companies-heading">Your company access</h2>
          <ul className="company-list">
            {viewer.companies.map((company) => (
              <li className="company-card" key={company.tenantId}>
                <span className="company-name">{company.companyName}</span>
                <span className="company-role">{ROLE_LABELS[company.role] ?? company.role}</span>
                <span className="company-meta">Default currency: {company.defaultCurrency}</span>
              </li>
            ))}
          </ul>
        </section>

        {viewer.companies[0]?.role !== "inventory_admin" ? (
          <section aria-labelledby="sales-heading" className="workspace-section">
            <h2 id="sales-heading">Customers &amp; assessments</h2>
            <ul className="module-grid">
              <li>
                <Link className="module-card module-link" href="/dashboard/customers">
                  <h3>Customers</h3>
                  <span className="module-state">Contacts and installation sites</span>
                </Link>
              </li>
              <li>
                <Link className="module-card module-link" href="/dashboard/assessments">
                  <h3>Assessments</h3>
                  <span className="module-state">Appliance loads, schedules and history</span>
                </Link>
              </li>
              <li>
                <Link className="module-card module-link" href="/dashboard/upgrades">
                  <h3>Upgrade checks</h3>
                  <span className="module-state">What an existing solar system can take</span>
                </Link>
              </li>
              <li>
                <Link className="module-card module-link" href="/dashboard/appliances">
                  <h3>Appliance library</h3>
                  <span className="module-state">Typical loads to start from</span>
                </Link>
              </li>
            </ul>
          </section>
        ) : null}

        <section aria-labelledby="training-heading" className="workspace-section">
          <h2 id="training-heading">Training</h2>
          <ul className="module-grid">
            <li>
              <Link className="module-card module-link" href="/dashboard/academy">
                <h3>Solar Switch Sales Academy</h3>
                <span className="module-state">Four modules, a quiz each, and your certificate</span>
              </Link>
            </li>
          </ul>
        </section>

        <section aria-labelledby="manage-heading" className="workspace-section">
          <h2 id="manage-heading">Company setup</h2>
          <ul className="module-grid">
            <li>
              <Link className="module-card module-link" href="/dashboard/products">
                <h3>Products</h3>
                <span className="module-state">Specifications and list prices</span>
              </Link>
            </li>
            <li>
              <Link className="module-card module-link" href="/dashboard/catalogue">
                <h3>Product catalogue</h3>
                <span className="module-state">Categories and specifications</span>
              </Link>
            </li>
            <li>
              <Link className="module-card module-link" href="/dashboard/stock">
                <h3>Stock</h3>
                <span className="module-state">Levels, movements and reservations</span>
              </Link>
            </li>
            <li>
              <Link className="module-card module-link" href="/dashboard/warehouses">
                <h3>Warehouses</h3>
                <span className="module-state">Stock locations</span>
              </Link>
            </li>
            {viewer.companies[0]?.role === "super_admin" ? (
              <>
                <li>
                  <Link className="module-card module-link" href="/dashboard/staff">
                    <h3>Staff &amp; roles</h3>
                    <span className="module-state">Grant and manage access</span>
                  </Link>
                </li>
                <li>
                  <Link className="module-card module-link" href="/dashboard/security">
                    <h3>Security review</h3>
                    <span className="module-state">Quarterly check of access, contacts and training</span>
                  </Link>
                </li>
                <li>
                  <Link className="module-card module-link" href="/dashboard/settings">
                    <h3>Company settings</h3>
                    <span className="module-state">Name, currencies, energy check and WhatsApp</span>
                  </Link>
                </li>
              </>
            ) : null}
          </ul>
        </section>


        <section aria-labelledby="modules-heading" className="workspace-section">
          <h2 id="modules-heading">Sales &amp; requests</h2>
          <ul className="module-grid">
            {salesModules(viewer.companies[0]?.role).map((module) => (
              <li key={module.href}>
                <Link className="module-card module-link" href={module.href}>
                  <h3>{module.title}</h3>
                  <span className="module-state">{module.text}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </main>
    </div>
  );
}

/**
 * Super admin: someone opened many customers' contact details in an hour, or was stopped
 * (data loss prevention, convex/lib/contacts.ts). Shown for 7 days.
 */
function ContactAlerts({ tenantId }: { tenantId: Id<"tenants"> }) {
  const alerts = useQuery(api.contacts.alerts, { tenantId });
  if (!alerts || alerts.length === 0) return null;
  return (
    <section className="delete-confirm" role="alert" aria-label="Customer data alerts">
      <strong>Customer data alerts</strong>
      {alerts.map((a) => (
        <span key={a.id}>
          {new Date(a.at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}: {a.summary}
        </span>
      ))}
      <Link href="/dashboard/activity">Open the activity log (Customer contacts opened)</Link>
    </section>
  );
}

/** Super admin: the quarterly security review is due (or has never been done). */
function ReviewDue({ tenantId }: { tenantId: Id<"tenants"> }) {
  const due = useQuery(api.securityReview.due, { tenantId });
  if (!due?.overdue) return null;
  return (
    <p className="auth-message" role="status">
      {due.lastAt ? "The quarterly security review is due." : "No security review has been recorded yet."}{" "}
      <Link href="/dashboard/security">Open the security review</Link>
    </p>
  );
}

export default function DashboardPage() {
  if (!process.env.NEXT_PUBLIC_CONVEX_URL) {
    return (
      <StatusCard eyebrow="SOLAR SWITCH WORKSPACE" title="Authentication is not configured yet">
        <p>Add the Convex deployment URL to the application environment before signing in.</p>
      </StatusCard>
    );
  }
  return <Workspace />;
}
