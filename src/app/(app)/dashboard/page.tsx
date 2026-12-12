import Link from "next/link";
import { ClipboardCheck, GraduationCap } from "lucide-react";
import { TaskCountdown } from "@/components/task-countdown";
import { RewardDisplay } from "@/components/reward-display";
import { TaskTeam } from "@/components/task-team";
import { DashboardGuard } from "@/components/dashboard-guard";
import { assignedTasksInstalled, getAssignedTaskNotifications, getAssignedTaskWorkspace } from "@/lib/assigned-tasks";
import { crewTaskStatistics, taskActionable } from "@/lib/assigned-task-notifications";
import { requireWorkspace } from "@/lib/authorization";
import { getDashboardIdentity, getUpcomingEvents } from "@/lib/dashboard";
import { dashboardBusinessDate, dashboardHasInspectionIssue, dashboardSharedOperations } from "@/lib/dashboard-summary";
import { getEmployeeDirectory } from "@/lib/employees";
import { getTimeOff } from "@/lib/time-off";
import { getTrainingNotifications, getTrainingWorkspace } from "@/lib/training";
import { getTeamDirectory } from "@/lib/teams";
import { teamStatistics, pointsLabel } from "@/lib/team-statistics";
import { getTeamColor, getTeamIcon } from "@/lib/team-appearance";
import { canUseFeature } from "@/lib/feature-access";
import "@/components/dashboard.css";
import "@/components/assigned-tasks.css";

function value<T>(result: PromiseSettledResult<T>, label: string): T | null {
  if (result.status === "fulfilled") return result.value;
  console.error(`Unable to load dashboard ${label}:`, result.reason);
  return null;
}

