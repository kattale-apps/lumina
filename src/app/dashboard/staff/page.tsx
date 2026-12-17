"use client";

import { useState, type FormEvent } from "react";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  CompanyPage,
  ConfiguredOnly,
  ROLE_LABELS,
  ROLE_OPTIONS,
  errorMessage,
  type Role
} from "../workspace";
import { LogoLoader } from "@/components/LogoLoader";

function RoleSelect({
  id,
  value,
  onChange,
  disabled,
  options
}: {
  id: string;
  value: string;
  onChange: (role: Role) => void;
  disabled?: boolean;
  /** The roles this person may give (null: every role, for the super admin). */
  options?: readonly string[] | null;
}) {
  const roles = (options ?? ROLE_OPTIONS) as Role[];
  return (
    <select
      id={id}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value as Role)}
    >
      {!roles.includes(value as Role) ? <option value={value}>{ROLE_LABELS[value] ?? value}</option> : null}
      {roles.map((role) => (
        <option key={role} value={role}>
          {ROLE_LABELS[role]}
        </option>
      ))}
    </select>
  );
}

/** Who someone in a role can report to: sales agents to a sales manager or a team lead; sales managers and technicians to a team lead (brand manager or distributor). */
function managerChoices(role: string, staff: StaffRow[] | undefined) {
  const wanted = role === "sales_agent" ? ["sales_manager", "brand_manager", "distributor", "reseller"] : role === "sales_manager" || role === "technician" ? ["brand_manager", "distributor", "reseller"] : [];
  return (staff ?? []).filter((p) => p.status === "active" && wanted.includes(p.role));
}

