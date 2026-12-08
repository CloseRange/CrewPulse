import { TeamDirectoryView } from "@/components/team-directory";
import { requirePageAccess } from "@/lib/page-access";
import { getTeamDirectory } from "@/lib/teams";

export default async function TeamsPage() {
  const workspace = await requirePageAccess("/teams");
  const directory = await getTeamDirectory(workspace);
  return <TeamDirectoryView key={workspace.current?.store.id} directory={directory} workspace={workspace} />;
}