export default async function DashboardPage() {
  const workspace = await requireWorkspace();
  const current = workspace.current;
  if (!current) return <p>Your account has no active store memberships. Ask an administrator to add you to a store.</p>;
  const [tasksEnabled, approvalsEnabled, trainingEnabled, eventsEnabled, timeOffEnabled, teamsEnabled, employeesEnabled] =
    await Promise.all((["tasks", "approvals", "training", "events", "time_off", "teams", "employees"] as const)
      .map((key) => canUseFeature(workspace, key)));
  const canTasks = tasksEnabled && current.permissions.includes("tasks.view");
  const canApprovals = approvalsEnabled && (current.permissions.includes("tasks.verify") || current.permissions.includes("tasks.verify_all"));
  const directory = getEmployeeDirectory(workspace);
  const results = await Promise.allSettled([
    getDashboardIdentity(workspace),
    (canTasks || canApprovals) ? assignedTasksInstalled(current.store.id).then((installed) => {
      if (!installed) throw new Error("Assigned Tasks are not installed.");
      return getAssignedTaskNotifications(workspace);
    }) : Promise.resolve(null),
    canTasks ? getAssignedTaskWorkspace(workspace, directory) : Promise.resolve(null),
    trainingEnabled ? getTrainingNotifications(workspace) : Promise.resolve(null),
    trainingEnabled ? getTrainingWorkspace(workspace, directory) : Promise.resolve(null),
    eventsEnabled ? getUpcomingEvents(workspace) : Promise.resolve(null),
    timeOffEnabled ? getTimeOff(workspace) : Promise.resolve(null),
    teamsEnabled && current.permissions.includes("teams.view") ? getTeamDirectory(workspace, directory) : Promise.resolve(null),
  ] as const);
  const identity = value(results[0], "identity");
  const counts = value(results[1], "task counts");
  const tasks = value(results[2], "tasks");
  const notices = value(results[3], "training counts");
  const training = value(results[4], "training");
  const events = value(results[5], "upcoming events");
  const timeOff = value(results[6], "time off");
  const teams = value(results[7], "teams");
  const now = tasks?.generatedAt ?? 0;
  const myTasks = tasks?.assignments.filter((task) => task.isMine && current.permissions.includes("tasks.submit") &&
    (!(task.teamId || task.isSharedStore) || current.permissions.includes("tasks.complete_shared")) &&
    taskActionable({ ...task, status: task.myStatus }, now)) ?? [];
  const mandatory = myTasks.filter((task) => !task.isOptional);
  const bonus = myTasks.filter((task) => task.isOptional);
  const myTeams = teams?.teams.filter((team) => team.isActive && team.members.some((member) => member.id === workspace.user.id)) ?? [];
  const ownTraining = training?.assignments.filter((item) => item.userId === workspace.user.id &&
    !["cancelled", "exempt"].includes(item.status)) ?? [];
  const completedTraining = ownTraining.filter((item) => item.status === "completed").length;
  const crewStats = tasks ? crewTaskStatistics(tasks.assignments, tasks.directReports.map((person) => person.id), now) : null;
  const canManageTasks = canTasks && current.permissions.some((permission) =>
    ["tasks.create", "tasks.assign", "tasks.view_all", "tasks.edit", "tasks.cancel", "tasks.exempt", "tasks.reassign", "tasks.override_deadline"].includes(permission));
  const canViewStoreOperations = canTasks && current.permissions.includes("tasks.view_all") && current.permissions.includes("tasks.assign_store");
  const businessDate = tasks ? dashboardBusinessDate(now, tasks.timezone, tasks.businessDayStart) : null;
  const operations = tasks && businessDate && canViewStoreOperations
    ? dashboardSharedOperations(tasks.assignments, businessDate, now) : null;
  const recentMissed = canManageTasks && tasks ? tasks.assignments.filter((task) => task.status === 7 &&
    !task.isOptional && task.inScope && (task.dueAt !== null && Date.parse(task.dueAt) >= now - 7 * 86400000)) : [];
  const inspectionIssues = canManageTasks && tasks ? tasks.assignments.filter((task) =>
    task.inScope && !task.isOptional && dashboardHasInspectionIssue(task)) : [];
  const storeRequests = timeOff?.canViewStore ? timeOff.requests.filter((item) => !item.isMine && item.endDate >= timeOff.today) : [];
  const shortNotice = storeRequests.filter((item) => item.shortNotice).length;
  const overlap = timeOff?.canViewStore ? [...new Set(timeOff.requests.filter((item) => item.endDate >= timeOff.today)
    .map((item) => item.startDate < timeOff.today ? timeOff.today : item.startDate))].sort().map((date) => ({
      date, people: new Set(timeOff.requests.filter((item) => item.startDate <= date && item.endDate >= date).map((item) => item.userId)).size,
    })).find((item) => item.people > 1) : undefined;
  const managedTraining = training?.assignments.filter((item) => item.userActive && item.canManage &&
    item.userId !== workspace.user.id && !["cancelled", "exempt"].includes(item.status)) ?? [];
  const overdueTraining = managedTraining.filter((item) => ["available", "awaiting_confirmation", "disputed"].includes(item.status) &&
    item.deadlineAt && Date.parse(item.deadlineAt) < (training?.asOf ?? 0)).length;
  const managedCompleted = managedTraining.filter((item) => item.status === "completed").length;
  const needsTraining = new Set(managedTraining.filter((item) => item.status !== "completed").map((item) => item.userId)).size;
  const managerTeams = teams?.teams.filter((team) => team.isActive &&
    (current.permissions.includes("employees.view_all") || team.canManage)) ?? [];
  managerTeams.sort((a, b) => (b.hasHiddenMembers ? -Infinity : teamStatistics(b.members).total ?? -Infinity) -
    (a.hasHiddenMembers ? -Infinity : teamStatistics(a.members).total ?? -Infinity)
    || a.name.localeCompare(b.name));
  const confirmation = training?.assignments.filter((item) =>
    item.userId === workspace.user.id && item.status === "awaiting_confirmation") ?? [];
  const actionTraining = training?.assignments.filter((item) => item.userActive &&
    ((item.userId === workspace.user.id && (item.status === "awaiting_confirmation" || (item.parentId === null && item.status === "available"))) ||
      (item.trainerId === workspace.user.id && item.userId !== workspace.user.id && ["available", "disputed"].includes(item.status)))) ?? [];
  const upNext = [
    ...mandatory.map((task) => ({ id: `task-${task.id}`, name: task.name, href: `/tasks?assignment=${task.id}`, kind: task.isSharedStore ? "Shared task" : "Task",
      status: task.myStatus === 4 ? "Needs correction" : task.myStatus === 2 ? "In progress" : "Available", icon: "task" as const,
      due: task.dueAt, priority: task.priority, urgent: task.myStatus === 4 })),
    ...actionTraining.map((item) => ({ id: `training-${item.id}`, name: item.trainingName, href: `/training?assignment=${item.id}`,
      kind: item.userId === workspace.user.id ? "Learning" : "Conduct training", due: item.deadlineAt, priority: 0,
      status: item.status === "awaiting_confirmation" ? "Ready to confirm" : item.status === "disputed" ? "Disputed" : "Available", icon: "training" as const,
      urgent: item.status === "awaiting_confirmation" || item.status === "disputed" })),
  ].sort((a, b) => Number(b.urgent) - Number(a.urgent) ||
    (a.due ? Date.parse(a.due) : Infinity) - (b.due ? Date.parse(b.due) : Infinity) || b.priority - a.priority).slice(0, 5);
  const upcoming = [
    ...(events?.map((event) => ({ id: `event-${event.id}`, date: event.date, title: event.title, kind: "Store event",
      href: `/calendar?month=${event.date.slice(0, 7)}` })) ?? []),
    ...(timeOff?.requests.filter((request) => (request.isMine || timeOff.canViewStore) && request.endDate >= timeOff.today).map((request) =>
      ({ id: `request-${request.id}`, date: request.startDate < timeOff.today ? timeOff.today : request.startDate,
        title: request.isMine ? "Your time off" : `${request.name}: time off`, kind: "Requested time off",
        href: request.isMine ? "/time-off" : "/time-off?view=store" })) ?? []),
  ].sort((a, b) => a.date.localeCompare(b.date)).slice(0, 5);
  const initials = [workspace.user.first_name, workspace.user.last_name].filter(Boolean).map((name) => name![0]).join("").toUpperCase()
    || workspace.user.username?.slice(0, 1).toUpperCase() || "?";
  return <DashboardGuard actorId={workspace.user.id} storeId={current.store.id}>
    <header className="dashboard-header"><span className="dashboard-avatar">{initials}</span><div>
      <h1>{identity?.greeting ?? "Welcome"}, {workspace.user.first_name ?? "team member"}</h1>
      <p>{identity?.date ?? "Store date unavailable"} · {current.store.name ?? "Store"}{current.store.number ? ` · #${current.store.number}` : ""}</p>
    </div></header>
    <section className="dashboard-stats" aria-label="Your responsibilities">
      {canTasks && <Link href="/tasks" className="dashboard-stat"><span>Personal tasks</span><strong>{counts?.myCount ?? "—"}</strong></Link>}
      {trainingEnabled && <Link href="/training" className="dashboard-stat"><span>Training to confirm</span><strong>{training ? confirmation.length : "—"}</strong></Link>}
      {trainingEnabled && <Link href="/training?view=crew" className="dashboard-stat"><span>Training to conduct</span><strong>{notices?.crew ?? "—"}</strong></Link>}
      {canApprovals && <Link href="/approvals" className="dashboard-stat"><span>Approvals to review</span><strong>{counts?.approvalCount ?? "—"}</strong></Link>}
    </section>
    {(results[1].status === "rejected" || results[3].status === "rejected" || results[4].status === "rejected") &&
      <p className="dashboard-error" role="alert">Some responsibility counts could not be loaded.</p>}
    <div className="dashboard-columns">
      <div className="dashboard-stack">
        <section className="dashboard-panel"><div className="dashboard-panel-heading"><h2>Up Next</h2>{canTasks && <Link href="/tasks">View tasks</Link>}</div>
          {results[2].status === "rejected" || results[4].status === "rejected" ? <p className="dashboard-error">Some responsibilities could not be loaded.</p> : null}
          {upNext.map((item) => <Link className="dashboard-row" href={item.href} key={item.id}><div><strong>{item.icon === "task" ? <ClipboardCheck size={16} /> : <GraduationCap size={16} />} {item.name}</strong><small>{item.kind} · {item.status}</small></div>
            {item.due && identity && <TaskCountdown target={item.due} timezone={identity.timezone} />}</Link>)}
          {!upNext.length && results[2].status === "fulfilled" && (!trainingEnabled || training) && <p className="dashboard-muted">You&apos;re all caught up.</p>}
        </section>
        {bonus.length > 0 && <section className="dashboard-panel"><div className="dashboard-panel-heading"><h2>Bonus opportunities</h2><Link href="/tasks">View tasks</Link></div>
          {bonus.map((task) => <Link className="dashboard-row" href={`/tasks?assignment=${task.id}`} key={task.id}><div><strong>{task.name}</strong>
            {task.teamId && <TaskTeam name={task.assigneeName} icon={task.teamIcon} color={task.teamColor} />}
            <small>{task.estimatedMinutes ? `${task.estimatedMinutes} min estimated` : "Optional cleaning"}</small>
            <RewardDisplay applause={task.applausePoints} credits={task.crewCredits} compact /></div>
            {task.dueAt && identity && <TaskCountdown target={task.dueAt} timezone={identity.timezone} />}</Link>)}
        </section>}
        {(canApprovals || Boolean(crewStats && tasks?.directReports.length) || Boolean(notices?.crew) || shortNotice > 0 ||
          recentMissed.length > 0 || inspectionIssues.length > 0 || overdueTraining > 0 || overlap) &&
          <section className="dashboard-panel"><div className="dashboard-panel-heading"><h2>Needs Your Attention</h2></div>
            {canApprovals && <Link className="dashboard-row" href="/approvals"><strong>Approvals to review</strong><span>{counts?.approvalCount ?? "Unavailable"}</span></Link>}
            {crewStats && <Link className="dashboard-row" href="/tasks?view=crew"><strong>Direct report assignments</strong><span>{crewStats.outstanding} outstanding</span></Link>}
            {Boolean(notices?.crew) && <Link className="dashboard-row" href="/training?view=crew"><strong>Training to conduct</strong><span>{notices?.crew}</span></Link>}
            {overdueTraining > 0 && <Link className="dashboard-row" href="/training"><strong>Overdue managed training</strong><span>{overdueTraining} visible</span></Link>}
            {recentMissed.length > 0 && <Link className="dashboard-row" href="/tasks?view=missed"><strong>Recently missed required tasks</strong><span>{recentMissed.length}</span></Link>}
            {inspectionIssues.length > 0 && <Link className="dashboard-row" href="/tasks?view=issues"><strong>Inspections with issues</strong><span>{inspectionIssues.length}</span></Link>}
            {shortNotice > 0 && <Link className="dashboard-row" href="/time-off?view=store"><strong>Short-notice requests</strong><span>{shortNotice}</span></Link>}
            {overlap && <Link className="dashboard-row" href="/time-off?view=store"><strong>Overlapping time off</strong>
              <span>{overlap.people} people · {overlap.date}</span></Link>}
          </section>}
        {canViewStoreOperations && <section className="dashboard-panel"><div className="dashboard-panel-heading"><h2>Store Operations Today</h2><Link href="/tasks?view=manage">View tasks</Link></div>
          {operations ? <><p className="dashboard-muted">Shared required store tasks · business day {businessDate}</p>
            <p>{operations.completed} completed · {operations.actionable} actionable · {operations.upcoming} upcoming · {operations.missed} missed</p>
            {operations.awaiting > 0 && <p className="dashboard-muted">{operations.awaiting} awaiting review</p>}
            {operations.total > 0 ? <progress value={operations.completed} max={operations.total} aria-label="Shared store task completion" />
              : <p className="dashboard-muted">No shared required tasks for this business day.</p>}</>
            : <p className="dashboard-error">{tasks ? "Store operations could not be calculated. Check the store's business-day start." : "Store tasks could not be loaded."}</p>}
        </section>}
        {training?.manager && current.permissions.some((permission) => permission.startsWith("employees.")) &&
          <section className="dashboard-panel"><div className="dashboard-panel-heading"><h2>Crew summary</h2><Link href="/training">View training</Link></div>
            <p className="dashboard-muted">Visible managed assignments</p>
            <p>{needsTraining} employees with outstanding training · {managedCompleted} of {managedTraining.length} assignments completed</p>
            {managedTraining.length > 0 && <progress value={managedCompleted} max={managedTraining.length} aria-label="Managed training completion" />}
          </section>}
      </div>
      <div className="dashboard-stack">
        <section className="dashboard-panel"><h2>My points</h2>
          {identity && identity.applause !== null && identity.credits !== null
            ? <div className="dashboard-currencies"><RewardDisplay applause={identity.applause} credits={identity.credits} showZero /></div>
            : <p className="dashboard-error">One or more balances are unavailable.</p>}
        </section>
        {training && <section className="dashboard-panel"><div className="dashboard-panel-heading"><h2>My training</h2><Link href="/training">View training</Link></div>
          {ownTraining.length ? <><p className="dashboard-muted">{completedTraining} of {ownTraining.length} completed</p>
            <progress value={completedTraining} max={ownTraining.length} aria-label="Training completion" />
            <p className="dashboard-muted">{ownTraining.filter((item) => item.status === "locked").length} locked · {confirmation.length} awaiting confirmation</p></>
            : <p className="dashboard-muted">No training assignments yet.</p>}
          {training.assignedGroups.filter((group) => group.userId === workspace.user.id).map((group) => {
            const ids = new Set(group.assignmentIds);
            const items = ownTraining.filter((item) => ids.has(item.id));
            const complete = items.filter((item) => item.status === "completed").length;
            return items.length > 0 && <Link className="dashboard-row" href="/training" key={group.id}>
              <strong>{group.name}</strong><span>{complete}/{items.length} complete</span></Link>;
          })}
        </section>}
        {myTeams.length > 0 && <section className="dashboard-panel"><h2>My team</h2>
          {myTeams.map((team) => {
            const Icon = getTeamIcon(team.icon);
            const stats = teamStatistics(team.members);
            return <Link className="dashboard-row" href={`/teams/${team.id}`} key={team.id}><div>
              <strong><Icon size={16} color={getTeamColor(team.color)} /> {team.name}</strong>
              <small>Led by {team.leaderName} · {stats.count} {team.hasHiddenMembers ? "visible " : ""}active members</small></div>
              <span>{pointsLabel(team.hasHiddenMembers ? null : stats.total)} AP</span></Link>;
          })}
        </section>}
        {managerTeams.length > 0 && <section className="dashboard-panel"><div className="dashboard-panel-heading"><h2>Teams</h2><Link href="/teams">View teams</Link></div>
          {managerTeams.slice(0, 5).map((team) => {
            const Icon = getTeamIcon(team.icon);
            const stats = teamStatistics(team.members);
            return <Link className="dashboard-row" href={`/teams/${team.id}`} key={team.id}><div>
              <strong><Icon size={16} color={getTeamColor(team.color)} /> {team.name}</strong>
              <small>{stats.count} {team.hasHiddenMembers ? "visible " : ""}active members</small></div>
              <span>{pointsLabel(team.hasHiddenMembers ? null : stats.total)} AP</span></Link>;
          })}
        </section>}
        {results[7].status === "rejected" && <p className="dashboard-error">Team information could not be loaded.</p>}
        {(eventsEnabled || timeOffEnabled) && <section className="dashboard-panel"><div className="dashboard-panel-heading"><h2>Upcoming</h2>{eventsEnabled && <Link href="/calendar">Calendar</Link>}</div>
          {eventsEnabled && !events && <p className="dashboard-error">Upcoming events could not be loaded. Check the dashboard migration.</p>}
          {timeOffEnabled && !timeOff && <p className="dashboard-error">Time-off requests could not be loaded.</p>}
          {upcoming.map((item) => <Link href={item.href} className="dashboard-row" key={item.id}><div><strong>{item.title}</strong><small>{item.kind}</small></div>
            <span>{new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${item.date}T12:00:00Z`))}</span></Link>)}
          {!upcoming.length && (!eventsEnabled || events) && (!timeOffEnabled || timeOff) && <p className="dashboard-muted">No upcoming requests or events.</p>}
        </section>}
        <section className="dashboard-panel"><div className="dashboard-panel-heading"><h2>Quick actions</h2></div>
          <div className="dashboard-shortcuts">{timeOffEnabled && <Link className="button-outline" href="/time-off?create=1">Request time off</Link>}
            {canApprovals && <Link className="button-outline" href="/approvals">Review approvals</Link>}
            {canTasks && current.permissions.includes("tasks.create") && current.permissions.includes("tasks.assign") &&
              <Link className="button-outline" href="/tasks?create=1">Create task</Link>}
            {timeOff?.canViewStore && <Link className="button-outline" href="/time-off?view=store">Review requests</Link>}
            {employeesEnabled && current.permissions.includes("employees.create") && current.permissions.includes("employees.view") &&
              <Link className="button-outline" href="/employees">Employees</Link>}
            {eventsEnabled && current.permissions.includes("calendar.manage_events") && <Link className="button-outline" href="/calendar?create=1">Manage events</Link>}
          </div>
        </section>
      </div>
    </div>
  </DashboardGuard>;
}
