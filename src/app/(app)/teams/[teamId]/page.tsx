import { notFound } from "next/navigation";
import { TeamProfile } from "@/components/team-profile";
import { getTeamCleaningStats } from "@/lib/cleaning-pool";
import { requirePageAccess } from "@/lib/page-access";
import { getTeamDirectory } from "@/lib/teams";
import { canUseFeature } from "@/lib/feature-access";
import "./team-profile.css";

export default async function TeamProfilePage({ params }: PageProps<"/teams/[teamId]">) {
  const workspace = await requirePageAccess("/teams");
  const { teamId } = await params;
  if (!/^[1-9]\d*$/.test(teamId) || !Number.isSafeInteger(Number(teamId))) notFound();
  if (!workspace.current) throw new Error("An active store is required.");
  const directory = await getTeamDirectory(workspace);
  const team = directory.teams.find((item) => item.id === Number(teamId));
  if (!team) notFound();
  const cleaning = await canUseFeature(workspace, "tasks") ? await getTeamCleaningStats(workspace, team.id) : null;

  return <TeamProfile team={team} employees={directory.employees}
    actorId={workspace.user.id} storeId={workspace.current.store.id}
    storeName={workspace.current.store.name ?? "Current store"}
    permissions={workspace.current.permissions} cleaning={cleaning}
    employeesAvailable={await canUseFeature(workspace, "employees")} />;
}
