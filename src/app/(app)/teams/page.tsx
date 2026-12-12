import { TeamDirectoryView } from "@/components/team-directory";
import { requirePageAccess } from "@/lib/page-access";
import { getTeamDirectory } from "@/lib/teams";
import { canUseFeature } from "@/lib/feature-access";

export default async function TeamsPage() {
  const workspace = await requirePageAccess("/teams");
  const directory = await getTeamDirectory(workspace);
  return <TeamDirectoryView key={workspace.current?.store.id} directory={directory} workspace={workspace}
    employeesAvailable={await canUseFeature(workspace, "employees")} />;
}
