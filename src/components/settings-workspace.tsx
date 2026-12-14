"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Award, BarChart3, Bell, Calendar, CalendarDays, CheckSquare2, ChevronRight, CircleHelp, Gem, GraduationCap, Home, Info, KeyRound,
  MessageSquare, Monitor, Moon, Palette, Settings, ShieldCheck, Sun, UserRound, Users, UsersRound, Wrench } from "lucide-react";
import { signOut } from "@/app/actions/auth";
import { settingsAction } from "@/app/actions/settings";
import { manageStore } from "@/app/actions/stores";
import { PageHeading } from "@/components/page-heading";
import { usePermissions } from "@/components/permission-context";
import { TeamDialog } from "@/components/team-dialog";
import { useConfirmation } from "@/components/confirmation-dialog";
import { setThemeMode, useThemeMode, type ThemeMode } from "@/components/theme-toggle";
import type { WorkspaceContext } from "@/lib/authorization";
import type { PermissionKey } from "@/lib/permission-keys";
import { featureKeys, featureStates, type FeatureConfig, type FeatureKey, type FeatureState, type FeatureVisibility } from "@/lib/features";
import "./settings-workspace.css";

type Panel = "account" | "appearance" | "notifications" | "about" | "store" | "features" | "application" | "create-store";
type Application = { name: string; version: string; releaseChannel: "Development" | "Beta" | "Stable"; releaseNotes: string };
type StoreSettings = { name: string | null; number: string | null; address: string | null; timezone: string;
  business_day_start: string; buisness_day_end: string | null };
const featureLabels: Record<FeatureKey, string> = { overview: "Overview", tasks: "Tasks", approvals: "Approvals",
  employees: "Employees", teams: "Teams", training: "Training", time_off: "Time Off", events: "Events",
  communication: "Communication", recognition: "Recognition", reports: "Reports", achievements: "Achievements",
  rewards_shop: "Rewards Shop", settings: "Settings" };
const stateLabels: Record<FeatureState, string> = { enabled: "Enabled", coming_soon: "Coming Soon", hidden: "Hidden", admin_preview: "Admin Preview" };
const featureIcons: Record<FeatureKey, typeof Home> = { overview: Home, tasks: CheckSquare2, approvals: ShieldCheck,
  employees: Users, teams: UsersRound, training: GraduationCap, time_off: Calendar, events: CalendarDays,
  communication: MessageSquare, recognition: Award, reports: BarChart3, achievements: Award, rewards_shop: Gem, settings: Settings };
const themes: { mode: ThemeMode; label: string; icon: typeof Sun }[] = [
  { mode: "light", label: "Light", icon: Sun },
  { mode: "dark", label: "Dark", icon: Moon },
  { mode: "system", label: "System", icon: Monitor },
];