function AddStaff({ tenantId, context }: { tenantId: Id<"tenants">; context: TeamContext }) {
  const grant = useMutation(api.staff.grantAccess);
  const staff = useQuery(api.staff.listStaff, { tenantId });
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("sales_agent");
  const [manager, setManager] = useState("");
  const managers = managerChoices(role, staff).filter((m) => !m.isSelf);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      const result = await grant({ tenantId, email, role, managerUserId: (manager || undefined) as Id<"userProfiles"> | undefined });
      const who = email.trim().toLowerCase();
      setNotice({
        ok: true,
        text: result && "invited" in result
          ? `Invitation saved for ${who}. Ask them to open the app, tap Sign in, then "create your staff login" at the bottom, with this email. They get access as soon as they sign up.`
          : `Access granted to ${who}.`
      });
      setEmail("");
    } catch (error) {
      setNotice({ ok: false, text: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="panel-form" onSubmit={submit}>
      <h2>Add a staff member</h2>
      <p className="hint">
        Enter their work email and role. If they already have an account they get access now; if not, the email is
        invited and only an invited email can create a staff login.
        {" "}To put someone in a brand manager&apos;s or distributor&apos;s team, choose them under &quot;Reports to&quot;: they then see that team lead&apos;s brands.
      </p>
      <label htmlFor="staff-email">Work email</label>
      <input
        id="staff-email"
        type="email"
        required
        autoComplete="off"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
      <label htmlFor="staff-role">Role</label>
      <RoleSelect id="staff-role" value={role} onChange={(r) => { setRole(r); setManager(""); }} options={context.roleOptions} />
      {managers.length > 0 ? (
        <>
          <label htmlFor="staff-manager">Reports to</label>
          <select id="staff-manager" value={manager} onChange={(e) => setManager(e.target.value)}>
            <option value="">Nobody (company staff)</option>
            {managers.map((m) => (
              <option key={m.userId} value={m.userId}>{m.displayName} ({ROLE_LABELS[m.role]})</option>
            ))}
          </select>
        </>
      ) : null}
      {notice ? (
        <p className={notice.ok ? "form-success" : "auth-message"} role="status">
          {notice.text}
        </p>
      ) : null}
      <button className="button" type="submit" disabled={busy}>
        {busy ? "Adding…" : "Grant access or invite"}
      </button>
      <PendingInvites tenantId={tenantId} />
    </form>
  );
}

/** Invited emails that have not created their account yet. */
function PendingInvites({ tenantId }: { tenantId: Id<"tenants"> }) {
  const invites = useQuery(api.access.listInvites, { tenantId });
  const cancel = useMutation(api.access.cancelInvite);
  if (!invites || invites.length === 0) return null;
  return (
    <div className="pending-invites">
      <span className="response-label">Waiting to sign up ({invites.length})</span>
      <ul className="component-list">
        {invites.map((i) => (
          <li key={i.id}>
            <strong>{i.email}</strong>
            <span>
              {i.role.replace(/_/g, " ")} · invited {new Date(i.createdAt).toLocaleDateString("en-GB")} ·{" "}
              <button type="button" className="link-button" onClick={() => void cancel({ inviteId: i.id })}>Cancel</button>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}


type StaffRow = NonNullable<FunctionReturnType<typeof api.staff.listStaff>>[number];

/** Same rule as the server: a chosen brand covers longer names containing it as a word ("Lumina" covers "Lumina Solar"). */
function covers(chosen: Iterable<string>, key: string) {
  for (const c of chosen) {
    if (!c || c === key) continue;
    const escaped = c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`(^|[^a-z0-9])${escaped}($|[^a-z0-9])`).test(key)) return c;
  }
  return null;
}
type BrandChoice = FunctionReturnType<typeof api.staff.brandChoices>["brands"][number];

/**
 * The product brands a sales manager or agent may see. Managers start on Lumina only; an agent
 * follows their manager, and can be narrowed to fewer of the manager's brands.
 */
function BrandAccess({
  person,
  manager,
  choices,
  defaultBrands,
  onSave
}: {
  person: StaffRow;
  manager: StaffRow | null;
  choices: BrandChoice[];
  defaultBrands: string[];
  onSave: (brands: string[] | null) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [newBrand, setNewBrand] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Brand managers and distributors may bring a brand that has no products in the catalogue yet.
  const supplier = person.role === "brand_manager" || person.role === "distributor" || person.role === "reseller";
  const brandKeyOf = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();
  const extra = picked.filter((k) => !choices.some((c) => c.key === k));
  if (!person.brands) return null;

  const nameOf = (key: string) => choices.find((c) => c.key === key)?.name ?? key;
  const limit = manager?.brands ? manager.brands.effective : null;
  const usingDefault = person.brands.chosen === null;
  const effective = person.brands.effective;
  const summary = effective === null ? "every brand" : effective.length ? effective.map(nameOf).join(", ") : "no brands";
  const defaultLabel = supplier ? "none" : manager ? `same as ${manager.displayName}` : `${defaultBrands.map(nameOf).join(", ")} only`;
  if (person.role === "technician" && !manager) return null;

  function start() {
    setPicked(person.brands!.effective ?? []);
    setError("");
    setOpen(true);
  }
  async function save(brands: string[] | null) {
    setBusy(true);
    setError("");
    try {
      await onSave(brands);
      setOpen(false);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="brand-access">
      <span className="record-meta">
        <strong>Brands:</strong> {summary}
        {usingDefault ? <span className="brand-default"> (default: {defaultLabel})</span> : null}
      </span>
      {open ? (
        <fieldset className="brand-picker">
          <legend>Brands {person.displayName} can see</legend>
          {limit ? (
            <p className="hint">Only {manager!.displayName}&apos;s brands can be chosen. Give the manager more brands to widen this list.</p>
          ) : null}
          {choices.length === 0 ? <p className="muted">There are no active products yet.</p> : null}
          <p className="hint">Each brand also covers longer brand names that contain it, so Lumina includes Lumina Solar.</p>
          {choices.map((c) => {
            const allowed = !limit || limit.includes(c.key) || covers(limit, c.key) !== null;
            // Already covered by another ticked brand, e.g. "Lumina Solar" when "Lumina" is ticked.
            const coveredBy = covers(picked, c.key);
            return (
              <label key={c.key} className={allowed ? "check-row" : "check-row brand-off"}>
                <input
                  type="checkbox"
                  disabled={!allowed || busy || coveredBy !== null}
                  checked={picked.includes(c.key) || coveredBy !== null}
                  onChange={(e) =>
                    setPicked((all) => (e.target.checked ? [...all, c.key] : all.filter((k) => k !== c.key)))
                  }
                />
                {c.name} <span className="record-meta">({c.products} product{c.products === 1 ? "" : "s"})</span>
                {coveredBy ? <span className="record-meta"> · included with {nameOf(coveredBy)}</span> : null}
              </label>
            );
          })}
          {extra.map((k) => (
            <label key={k} className="check-row">
              <input type="checkbox" checked disabled={busy} onChange={() => setPicked((all) => all.filter((x) => x !== k))} />
              {k} <span className="record-meta">(no products yet)</span>
            </label>
          ))}
          {supplier ? (
            <div className="upload-row">
              <label className="visually-hidden" htmlFor={`new-brand-${person.membershipId}`}>A brand not in the catalogue yet</label>
              <input
                id={`new-brand-${person.membershipId}`}
                placeholder="A brand not in the catalogue yet"
                value={newBrand}
                maxLength={60}
                onChange={(e) => setNewBrand(e.target.value)}
              />
              <button
                type="button"
                className="button button-small button-secondary"
                disabled={busy || !brandKeyOf(newBrand)}
                onClick={() => {
                  const key = brandKeyOf(newBrand);
                  setPicked((all) => (all.includes(key) ? all : [...all, key]));
                  setNewBrand("");
                }}
              >Add brand</button>
            </div>
          ) : null}
          {error ? <p className="auth-message" role="alert">{error}</p> : null}
          <div className="response-actions">
            <button type="button" className="button button-small" disabled={busy || picked.length === 0} onClick={() => save(picked)}>
              {busy ? "Saving…" : "Save brands"}
            </button>
            {!usingDefault && !supplier ? (
              <button type="button" className="button button-small button-secondary" disabled={busy} onClick={() => save(null)}>
                Use default ({defaultLabel})
              </button>
            ) : null}
            <button type="button" className="link-button" disabled={busy} onClick={() => setOpen(false)}>Cancel</button>
          </div>
        </fieldset>
      ) : (
        <button type="button" className="button button-small button-secondary" onClick={start}>Choose brands</button>
      )}
    </div>
  );
}

function StaffList({ tenantId, context }: { tenantId: Id<"tenants">; context: TeamContext }) {
  const staff = useQuery(api.staff.listStaff, { tenantId });
  const changeRole = useMutation(api.staff.changeRole);
  const setAccess = useMutation(api.staff.setAccess);
  const setManager = useMutation(api.staff.setManager);
  const setBrands = useMutation(api.staff.setBrands);
  const setCatalogueEditor = useMutation(api.staff.setCatalogueEditor);
  // Choosing brands is the super admin's; a brand manager only reads their team.
  const brandChoices = useQuery(api.staff.brandChoices, context.isAdmin ? { tenantId } : "skip");
  const [error, setError] = useState("");

  async function run(action: () => Promise<unknown>) {
    setError("");
    try {
      await action();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  if (!staff) return <p className="muted">Loading staff…</p>;

  return (
    <section aria-labelledby="staff-heading" className="workspace-section">
      <h2 id="staff-heading">{context.isAdmin ? "Staff" : "Your team"} ({staff.length})</h2>
      {error ? (
        <p className="auth-message" role="alert">
          {error}
        </p>
      ) : null}
      <ul className="record-list">
        {staff.map((person) => (
          <li className="record-card" key={person.membershipId}>
            <div>
              <span className="record-title">
                {person.displayName}
                {person.isSelf ? " (you)" : ""}
              </span>
              <span className="record-meta">{person.email}</span>
              <span className="record-meta">{ROLE_LABELS[person.role] ?? person.role}</span>
              {person.role === "sales_manager" || person.role === "brand_manager" || person.role === "distributor" || person.role === "reseller" ? (
                <span className="record-meta">
                  Team: {staff.filter((p) => p.managerUserId === person.userId).map((p) => p.displayName).join(", ") || "nobody yet"}
                </span>
              ) : null}
              {context.isAdmin && (person.role === "sales_manager" || person.role === "sales_agent") && person.teamLeadUserId ? (
                <label className="check-row">
                  <input
                    type="checkbox"
                    checked={person.canEditCatalogue}
                    onChange={(e) => run(() => setCatalogueEditor({ membershipId: person.membershipId, canEdit: e.target.checked }))}
                  />{" "}
                  May edit their team lead's products (photos, cost prices, stock, specs)
                </label>
              ) : null}
              {!context.isAdmin ? (
                <>
                  {person.managerUserId && !person.isSelf ? (
                    <span className="record-meta">
                      Reports to {staff.find((m) => m.userId === person.managerUserId)?.displayName ?? "your team"}
                    </span>
                  ) : null}
                  {person.brands ? (
                    <span className="record-meta">
                      <strong>Brands:</strong> {person.brands.effective === null ? "every brand" : person.brands.effective.join(", ") || "none yet"}
                    </span>
                  ) : null}
                  {person.canEditCatalogue && !person.isSelf ? <span className="record-meta">May edit your brands&apos; products</span> : null}
                </>
              ) : null}
              {person.status !== "active" ? (
                <span className="pill pill-warn">{person.status}</span>
              ) : null}
              {person.brands && brandChoices ? (
                <BrandAccess
                  person={person}
                  manager={staff.find((m) => m.userId === person.managerUserId && (m.role === "sales_manager" || m.role === "brand_manager" || m.role === "distributor" || m.role === "reseller")) ?? null}
                  choices={brandChoices.brands}
                  defaultBrands={brandChoices.defaultBrands}
                  onSave={async (brands) => { await setBrands({ membershipId: person.membershipId, brands }); }}
                />
              ) : null}
            </div>
            {context.isAdmin ? (
            <div className="record-actions">
              <label className="visually-hidden" htmlFor={`role-${person.membershipId}`}>
                Role for {person.displayName}
              </label>
              <RoleSelect
                id={`role-${person.membershipId}`}
                value={person.role}
                disabled={person.isSelf}
                options={context.roleOptions}
                onChange={(role) => run(() => changeRole({ membershipId: person.membershipId, role }))}
              />
              {managerChoices(person.role, staff).filter((m) => m.userId !== person.userId).length > 0 ? (
                <>
                  <label className="visually-hidden" htmlFor={`mgr-${person.membershipId}`}>Manager for {person.displayName}</label>
                  <select
                    id={`mgr-${person.membershipId}`}
                    value={person.managerUserId ?? ""}
                    onChange={(e) => run(() => setManager({ membershipId: person.membershipId, managerUserId: (e.target.value || null) as Id<"userProfiles"> | null }))}
                  >
                    {context.isAdmin || !person.managerUserId ? <option value="">No manager</option> : null}
                    {managerChoices(person.role, staff).filter((m) => m.userId !== person.userId).map((m) => (
                      <option key={m.userId} value={m.userId}>Reports to: {m.displayName}</option>
                    ))}
                  </select>
                </>
              ) : null}
              {person.isSelf ? null : (
                <button
                  type="button"
                  className="button button-secondary button-small"
                  onClick={() =>
                    run(() =>
                      setAccess({
                        membershipId: person.membershipId,
                        status: person.status === "active" ? "suspended" : "active"
                      })
                    )
                  }
                >
                  {person.status === "active" ? "Suspend" : "Reactivate"}
                </button>
              )}
            </div>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

type TeamContext = FunctionReturnType<typeof api.staff.teamContext>;

function StaffScreens({ tenantId }: { tenantId: Id<"tenants"> }) {
  const context = useQuery(api.staff.teamContext, { tenantId });
  if (!context) return <LogoLoader message="Loading staff…" />;
  return (
    <>
      {context.isAdmin ? (
        <AddStaff tenantId={tenantId} context={context} />
      ) : (
        <p className="hint">
          These are the sales managers, agents and technicians the super admin assigned to you. They see your
          brands: <strong>{context.brands?.join(", ") || "none yet"}</strong>. To add, move or remove someone, ask the
          super admin.
        </p>
      )}
      <StaffList tenantId={tenantId} context={context} />
    </>
  );
}

export default function StaffPage() {
  return (
    <ConfiguredOnly>
      <CompanyPage title="Staff & roles" allowedRoles={["super_admin", "brand_manager", "distributor", "reseller"]}>
        {(company) => <StaffScreens tenantId={company.tenantId} />}
      </CompanyPage>
    </ConfiguredOnly>
  );
}
