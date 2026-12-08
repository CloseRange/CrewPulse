export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  public: {
    Tables: {
      organizations: {
        Row: {
          id: string;
          name: string;
          slug: string;
          active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          slug: string;
          active?: boolean;
        };
        Update: Partial<Database["public"]["Tables"]["organizations"]["Insert"]>;
        Relationships: [];
      };
      profiles: {
        Row: {
          id: string;
          display_name: string;
          avatar_path: string | null;
          active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          display_name: string;
          avatar_path?: string | null;
          active?: boolean;
        };
        Update: Partial<Database["public"]["Tables"]["profiles"]["Insert"]>;
        Relationships: [];
      };
      stores: {
        Row: {
          id: string;
          organization_id: string;
          name: string;
          time_zone: string;
          business_day_starts_at: string;
          active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          name: string;
          time_zone?: string;
          business_day_starts_at?: string;
          active?: boolean;
        };
        Update: Partial<Database["public"]["Tables"]["stores"]["Insert"]>;
        Relationships: [];
      };
      roles: {
        Row: {
          id: string;
          organization_id: string | null;
          name: string;
          key: string;
          scope: "organization" | "store";
          active: boolean;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      permissions: {
        Row: { id: string; key: string; description: string };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      role_permissions: {
        Row: { role_id: string; permission_id: string };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      role_grants: {
        Row: { granting_role_id: string; grantable_role_id: string };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      organization_memberships: {
        Row: {
          id: string;
          organization_id: string;
          user_id: string;
          role_id: string;
          active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      store_memberships: {
        Row: {
          id: string;
          store_id: string;
          user_id: string;
          role_id: string;
          supervisor_id: string | null;
          active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      teams: {
        Row: {
          id: string;
          store_id: string;
          name: string;
          description: string | null;
          color: string;
          icon: string;
          leader_membership_id: string | null;
          active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          store_id: string;
          name: string;
          description?: string | null;
          color?: string;
          icon?: string;
          leader_membership_id?: string | null;
          active?: boolean;
        };
        Update: Partial<Database["public"]["Tables"]["teams"]["Insert"]>;
        Relationships: [];
      };
      team_members: {
        Row: {
          team_id: string;
          store_id: string;
          store_membership_id: string;
          created_at: string;
        };
        Insert: {
          team_id: string;
          store_id: string;
          store_membership_id: string;
        };
        Update: never;
        Relationships: [];
      };
      invitations: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string | null;
          email: string;
          role_id: string;
          supervisor_id: string | null;
          token_hash: string;
          invited_by: string;
          expires_at: string;
          accepted_at: string | null;
          revoked_at: string | null;
          created_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      audit_log: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string | null;
          actor_user_id: string | null;
          action: string;
          entity_table: string;
          entity_id: string | null;
          metadata: Json;
          created_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      create_organization: {
        Args: { p_name: string; p_first_store_name: string };
        Returns: string;
      };
      create_team: {
        Args: {
          p_store_id: string;
          p_name: string;
          p_description?: string | null;
          p_color?: string;
        };
        Returns: string;
      };
      create_store_invitation: {
        Args: {
          p_store_id: string;
          p_email: string;
          p_role_id: string;
          p_supervisor_id?: string | null;
        };
        Returns: string;
      };
      get_my_permissions: {
        Args: Record<string, never>;
        Returns: string[];
      };
      get_my_stores: {
        Args: Record<string, never>;
        Returns: { store_id: string; store_name: string; organization_id: string; organization_name: string }[];
      };
      get_assignable_store_roles: {
        Args: { p_store_id: string };
        Returns: { role_id: string; role_name: string }[];
      };
      accept_invitation: {
        Args: { p_token: string };
        Returns: string;
      };
      revoke_store_invitation: {
        Args: { p_token: string };
        Returns: undefined;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
