const roleColors: Record<string, string> = {
  "team member": "crew", "crew": "crew", "team lead": "lead", "shift leader": "lead",
  "assistant manager": "manager", "general manager": "manager", "agm": "manager", "gm": "manager",
};

export function RoleBadge({ name }: { name: string }) {
  return <span className={`directory-role directory-role-${roleColors[name.trim().toLowerCase()] ?? "neutral"}`}>{name}</span>;
}
