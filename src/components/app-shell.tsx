"use client";

import Link from "next/link";
import { useState } from "react";
import { usePathname } from "next/navigation";
import {
  Bell,
  ChevronDown,
  Menu,
  LogOut,
  Search,
  Store,
} from "lucide-react";
import { ThemeSync, ThemeToggle, type ThemeMode } from "@/components/theme-toggle";
import { signOut } from "@/app/actions/auth";
import { usePermissions } from "@/components/permission-context";
import { navigation } from "@/lib/navigation";
import { meetsRequirement } from "@/lib/permissions";
import type { getTrainingNotifications } from "@/lib/training";
import type { getAssignedTaskNotifications } from "@/lib/assigned-tasks";
import type { FeatureKey, FeatureVisibility } from "@/lib/features";
import { supportRoute } from "@/lib/support-route";

function StorePicker() {
  const { workspace, switchStore, loading, error } = usePermissions();
  return (
    <>
      <label className="store-picker">
        <Store aria-hidden="true" size={16} />
        <select
          aria-label="Select store"
          disabled={loading || workspace.memberships.length === 0}
          onChange={(event) => switchStore(Number(event.target.value))}
          value={workspace.current?.store.id ?? ""}
        >
          {workspace.memberships.length === 0 && <option value="">No store access</option>}
          {workspace.memberships.map(({ store }) => (
            <option key={store.id} value={store.id}>
              {store.name ?? "Store"}{store.number ? ` · #${store.number}` : ""}
            </option>
          ))}
        </select>
        <ChevronDown aria-hidden="true" className="picker-chevron" size={14} />
      </label>
      {error && <p role="alert">{error}</p>}
    </>
  );
}

