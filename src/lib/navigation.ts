import {
  Award, BarChart3, Calendar, CalendarDays, CheckSquare2, GraduationCap, Home, MessageSquare,
  Settings, ShieldCheck, Users, UsersRound,
} from "lucide-react";
import type { PermissionRequirement } from "@/lib/permissions";

type NavigationItem = {
  label: string;
  href: string;
  icon: typeof Home;
  requirement?: PermissionRequirement;
  mobileLabel?: string;
};

export const navigation: NavigationItem[] = [
  { label: "Overview", href: "/dashboard", icon: Home, mobileLabel: "Home" },
  { label: "Tasks", href: "/tasks", icon: CheckSquare2, requirement: { permission: "tasks.view" }, mobileLabel: "Tasks" },
  { label: "Approvals", href: "/approvals", icon: ShieldCheck, requirement: { any: ["tasks.verify", "tasks.verify_all"] } },
  { label: "Employees", href: "/employees", icon: Users, requirement: { permission: "employees.view" } },
  { label: "Teams", href: "/teams", icon: UsersRound, requirement: { permission: "teams.view" } },
  { label: "Training", href: "/training", icon: GraduationCap, mobileLabel: "Training" },
  { label: "Time Off", href: "/time-off", icon: Calendar },
  { label: "Calendar", href: "/calendar", icon: CalendarDays },
  { label: "Communication", href: "/communication", icon: MessageSquare, requirement: { permission: "communication.view" }, mobileLabel: "Chat" },
  { label: "Recognition", href: "/recognition", icon: Award, requirement: { permission: "recognition.view" }, mobileLabel: "Awards" },
  { label: "Reports", href: "/reports", icon: BarChart3, requirement: { any: ["reports.view", "reports.view_all_stores"] } },
  { label: "Settings", href: "/settings", icon: Settings, mobileLabel: "More" },
];
