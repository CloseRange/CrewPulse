export type TeamPerson = {
  id: number;
  name: string;
  roleName: string;
  roleId: number | null;
  roleRank: number | null;
  leaderId: number | null;
  leaderName: string | null;
  applausePoints: number | null;
  teamNames: string[];
  active: boolean;
  canManage: boolean;
};

export type Team = {
  id: number;
  name: string;
  description: string | null;
  color: string | null;
  icon: string | null;
  isActive: boolean;
  createdAt: string;
  leaderId: number;
  leaderName: string;
  leaderActive: boolean;
  canManage: boolean;
  members: TeamPerson[];
  hasHiddenMembers: boolean;
};

export type TeamDirectory = {
  teams: Team[];
  employees: TeamPerson[];
  unassigned: TeamPerson[];
};
