
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "campuses": {
                  Row: {
                    "center_lat": number,"center_lng": number,"created_at": string,"id": string,"is_active": boolean,"name": string,"safe_transport_phone": string | null,"security_phone": string,"security_phone_label": string,"short_name": string,"slug": string,"timezone": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "center_lat": number,"center_lng": number,"created_at"?: string,"id"?: string,"is_active"?: boolean,"name": string,"safe_transport_phone"?: string | null,"security_phone": string,"security_phone_label": string,"short_name": string,"slug": string,"timezone": string,"updated_at"?: string
                  }
                  Update: {
                    "center_lat"?: number,"center_lng"?: number,"created_at"?: string,"id"?: string,"is_active"?: boolean,"name"?: string,"safe_transport_phone"?: string | null,"security_phone"?: string,"security_phone_label"?: string,"short_name"?: string,"slug"?: string,"timezone"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"group_invites": {
                  Row: {
                    "code": string,"created_at": string,"created_by": string | null,"expires_at": string,"group_id": string,"id": string,"revoked_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"created_by"?: string | null,"expires_at"?: string,"group_id": string,"id"?: string,"revoked_at"?: string | null
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"created_by"?: string | null,"expires_at"?: string,"group_id"?: string,"id"?: string,"revoked_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "group_invites_group_id_fkey"
      columns: ["group_id"]
isOneToOne: false
      referencedRelation: "groups"
      referencedColumns: ["id"]
    }
                  ]
                },"group_members": {
                  Row: {
                    "group_id": string,"joined_at": string,"role": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "group_id": string,"joined_at"?: string,"role"?: string,"user_id": string
                  }
                  Update: {
                    "group_id"?: string,"joined_at"?: string,"role"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "group_members_group_id_fkey"
      columns: ["group_id"]
isOneToOne: false
      referencedRelation: "groups"
      referencedColumns: ["id"]
    }
                  ]
                },"groups": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"name": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"name"?: string
                  }
                  Relationships: [
                    
                  ]
                },"plans": {
                  Row: {
                    "created_at": string,"created_by": string | null,"expected_end_at": string,"group_id": string,"id": string,"place_name": string | null,"starts_at": string,"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"expected_end_at": string,"group_id": string,"id"?: string,"place_name"?: string | null,"starts_at": string,"title": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"expected_end_at"?: string,"group_id"?: string,"id"?: string,"place_name"?: string | null,"starts_at"?: string,"title"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "plans_group_id_fkey"
      columns: ["group_id"]
isOneToOne: false
      referencedRelation: "groups"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "age_confirmed_at": string,"campus_id": string,"created_at": string,"display_name": string,"id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "age_confirmed_at": string,"campus_id": string,"created_at"?: string,"display_name": string,"id": string
                  }
                  Update: {
                    "age_confirmed_at"?: string,"campus_id"?: string,"created_at"?: string,"display_name"?: string,"id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "profiles_campus_id_fkey"
      columns: ["campus_id"]
isOneToOne: false
      referencedRelation: "campuses"
      referencedColumns: ["id"]
    }
                  ]
                },"session_locations": {
                  Row: {
                    "accuracy_m": number | null,"latitude": number,"longitude": number,"recorded_at": string,"session_id": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "accuracy_m"?: number | null,"latitude": number,"longitude": number,"recorded_at": string,"session_id": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "accuracy_m"?: number | null,"latitude"?: number,"longitude"?: number,"recorded_at"?: string,"session_id"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "session_locations_session_id_user_id_fkey"
      columns: ["session_id","user_id"]
isOneToOne: true
      referencedRelation: "session_participants"
      referencedColumns: ["session_id","user_id"]
    }
                  ]
                },"session_participants": {
                  Row: {
                    "joined_at": string,"left_at": string | null,"location_sharing": string,"location_sharing_changed_at": string | null,"session_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "joined_at"?: string,"left_at"?: string | null,"location_sharing"?: string,"location_sharing_changed_at"?: string | null,"session_id": string,"user_id": string
                  }
                  Update: {
                    "joined_at"?: string,"left_at"?: string | null,"location_sharing"?: string,"location_sharing_changed_at"?: string | null,"session_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "session_participants_session_id_fkey"
      columns: ["session_id"]
isOneToOne: false
      referencedRelation: "sessions"
      referencedColumns: ["id"]
    }
                  ]
                },"sessions": {
                  Row: {
                    "auto_end_at": string | null,"created_at": string,"end_reason": string | null,"ended_at": string | null,"ended_by": string | null,"group_id": string,"id": string,"plan_id": string,"started_at": string | null,"started_by": string | null,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "auto_end_at"?: string | null,"created_at"?: string,"end_reason"?: string | null,"ended_at"?: string | null,"ended_by"?: string | null,"group_id": string,"id"?: string,"plan_id": string,"started_at"?: string | null,"started_by"?: string | null,"status"?: string
                  }
                  Update: {
                    "auto_end_at"?: string | null,"created_at"?: string,"end_reason"?: string | null,"ended_at"?: string | null,"ended_by"?: string | null,"group_id"?: string,"id"?: string,"plan_id"?: string,"started_at"?: string | null,"started_by"?: string | null,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "sessions_group_id_fkey"
      columns: ["group_id"]
isOneToOne: false
      referencedRelation: "groups"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sessions_plan_id_fkey"
      columns: ["plan_id"]
isOneToOne: true
      referencedRelation: "plans"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "cancel_plan":
{ Args: { "p_session_id": string }; Returns: undefined
                           },
"complete_signup":
{ Args: { "p_birth_date": string,"p_campus_id": string,"p_display_name": string }; Returns: {
              "age_confirmed_at": string,
"campus_id": string,
"created_at": string,
"display_name": string,
"id": string
            }
                          SetofOptions: {
        from: "*"
        to: "profiles"
        isOneToOne: true
        isSetofReturn: false
      } },
"create_group":
{ Args: { "p_name": string }; Returns: {
              "created_at": string,
"created_by": string | null,
"id": string,
"name": string
            }
                          SetofOptions: {
        from: "*"
        to: "groups"
        isOneToOne: true
        isSetofReturn: false
      } },
"create_invite":
{ Args: { "p_group_id": string }; Returns: {
              "code": string,
"created_at": string,
"created_by": string | null,
"expires_at": string,
"group_id": string,
"id": string,
"revoked_at": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "group_invites"
        isOneToOne: true
        isSetofReturn: false
      } },
"create_plan":
{ Args: { "p_expected_end_at": string,"p_group_id": string,"p_place_name": string,"p_starts_at": string,"p_title": string }; Returns: {
              "auto_end_at": string | null,
"created_at": string,
"end_reason": string | null,
"ended_at": string | null,
"ended_by": string | null,
"group_id": string,
"id": string,
"plan_id": string,
"started_at": string | null,
"started_by": string | null,
"status": string
            }
                          SetofOptions: {
        from: "*"
        to: "sessions"
        isOneToOne: true
        isSetofReturn: false
      } },
"delete_my_account":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"end_session":
{ Args: { "p_session_id": string }; Returns: undefined
                           },
"join_group":
{ Args: { "p_code": string }; Returns: string
                           },
"join_session":
{ Args: { "p_session_id": string }; Returns: undefined
                           },
"leave_group":
{ Args: { "p_group_id": string }; Returns: undefined
                           },
"leave_session":
{ Args: { "p_session_id": string }; Returns: undefined
                           },
"remove_member":
{ Args: { "p_group_id": string,"p_user_id": string }; Returns: undefined
                           },
"rename_group":
{ Args: { "p_group_id": string,"p_name": string }; Returns: {
              "created_at": string,
"created_by": string | null,
"id": string,
"name": string
            }
                          SetofOptions: {
        from: "*"
        to: "groups"
        isOneToOne: true
        isSetofReturn: false
      } },
"revoke_invite":
{ Args: { "p_invite_id": string }; Returns: undefined
                           },
"set_location_sharing":
{ Args: { "p_session_id": string,"p_state": string }; Returns: string
                           },
"set_member_role":
{ Args: { "p_group_id": string,"p_role": string,"p_user_id": string }; Returns: undefined
                           },
"start_session":
{ Args: { "p_session_id": string }; Returns: {
              "auto_end_at": string | null,
"created_at": string,
"end_reason": string | null,
"ended_at": string | null,
"ended_by": string | null,
"group_id": string,
"id": string,
"plan_id": string,
"started_at": string | null,
"started_by": string | null,
"status": string
            }
                          SetofOptions: {
        from: "*"
        to: "sessions"
        isOneToOne: true
        isSetofReturn: false
      } },
"stop_sharing_everywhere":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"update_my_location":
{ Args: { "p_accuracy_m": number,"p_latitude": number,"p_longitude": number,"p_recorded_at": string,"p_session_id": string }; Returns: boolean
                           },
"update_profile":
{ Args: { "p_campus_id": string,"p_display_name": string }; Returns: {
              "age_confirmed_at": string,
"campus_id": string,
"created_at": string,
"display_name": string,
"id": string
            }
                          SetofOptions: {
        from: "*"
        to: "profiles"
        isOneToOne: true
        isSetofReturn: false
      } }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            
          }
        }
} as const