export function SettingsWorkspace({ workspace, preferences, application, features, store, visibility, supportNewCount = 0 }: {
  workspace: WorkspaceContext; preferences: { theme: ThemeMode; defaultStoreId: number | null };
  application: Application; features: FeatureConfig | null; store: StoreSettings | null; visibility: FeatureVisibility;
  supportNewCount?: number;
}) {
  const { workspace: current, displayPermissions, loading } = usePermissions();
  const router = useRouter();
  const { confirm, confirmationDialog } = useConfirmation();
  const [panel, setPanel] = useState<Panel | null>(null);
  const theme = useThemeMode();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [defaultStore, setDefaultStore] = useState(preferences.defaultStoreId);
  const [featureValues, setFeatureValues] = useState(features);
  const [app, setApp] = useState(application);
  const [storeForm, setStoreForm] = useState(store);
  const matches = !loading && current.user.id === workspace.user.id &&
    current.current?.store.id === workspace.current?.store.id;
  const can = (key: PermissionKey) => matches && Boolean(workspace.current?.permissions.includes(key)) &&
    displayPermissions.includes(key);
  if (!matches) return <p role="status">Loading settings for your selected store…</p>;
  const fullName = [workspace.user.first_name, workspace.user.last_name].filter(Boolean).join(" ") || workspace.user.username || "Crew member";
  const leader = workspace.current?.leader;
  const leaderName = leader ? [leader.first_name, leader.last_name].filter(Boolean).join(" ") || "Unavailable" : "None assigned";
  const canRoles = can("roles.view") || can("roles.manage_permissions");
  const canPolicy = visibility.time_off === "available" && can("time_off.manage_policy");
  const canCleaning = visibility.tasks === "available" && can("tasks.view") && can("tasks.create") && can("tasks.assign") && can("tasks.assign_store");
  const canFeatures = workspace.user.is_global_admin && can("features.manage") && featureValues !== null;
  const canApplication = workspace.user.is_global_admin && can("settings.manage_application");
  const canSupport = workspace.user.is_global_admin && can("support.manage");
  const canStore = can("stores.settings") && storeForm !== null;
  async function save(value: Record<string, unknown>) {
    setPending(true); setError(""); setMessage("");
    try {
      const result = await settingsAction(value);
      if (result.error || !result.success) { setError(result.error ?? "Unable to save settings."); return false; }
      setMessage(result.success); router.refresh(); return true;
    } catch (failure) {
      console.error("Settings update failed:", failure);
      setError("Unable to reach the server. Try again."); return false;
    } finally { setPending(false); }
  }
  async function chooseTheme(mode: ThemeMode) {
    const previous = theme;
    setThemeMode(mode);
    if (!await save({ operation: "theme", theme: mode })) setThemeMode(previous);
  }
  async function changeFeature(key: FeatureKey, state: FeatureState) {
    if (!featureValues || featureValues[key] === state) return;
    if (state !== "enabled" && !await confirm({ title: `Change ${featureLabels[key]} availability?`,
      description: "Users may lose access to active work. Existing records are retained, and scheduled operations continue.",
      confirmLabel: "Change availability" })) return;
    if (await save({ operation: "feature", key, state })) setFeatureValues({ ...featureValues, [key]: state });
  }
  return <>
    {confirmationDialog}
    <PageHeading eyebrow="YOUR WORKSPACE" title="Settings" description="Your account and workspace settings." />
    <div className="settings-layout">
      <section className="settings-section"><h2>Personal</h2><div className="settings-list">
        <button type="button" className="settings-row" onClick={() => setPanel("account")}><UserRound size={19} /><span><strong>My Account</strong><small>Account and store memberships</small></span><ChevronRight size={18} /></button>
        {workspace.current && <Link className="settings-row" href="/settings/training-logins"><KeyRound size={19} /><span><strong>Training Logins</strong><small>View and update shared training passwords</small></span><ChevronRight size={18} /></Link>}
        <button type="button" className="settings-row" onClick={() => setPanel("appearance")}><Palette size={19} /><span><strong>Appearance</strong><small>Light, dark, or system theme</small></span><ChevronRight size={18} /></button>
        <button type="button" className="settings-row" onClick={() => setPanel("notifications")}><Bell size={19} /><span><strong>Notifications</strong><small>Delivery and reminders</small></span><ChevronRight size={18} /></button>
      </div></section>
      {(canRoles || canPolicy || canCleaning || canStore) && <section className="settings-section"><h2>Store Management</h2><div className="settings-list">
        {canStore && <button type="button" className="settings-row" onClick={() => setPanel("store")}><Wrench size={19} /><span><strong>Store Information</strong><small>Store details and business hours</small></span><ChevronRight size={18} /></button>}
        {canPolicy && <Link className="settings-row" href="/time-off?settings=1"><Wrench size={19} /><span><strong>Time-off policy</strong><small>Manage advance notice in Time Off settings</small></span><ChevronRight size={18} /></Link>}
        {canCleaning && <Link className="settings-row" href="/tasks?view=cleaning"><Wrench size={19} /><span><strong>Cleaning pool</strong><small>Manage cleaning assignments in Task Management</small></span><ChevronRight size={18} /></Link>}
        {canRoles && <Link className="settings-row" href="/settings/roles"><ShieldCheck size={19} /><span><strong>Roles and Permissions</strong><small>Manage role access</small></span><ChevronRight size={18} /></Link>}
      </div></section>}
      {(canFeatures || canApplication || canSupport || workspace.user.is_global_admin) && <section className="settings-section"><h2>Global Administration</h2><div className="settings-list">
        {workspace.user.is_global_admin && <button type="button" className="settings-row" onClick={() => { setError(""); setMessage(""); setPanel("create-store"); }}><Wrench size={19} /><span><strong>Add Store</strong><small>Create a store and add it to your switcher</small></span><ChevronRight size={18} /></button>}
        {canFeatures && <button type="button" className="settings-row" onClick={() => { setFeatureValues(features); setError(""); setMessage(""); setPanel("features"); }}><ShieldCheck size={19} /><span><strong>Feature Availability</strong><small>Control application modules</small></span><ChevronRight size={18} /></button>}
        {canApplication && <button type="button" className="settings-row" onClick={() => setPanel("application")}><Wrench size={19} /><span><strong>Application Configuration</strong><small>Release information</small></span><ChevronRight size={18} /></button>}
        {canSupport && <Link className="settings-row" href="/settings/support"><ShieldCheck size={19} /><span><strong>Support Management</strong><small>Review application feedback{supportNewCount > 0 ? ` · ${supportNewCount} new` : ""}</small></span><ChevronRight size={18} /></Link>}
      </div></section>}
      <section className="settings-section"><h2>Additional</h2><div className="settings-list">
        <Link className="settings-row" href="/support?from=%2Fsettings"><CircleHelp size={19} /><span><strong>Help and Support</strong></span><ChevronRight size={18} /></Link>
        <button type="button" className="settings-row" onClick={() => setPanel("about")}><Info size={19} /><span><strong>About CrewPulse</strong></span><ChevronRight size={18} /></button>
        {process.env.NODE_ENV === "development" && <Link className="settings-row" href="/debug/permissions"><ShieldCheck size={19} /><span><strong>Permission debugger</strong></span><ChevronRight size={18} /></Link>}
      </div></section>
    </div>
    <TeamDialog open={panel === "account"} title="My Account" onClose={() => setPanel(null)}>
      <dl className="settings-account"><div><dt>Name</dt><dd>{fullName}</dd></div><div><dt>Username</dt><dd>{workspace.user.username ?? "Unavailable"}</dd></div>
        <div><dt>Current role</dt><dd>{workspace.current?.role?.name ?? "No store role"}</dd></div><div><dt>Direct leader</dt><dd>{leaderName}</dd></div>
        <div><dt>Store memberships</dt><dd>{workspace.memberships.length ? workspace.memberships.map(({ store, role }) =>
          <div key={store.id}>{store.name ?? "Store"}{store.number ? ` · #${store.number}` : ""} · {role?.name ?? "No store role"}</div>) : "None"}</dd></div></dl>
      <p className="settings-note">Contact a manager to change your account or membership details.</p>
      {workspace.memberships.length > 1 && <label className="settings-field">Preferred default store
        <select value={defaultStore ?? ""} disabled={pending} onChange={(event) => {
          const value = event.target.value ? Number(event.target.value) : null;
          void save({ operation: "default_store", storeId: value }).then((success) => { if (success) setDefaultStore(value); });
        }}><option value="">Use primary store</option>{workspace.memberships.map(({ store }) =>
          <option value={store.id} key={store.id}>{store.name ?? "Store"}{store.number ? ` · #${store.number}` : ""}</option>)}</select></label>}
      {error && <p role="alert" className="settings-error">{error}</p>}{message && <p role="status">{message}</p>}
      <form action={signOut}><button className="button-outline" type="submit">Sign out</button></form>
    </TeamDialog>
    <TeamDialog open={panel === "appearance"} title="Appearance" onClose={() => setPanel(null)}>
      <div className="settings-themes">{themes.map(({ mode, label, icon: Icon }) =>
        <button type="button" className={`settings-theme settings-theme-${mode}`} key={mode} aria-pressed={theme === mode} disabled={pending} onClick={() => void chooseTheme(mode)}>
          <span className="settings-theme-preview"><span /><span /></span><strong><Icon size={16} /> {label}</strong>
        </button>)}</div>
      <p className="settings-note">Your choice is saved to your account.</p>
      {error && <p role="alert" className="settings-error">{error}</p>}{message && <p role="status">{message}</p>}
    </TeamDialog>
    <TeamDialog open={panel === "notifications"} title="Notifications" onClose={() => setPanel(null)}>
      <p className="settings-note">Delivery preferences are not available. Your task and training responsibilities remain visible in the app.</p>
    </TeamDialog>
    <TeamDialog open={panel === "about"} title="About CrewPulse" onClose={() => setPanel(null)}>
      <p><strong>{application.name}</strong></p><p className="settings-note">A clearer rhythm for your team and store operations.</p>
      <p className="settings-note">{application.releaseChannel} · Version {application.version}</p>
      {application.releaseNotes && <p className="settings-notes">{application.releaseNotes}</p>}
    </TeamDialog>
    <TeamDialog open={panel === "store" && canStore} title="Store Information" onClose={() => setPanel(null)}>
      {storeForm && <form className="settings-form" onSubmit={(event) => { event.preventDefault(); void save({
        operation: "store", name: storeForm.name ?? "", number: storeForm.number ?? "", address: storeForm.address ?? "",
        timezone: storeForm.timezone, start: storeForm.business_day_start.slice(0, 5), end: storeForm.buisness_day_end?.slice(0, 5) ?? "" }); }}>
        <label>Name<input required maxLength={100} value={storeForm.name ?? ""} onChange={(e) => setStoreForm({ ...storeForm, name: e.target.value })} /></label>
        <label>Store number<input maxLength={40} value={storeForm.number ?? ""} onChange={(e) => setStoreForm({ ...storeForm, number: e.target.value })} /></label>
        <label>Address<input maxLength={500} value={storeForm.address ?? ""} onChange={(e) => setStoreForm({ ...storeForm, address: e.target.value })} /></label>
        <label>Time zone (IANA)<input required value={storeForm.timezone} onChange={(e) => setStoreForm({ ...storeForm, timezone: e.target.value })} /></label>
        <label>Business day start<input type="time" required value={storeForm.business_day_start.slice(0, 5)} onChange={(e) => setStoreForm({ ...storeForm, business_day_start: e.target.value })} /></label>
        <label>Business day end<input type="time" required value={storeForm.buisness_day_end?.slice(0, 5) ?? ""} onChange={(e) => setStoreForm({ ...storeForm, buisness_day_end: e.target.value })} /></label>
        <p className="settings-note">An end time at or before the start is on the next day; equal times make a 24-hour day. Existing deadlines remain unchanged; future scheduled occurrences use the updated hours.</p>
        {error && <p role="alert" className="settings-error">{error}</p>}{message && <p role="status">{message}</p>}
        <button className="button-primary" disabled={pending}>Save store</button>
      </form>}
    </TeamDialog>
    <TeamDialog open={panel === "create-store" && workspace.user.is_global_admin} title="Add Store" onClose={() => { if (!pending) setPanel(null); }}>
      <form className="settings-form" onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const data = new FormData(form);
        setPending(true); setError(""); setMessage("");
        void manageStore({ operation: "create", name: data.get("name"), number: data.get("number"), address: data.get("address") })
          .then((result) => {
            if (result.error || !result.success) { setError(result.error ?? "Unable to create store."); return; }
            form.reset(); setMessage(result.success); router.refresh();
          }).catch((failure) => { console.error("Store creation failed:", failure); setError("Unable to reach the server. Try again."); })
          .finally(() => setPending(false));
      }}>
        <label>Store name<input name="name" required maxLength={100} /></label>
        <label>Store number<input name="number" maxLength={40} /></label>
        <label>Address<input name="address" maxLength={500} /></label>
        <p className="settings-note">You will be added to the new store with your current role. Configure its business hours in Store Information.</p>
        {error && <p role="alert" className="settings-error">{error}</p>}{message && <p role="status">{message}</p>}
        <button className="button-primary" disabled={pending}>{pending ? "Creating…" : "Create store"}</button>
      </form>
    </TeamDialog>
    <TeamDialog open={panel === "features" && canFeatures} title="Feature Availability" wide onClose={() => setPanel(null)}>
      {error && <p role="alert" className="settings-error">{error}</p>}{message && <p role="status">{message}</p>}
      {featureValues && <div className="settings-feature-list">{featureKeys.map((key) => { const Icon = featureIcons[key]; return <label className="settings-feature" key={key}>
        <Icon size={18} aria-hidden="true" /><span><strong>{featureLabels[key]}</strong><small>{key === "overview" || key === "settings" ? "Always available"
          : key === "achievements" || key === "rewards_shop" ? "Reserved for a future interface" : `Controls access to ${featureLabels[key]}`}</small></span>
        <select className={`settings-feature-state state-${featureValues[key]}`} aria-label={`${featureLabels[key]} availability`} value={featureValues[key]} disabled={pending || key === "overview" || key === "settings"}
          onChange={(event) => { const state = featureStates.find((item) => item === event.target.value); if (state) void changeFeature(key, state); }}>
          {featureStates.map((state) => <option value={state} key={state}>{stateLabels[state]}</option>)}</select>
      </label>; })}</div>}
    </TeamDialog>
    <TeamDialog open={panel === "application" && canApplication} title="Application Configuration" onClose={() => setPanel(null)}>
      <form className="settings-form" onSubmit={(event) => { event.preventDefault(); void save({ operation: "application",
        name: app.name, version: app.version, channel: app.releaseChannel, notes: app.releaseNotes }); }}>
        <label>Application name<input required maxLength={100} value={app.name} onChange={(e) => setApp({ ...app, name: e.target.value })} /></label>
        <label>Version<input required maxLength={50} value={app.version} onChange={(e) => setApp({ ...app, version: e.target.value })} /></label>
        <label>Release channel<select value={app.releaseChannel} onChange={(e) => {
          const channel = ["Development", "Beta", "Stable"].find((item) => item === e.target.value);
          if (channel === "Development" || channel === "Beta" || channel === "Stable") setApp({ ...app, releaseChannel: channel });
        }}><option>Development</option><option>Beta</option><option>Stable</option></select></label>
        <label>Release notes<textarea maxLength={10000} value={app.releaseNotes} onChange={(e) => setApp({ ...app, releaseNotes: e.target.value })} /></label>
        {error && <p role="alert" className="settings-error">{error}</p>}{message && <p role="status">{message}</p>}
        <button className="button-primary" disabled={pending}>Save application</button>
      </form>
    </TeamDialog>
  </>;
}
