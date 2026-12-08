export type TeamPerson = {
  id: number;
  name: string;
  roleName: string;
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
};

export type TeamDirectory = {
  teams: Team[];
  employees: TeamPerson[];
  unassigned: TeamPerson[];
};
