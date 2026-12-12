import {
  Award, BarChart3, Calendar, CalendarDays, CheckSquare2, GraduationCap, Home, MessageSquare,
  Settings, ShieldCheck, Users, UsersRound,
} from "lucide-react";
import type { PermissionRequirement } from "@/lib/permissions";
import type { FeatureKey } from "@/lib/features";

type NavigationItem = {
  label: string;
  href: string;
  icon: typeof Home;
  requirement?: PermissionRequirement;
  mobileLabel?: string;
  feature: FeatureKey;
};

export const navigation: NavigationItem[] = [
  { label: "Overview", href: "/dashboard", feature: "overview", icon: Home, mobileLabel: "Home" },
  { label: "Tasks", href: "/tasks", feature: "tasks", icon: CheckSquare2, requirement: { permission: "tasks.view" }, mobileLabel: "Tasks" },
  { label: "Approvals", href: "/approvals", feature: "approvals", icon: ShieldCheck, requirement: { any: ["tasks.verify", "tasks.verify_all"] } },
  { label: "Employees", href: "/employees", feature: "employees", icon: Users, requirement: { permission: "employees.view" } },
  { label: "Teams", href: "/teams", feature: "teams", icon: UsersRound, requirement: { permission: "teams.view" } },
  { label: "Training", href: "/training", feature: "training", icon: GraduationCap, mobileLabel: "Training" },
  { label: "Time Off", href: "/time-off", feature: "time_off", icon: Calendar },
  { label: "Calendar", href: "/calendar", feature: "events", icon: CalendarDays },
  { label: "Communication", href: "/communication", feature: "communication", icon: MessageSquare, requirement: { permission: "communication.view" }, mobileLabel: "Chat" },
  { label: "Recognition", href: "/recognition", feature: "recognition", icon: Award, requirement: { permission: "recognition.view" }, mobileLabel: "Awards" },
  { label: "Reports", href: "/reports", feature: "reports", icon: BarChart3, requirement: { any: ["reports.view", "reports.view_all_stores"] } },
  { label: "Settings", href: "/settings", feature: "settings", icon: Settings, mobileLabel: "More" },
];