export function AppShell({ children, features, previewOnly, theme, supportCounts, trainingNotifications, trainingNotificationsError = false, taskNotifications, taskNotificationsError = false }: {
  children: React.ReactNode;
  features: FeatureVisibility | null;
  previewOnly: FeatureKey[];
  theme: ThemeMode | null;
  supportCounts?: { unread: number; new: number; actorId: number; storeId: number } | null;
  trainingNotifications?: Awaited<ReturnType<typeof getTrainingNotifications>>;
  trainingNotificationsError?: boolean;
  taskNotifications?: Awaited<ReturnType<typeof getAssignedTaskNotifications>>;
  taskNotificationsError?: boolean;
}) {
  const pathname = usePathname();
  const { workspace, loading, displayPermissions, previewRoleId, debugCatalog, setPreviewRoleId } = usePermissions();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const name = [workspace.user.first_name, workspace.user.last_name].filter(Boolean).join(" ") || workspace.user.username || "Crew member";
  const canSeeNavigationItem = (item: (typeof navigation)[number]) =>
    (item.feature === "overview" || item.feature === "settings" ||
      (features?.[item.feature] !== undefined && features[item.feature] !== "hidden" &&
        !(previewOnly.includes(item.feature) && !displayPermissions.includes("features.preview")))) &&
    (!item.requirement || (!loading && meetsRequirement(displayPermissions, item.requirement)));
  const visibleNavigation = navigation.filter(canSeeNavigationItem);
  const mobileNavigation = navigation.filter((item) => item.mobileLabel && canSeeNavigationItem(item));
  const trainingCount = !loading && trainingNotifications && trainingNotifications.storeId === workspace.current?.store.id &&
    trainingNotifications.actorId === workspace.user.id ? trainingNotifications : null;
  const trainingBadge = trainingCount && trainingCount.total > 0
    ? <strong className={`nav-training-badge${trainingCount.overdue ? " overdue" : ""}`} aria-label={`${trainingCount.total} training actions${trainingCount.overdue ? ", including overdue" : ""}`}>{trainingCount.total}</strong>
    : null;
  const taskCount = !loading && taskNotifications && taskNotifications.storeId === workspace.current?.store.id &&
    taskNotifications.actorId === workspace.user.id ? taskNotifications : null;
  const taskBadge = taskCount && taskCount.myCount > 0
    ? <strong className={`nav-training-badge${taskCount.overdueCount ? " overdue" : ""}`}
      aria-label={`${taskCount.myCount} task actions${taskCount.overdueCount ? ", including overdue" : ""}`}>{taskCount.myCount}</strong> : null;
  const approvalBadge = taskCount && taskCount.approvalCount > 0
    ? <strong className="nav-training-badge" aria-label={`${taskCount.approvalCount} approvals`}>{taskCount.approvalCount}</strong> : null;
  const supportUnread = !loading && (displayPermissions.includes("support.view_own") || (!workspace.current?.role && previewRoleId === null)) && supportCounts?.actorId === workspace.user.id &&
    supportCounts.storeId === workspace.current?.store.id ? supportCounts.unread : 0;

  return (
    <div className={`app-shell${collapsed ? " sidebar-collapsed" : ""}`}>
      {theme && <ThemeSync actorId={workspace.user.id} mode={theme} />}
      {mobileMenuOpen && (
        <button
          aria-label="Close navigation"
          className="mobile-backdrop"
          onClick={() => setMobileMenuOpen(false)}
          type="button"
        />
      )}
      <aside className={`sidebar${mobileMenuOpen ? " mobile-open" : ""}`}>
        <Link aria-label="CrewPulse home" className="brand-lockup" href="/dashboard">
          <span className="brand-mark">C</span>
          <span className="brand-name">CrewPulse</span>
        </Link>
        <div className="sidebar-store">
          <StorePicker />
        </div>
        <nav aria-label="Main navigation" className="sidebar-nav">
          <p className="nav-caption">WORKSPACE</p>
          {visibleNavigation.map(({ label, href, feature, icon: Icon }) => {
            const active = pathname === href || pathname.startsWith(`${href}/`);
            if (features?.[feature] === "coming_soon") return <span className="nav-link" key={href}>
              <Icon aria-hidden="true" size={19} strokeWidth={1.8} /><span>{label}</span><small>Coming soon</small></span>;
            return (
              <Link
                aria-current={active ? "page" : undefined}
                className={`nav-link${active ? " active" : ""}`}
                href={href}
                key={href}
                onClick={() => setMobileMenuOpen(false)}
                title={collapsed ? label : undefined}
              >
                <Icon aria-hidden="true" size={19} strokeWidth={1.8} />
                <span>{label}</span>
                {href === "/training" && (trainingBadge || (trainingNotificationsError && <strong className="nav-training-error" title="Training notifications could not be loaded" aria-label="Training notifications could not be loaded">!</strong>))}
                {href === "/tasks" && (taskBadge || (taskNotificationsError && <strong className="nav-training-error" title="Task notifications could not be loaded" aria-label="Task notifications could not be loaded">!</strong>))}
                {href === "/approvals" && (approvalBadge || (taskNotificationsError && <strong className="nav-training-error" title="Approval notifications could not be loaded" aria-label="Approval notifications could not be loaded">!</strong>))}
              </Link>
            );
          })}
        </nav>
        <div className="sidebar-bottom">
          <Link className="help-card" href={`/support?from=${encodeURIComponent(supportRoute(pathname))}`} onClick={() => setMobileMenuOpen(false)}>
            <div className="help-icon"><span>?</span></div>
            <div><strong>Need a hand?</strong><span>Help center</span></div>
            {supportUnread > 0 && <strong className="nav-training-badge" aria-label={`${supportUnread} support updates`}>{supportUnread}</strong>}
          </Link>
          {workspace.current && features?.employees === "available" ? <Link className="profile-chip" href={`/employees/${workspace.user.id}`} title={`View ${name}'s profile`}>
            <div className="avatar">{name.slice(0, 1).toUpperCase()}</div>
            <div className="profile-copy"><strong>{name}</strong><span>{workspace.current.role?.name ?? "No store role"}</span></div>
          </Link> : <div className="profile-chip">
            <div className="avatar">{name.slice(0, 1).toUpperCase()}</div>
            <div className="profile-copy"><strong>{name}</strong><span>{workspace.current?.role?.name ?? "No store role"}</span></div>
          </div>}
          <form action={signOut}>
            <button className="logout-button" type="submit"><LogOut aria-hidden="true" size={15} /><span>Sign out</span></button>
          </form>
        </div>
      </aside>

      <div className="app-content">
        <header className="topbar">
          <button
            aria-label="Open navigation"
            className="icon-button mobile-menu-button"
            onClick={() => setMobileMenuOpen(true)}
            type="button"
          >
            <Menu size={20} />
          </button>
          <button
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="icon-button desktop-collapse-button"
            onClick={() => setCollapsed(!collapsed)}
            type="button"
          >
            <Menu size={19} />
          </button>
          <div className="breadcrumb"><span>Workspace</span><span className="crumb-slash">/</span><strong>{navigation.find((item) => pathname.startsWith(item.href))?.label ?? "Overview"}</strong></div>
          <div className="topbar-store"><StorePicker /></div>
          <div className="topbar-actions">
            <label className="search-box">
              <Search aria-hidden="true" size={17} />
              <input aria-label="Search (coming soon)" placeholder="Search CrewPulse" readOnly />
              <kbd>⌘ K</kbd>
            </label>
            <ThemeToggle />
            <button aria-label="Notifications (coming soon)" className="icon-button notification-button" disabled title="Notifications are planned" type="button">
              <Bell size={19} />
              <span className="notification-dot" />
            </button>
            <div className="topbar-avatar">{name.slice(0, 1).toUpperCase()}</div>
          </div>
        </header>
        <main className="page-content">
          {previewRoleId !== null && <div className="section-card mb-4" role="status">
            <strong>Role preview: {debugCatalog?.roles.find((role) => role.id === previewRoleId)?.name ?? "Unnamed role"}.</strong>{" "}
            Navigation and permission-controlled client UI are simulated; server access and actions use your real permissions.{" "}
            <button type="button" className="button-outline" onClick={() => setPreviewRoleId(null)}>Exit preview</button>
          </div>}
          {children}
        </main>
      </div>

      <nav aria-label="Mobile navigation" className="mobile-bottom-nav">
        {mobileNavigation.map(({ label, href, feature, icon: Icon, mobileLabel }) => features?.[feature] === "coming_soon" ?
          <span className="mobile-nav-link" key={href}><Icon aria-hidden="true" size={20} /><span>{mobileLabel ?? label}</span><small>Coming soon</small></span> : (
          <Link
            aria-current={pathname === href ? "page" : undefined}
            className={`mobile-nav-link${pathname === href ? " active" : ""}`}
            href={href}
            key={href}
          >
            <Icon aria-hidden="true" size={20} />
            <span>{mobileLabel ?? label}</span>
            {href === "/training" && (trainingBadge || (trainingNotificationsError && <strong className="nav-training-error" title="Training notifications could not be loaded" aria-label="Training notifications could not be loaded">!</strong>))}
            {href === "/tasks" && (taskBadge || (taskNotificationsError && <strong className="nav-training-error" title="Task notifications could not be loaded" aria-label="Task notifications could not be loaded">!</strong>))}
          </Link>
        ))}
      </nav>
    </div>
  );
}
