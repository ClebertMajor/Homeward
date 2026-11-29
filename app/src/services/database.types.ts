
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
                },"emergency_contacts": {
                  Row: {
                    "confirmed_at": string | null,"consent_sent_at": string | null,"created_at": string,"id": string,"name": string,"opted_out_at": string | null,"phone": string,"status": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "confirmed_at"?: string | null,"consent_sent_at"?: string | null,"created_at"?: string,"id"?: string,"name": string,"opted_out_at"?: string | null,"phone": string,"status"?: string,"user_id": string
                  }
                  Update: {
                    "confirmed_at"?: string | null,"consent_sent_at"?: string | null,"created_at"?: string,"id"?: string,"name"?: string,"opted_out_at"?: string | null,"phone"?: string,"status"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"friendships": {
                  Row: {
                    "addressee_id": string,"created_at": string,"requester_id": string,"responded_at": string | null,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "addressee_id": string,"created_at"?: string,"requester_id": string,"responded_at"?: string | null,"status"?: string
                  }
                  Update: {
                    "addressee_id"?: string,"created_at"?: string,"requester_id"?: string,"responded_at"?: string | null,"status"?: string
                  }
                  Relationships: [
                    
                  ]
                },"home_places": {
                  Row: {
                    "latitude": number,"longitude": number,"name": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "latitude": number,"longitude": number,"name": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "latitude"?: number,"longitude"?: number,"name"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"notifications": {
                  Row: {
                    "created_at": string,"delivered_at": string | null,"due_at": string,"id": string,"kind": string,"push_attempts": number,"push_last_error": string | null,"push_request_id": number | null,"push_sent_at": string | null,"push_tokens": (string)[] | null,"recipient_id": string,"session_id": string,"sos_id": string | null,"subject_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"delivered_at"?: string | null,"due_at": string,"id"?: string,"kind": string,"push_attempts"?: number,"push_last_error"?: string | null,"push_request_id"?: number | null,"push_sent_at"?: string | null,"push_tokens"?: (string)[] | null,"recipient_id": string,"session_id": string,"sos_id"?: string | null,"subject_id": string
                  }
                  Update: {
                    "created_at"?: string,"delivered_at"?: string | null,"due_at"?: string,"id"?: string,"kind"?: string,"push_attempts"?: number,"push_last_error"?: string | null,"push_request_id"?: number | null,"push_sent_at"?: string | null,"push_tokens"?: (string)[] | null,"recipient_id"?: string,"session_id"?: string,"sos_id"?: string | null,"subject_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notifications_session_id_fkey"
      columns: ["session_id"]
isOneToOne: false
      referencedRelation: "sessions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notifications_sos_id_fkey"
      columns: ["sos_id"]
isOneToOne: false
      referencedRelation: "sos_alerts"
      referencedColumns: ["id"]
    }
                  ]
                },"plans": {
                  Row: {
                    "created_at": string,"created_by": string | null,"expected_end_at": string,"id": string,"place_name": string | null,"starts_at": string,"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"expected_end_at": string,"id"?: string,"place_name"?: string | null,"starts_at": string,"title": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"expected_end_at"?: string,"id"?: string,"place_name"?: string | null,"starts_at"?: string,"title"?: string
                  }
                  Relationships: [
                    
                  ]
                },"profiles": {
                  Row: {
                    "age_confirmed_at": string,"avatar_color": string | null,"avatar_path": string | null,"bio": string | null,"campus_id": string,"created_at": string,"display_name": string,"id": string,"text_contacts_on_missed_check_in": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "age_confirmed_at": string,"avatar_color"?: string | null,"avatar_path"?: string | null,"bio"?: string | null,"campus_id": string,"created_at"?: string,"display_name": string,"id": string,"text_contacts_on_missed_check_in"?: boolean
                  }
                  Update: {
                    "age_confirmed_at"?: string,"avatar_color"?: string | null,"avatar_path"?: string | null,"bio"?: string | null,"campus_id"?: string,"created_at"?: string,"display_name"?: string,"id"?: string,"text_contacts_on_missed_check_in"?: boolean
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
                },"push_tokens": {
                  Row: {
                    "created_at": string,"local_reminders": boolean,"token": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"local_reminders"?: boolean,"token": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"local_reminders"?: boolean,"token"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"session_drivers": {
                  Row: {
                    "created_at": string,"driving_at": string | null,"leaving_at": string | null,"seats": number,"session_id": string,"status": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"driving_at"?: string | null,"leaving_at"?: string | null,"seats": number,"session_id": string,"status"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"driving_at"?: string | null,"leaving_at"?: string | null,"seats"?: number,"session_id"?: string,"status"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "session_drivers_session_id_fkey"
      columns: ["session_id"]
isOneToOne: false
      referencedRelation: "sessions"
      referencedColumns: ["id"]
    }
                  ]
                },"session_invite_codes": {
                  Row: {
                    "code": string,"created_at": string,"session_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"session_id": string,"user_id": string
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"session_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "session_invite_codes_session_id_user_id_fkey"
      columns: ["session_id","user_id"]
isOneToOne: true
      referencedRelation: "session_participants"
      referencedColumns: ["session_id","user_id"]
    }
                  ]
                },"session_invites": {
                  Row: {
                    "created_at": string,"id": string,"invited_by": string | null,"invitee_id": string,"responded_at": string | null,"reviewed_by": string | null,"session_id": string,"status": string,"via_code": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"invited_by"?: string | null,"invitee_id": string,"responded_at"?: string | null,"reviewed_by"?: string | null,"session_id": string,"status": string,"via_code"?: boolean
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"invited_by"?: string | null,"invitee_id"?: string,"responded_at"?: string | null,"reviewed_by"?: string | null,"session_id"?: string,"status"?: string,"via_code"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "session_invites_session_id_fkey"
      columns: ["session_id"]
isOneToOne: false
      referencedRelation: "sessions"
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
                    "check_in_due_at": string | null,"check_in_snooze_used": boolean,"check_in_stage": number,"check_ins_enabled": boolean,"heading_home_at": string | null,"home_eta": string | null,"home_stage": number,"home_travel": string | null,"joined_at": string,"last_checked_in_at": string | null,"left_at": string | null,"left_reason": string | null,"location_sharing": string,"location_sharing_changed_at": string | null,"role": string,"session_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "check_in_due_at"?: string | null,"check_in_snooze_used"?: boolean,"check_in_stage"?: number,"check_ins_enabled"?: boolean,"heading_home_at"?: string | null,"home_eta"?: string | null,"home_stage"?: number,"home_travel"?: string | null,"joined_at"?: string,"last_checked_in_at"?: string | null,"left_at"?: string | null,"left_reason"?: string | null,"location_sharing"?: string,"location_sharing_changed_at"?: string | null,"role"?: string,"session_id": string,"user_id": string
                  }
                  Update: {
                    "check_in_due_at"?: string | null,"check_in_snooze_used"?: boolean,"check_in_stage"?: number,"check_ins_enabled"?: boolean,"heading_home_at"?: string | null,"home_eta"?: string | null,"home_stage"?: number,"home_travel"?: string | null,"joined_at"?: string,"last_checked_in_at"?: string | null,"left_at"?: string | null,"left_reason"?: string | null,"location_sharing"?: string,"location_sharing_changed_at"?: string | null,"role"?: string,"session_id"?: string,"user_id"?: string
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
                },"session_riders": {
                  Row: {
                    "created_at": string,"driver_id": string,"in_car_at": string | null,"left_behind_at": string | null,"marked_by": string | null,"pickup_stage": number,"rider_id": string,"session_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"driver_id": string,"in_car_at"?: string | null,"left_behind_at"?: string | null,"marked_by"?: string | null,"pickup_stage"?: number,"rider_id": string,"session_id": string
                  }
                  Update: {
                    "created_at"?: string,"driver_id"?: string,"in_car_at"?: string | null,"left_behind_at"?: string | null,"marked_by"?: string | null,"pickup_stage"?: number,"rider_id"?: string,"session_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "session_riders_session_id_driver_id_fkey"
      columns: ["session_id","driver_id"]
isOneToOne: false
      referencedRelation: "session_drivers"
      referencedColumns: ["session_id","user_id"]
    }
                  ]
                },"sessions": {
                  Row: {
                    "auto_end_at": string | null,"check_in_interval_minutes": number,"created_at": string,"end_reason": string | null,"ended_at": string | null,"ended_by": string | null,"id": string,"plan_id": string,"started_at": string | null,"started_by": string | null,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "auto_end_at"?: string | null,"check_in_interval_minutes"?: number,"created_at"?: string,"end_reason"?: string | null,"ended_at"?: string | null,"ended_by"?: string | null,"id"?: string,"plan_id": string,"started_at"?: string | null,"started_by"?: string | null,"status"?: string
                  }
                  Update: {
                    "auto_end_at"?: string | null,"check_in_interval_minutes"?: number,"created_at"?: string,"end_reason"?: string | null,"ended_at"?: string | null,"ended_by"?: string | null,"id"?: string,"plan_id"?: string,"started_at"?: string | null,"started_by"?: string | null,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "sessions_plan_id_fkey"
      columns: ["plan_id"]
isOneToOne: true
      referencedRelation: "plans"
      referencedColumns: ["id"]
    }
                  ]
                },"sms_messages": {
                  Row: {
                    "body": string,"contact_id": string | null,"created_at": string,"dedupe_key": string | null,"direction": string,"id": string,"kind": string,"link_token": string | null,"phone": string,"sent_at": string | null,"status": string,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "body": string,"contact_id"?: string | null,"created_at"?: string,"dedupe_key"?: string | null,"direction": string,"id"?: string,"kind": string,"link_token"?: string | null,"phone": string,"sent_at"?: string | null,"status": string,"user_id"?: string | null
                  }
                  Update: {
                    "body"?: string,"contact_id"?: string | null,"created_at"?: string,"dedupe_key"?: string | null,"direction"?: string,"id"?: string,"kind"?: string,"link_token"?: string | null,"phone"?: string,"sent_at"?: string | null,"status"?: string,"user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "sms_messages_contact_id_fkey"
      columns: ["contact_id"]
isOneToOne: false
      referencedRelation: "emergency_contacts"
      referencedColumns: ["id"]
    }
                  ]
                },"sos_alerts": {
                  Row: {
                    "accuracy_m": number | null,"battery_level": number | null,"client_triggered_at": string | null,"created_at": string,"id": string,"latitude": number | null,"location_at": string | null,"longitude": number | null,"resolved_at": string | null,"resolved_by": string | null,"session_id": string,"status": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "accuracy_m"?: number | null,"battery_level"?: number | null,"client_triggered_at"?: string | null,"created_at"?: string,"id": string,"latitude"?: number | null,"location_at"?: string | null,"longitude"?: number | null,"resolved_at"?: string | null,"resolved_by"?: string | null,"session_id": string,"status"?: string,"user_id": string
                  }
                  Update: {
                    "accuracy_m"?: number | null,"battery_level"?: number | null,"client_triggered_at"?: string | null,"created_at"?: string,"id"?: string,"latitude"?: number | null,"location_at"?: string | null,"longitude"?: number | null,"resolved_at"?: string | null,"resolved_by"?: string | null,"session_id"?: string,"status"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "sos_alerts_session_id_fkey"
      columns: ["session_id"]
isOneToOne: false
      referencedRelation: "sessions"
      referencedColumns: ["id"]
    }
                  ]
                },"sos_acks": {
                  Row: {
                    "acked_at": string,"sos_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "acked_at"?: string,"sos_id": string,"user_id": string
                  }
                  Update: {
                    "acked_at"?: string,"sos_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "sos_acks_sos_id_fkey"
      columns: ["sos_id"]
isOneToOne: false
      referencedRelation: "sos_alerts"
      referencedColumns: ["id"]
    }
                  ]
                },"sos_responses": {
                  Row: {
                    "response": string,"sos_id": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "response": string,"sos_id": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "response"?: string,"sos_id"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "sos_responses_sos_id_fkey"
      columns: ["sos_id"]
isOneToOne: false
      referencedRelation: "sos_alerts"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "ack_sos":
{ Args: { "p_id": string }; Returns: undefined
                           },
"add_emergency_contact":
{ Args: { "p_name": string,"p_phone": string }; Returns: {
              "confirmed_at": string | null,
"consent_sent_at": string | null,
"created_at": string,
"id": string,
"name": string,
"opted_out_at": string | null,
"phone": string,
"status": string,
"user_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "emergency_contacts"
        isOneToOne: true
        isSetofReturn: false
      } },
"add_rider":
{ Args: { "p_rider_id": string,"p_session_id": string }; Returns: undefined
                           },
"arrived_home":
{ Args: { "p_session_id": string }; Returns: undefined
                           },
"cancel_heading_home":
{ Args: { "p_session_id": string }; Returns: undefined
                           },
"cancel_invite":
{ Args: { "p_invite_id": string }; Returns: undefined
                           },
"cancel_plan":
{ Args: { "p_session_id": string }; Returns: undefined
                           },
"check_in":
{ Args: { "p_session_id": string }; Returns: string
                           },
"clear_home":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"complete_signup":
{ Args: { "p_birth_date": string,"p_campus_id": string,"p_display_name": string }; Returns: {
              "age_confirmed_at": string,
"avatar_color": string | null,
"avatar_path": string | null,
"bio": string | null,
"campus_id": string,
"created_at": string,
"display_name": string,
"id": string,
"text_contacts_on_missed_check_in": boolean
            }
                          SetofOptions: {
        from: "*"
        to: "profiles"
        isOneToOne: true
        isSetofReturn: false
      } },
"create_night":
{ Args: { "p_expected_end_at": string,"p_place_name": string,"p_starts_at": string,"p_title": string }; Returns: {
              "auto_end_at": string | null,
"check_in_interval_minutes": number,
"created_at": string,
"end_reason": string | null,
"ended_at": string | null,
"ended_by": string | null,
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
"demo_contact_reply":
{ Args: { "p_body": string,"p_contact_id": string }; Returns: string
                           },
"end_session":
{ Args: { "p_session_id": string }; Returns: undefined
                           },
"in_the_car":
{ Args: { "p_rider_id"?: string,"p_session_id": string }; Returns: undefined
                           },
"invite_friends":
{ Args: { "p_session_id": string,"p_user_ids": (string)[] }; Returns: number
                           },
"join_with_code":
{ Args: { "p_code": string }; Returns: Json
                           },
"leave_ride":
{ Args: { "p_session_id": string }; Returns: undefined
                           },
"leave_session":
{ Args: { "p_session_id": string }; Returns: undefined
                           },
"leaving_soon":
{ Args: { "p_session_id": string }; Returns: undefined
                           },
"my_invite_code":
{ Args: { "p_session_id": string }; Returns: string
                           },
"my_phone":
{ Args: Record<PropertyKey, never>; Returns: string | null
                           },
"offer_to_drive":
{ Args: { "p_seats": number,"p_session_id": string }; Returns: undefined
                           },
"register_push_token":
{ Args: { "p_local_reminders"?: boolean,"p_token": string }; Returns: undefined
                           },
"remove_emergency_contact":
{ Args: { "p_id": string }; Returns: undefined
                           },
"remove_friend":
{ Args: { "p_user_id": string }; Returns: undefined
                           },
"remove_participant":
{ Args: { "p_session_id": string,"p_user_id": string }; Returns: undefined
                           },
"remove_rider":
{ Args: { "p_rider_id": string,"p_session_id": string }; Returns: undefined
                           },
"resend_contact_consent":
{ Args: { "p_id": string }; Returns: undefined
                           },
"resolve_sos":
{ Args: { "p_id": string,"p_outcome": string }; Returns: undefined
                           },
"respond_to_friend_request":
{ Args: { "p_accept": boolean,"p_user_id": string }; Returns: undefined
                           },
"respond_to_invite":
{ Args: { "p_accept": boolean,"p_invite_id": string }; Returns: undefined
                           },
"respond_to_sos":
{ Args: { "p_id": string,"p_response": string }; Returns: undefined
                           },
"review_invite":
{ Args: { "p_approve": boolean,"p_invite_id": string }; Returns: undefined
                           },
"ride_with":
{ Args: { "p_driver_id": string,"p_session_id": string }; Returns: undefined
                           },
"send_friend_request":
{ Args: { "p_user_id": string }; Returns: string
                           },
"send_sos":
{ Args: { "p_accuracy_m"?: number,"p_battery_level"?: number,"p_id": string,"p_latitude"?: number,"p_location_at"?: string,"p_longitude"?: number,"p_session_id": string,"p_triggered_at"?: string }; Returns: string
                           },
"sos_caller_phone":
{ Args: { "p_sos_id": string }; Returns: string | null
                           },
"set_check_in_interval":
{ Args: { "p_minutes": number,"p_session_id": string }; Returns: string | null
                           },
"set_check_ins_enabled":
{ Args: { "p_enabled": boolean,"p_session_id": string }; Returns: undefined
                           },
"set_home":
{ Args: { "p_latitude": number,"p_longitude": number,"p_name": string }; Returns: {
              "latitude": number,
"longitude": number,
"name": string,
"updated_at": string,
"user_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "home_places"
        isOneToOne: true
        isSetofReturn: false
      } },
"set_my_phone":
{ Args: { "p_phone": string | null }; Returns: undefined
                           },
"set_location_sharing":
{ Args: { "p_session_id": string,"p_state": string }; Returns: string
                           },
"set_missed_check_in_texts":
{ Args: { "p_enabled": boolean }; Returns: undefined
                           },
"set_participant_role":
{ Args: { "p_role": string,"p_session_id": string,"p_user_id": string }; Returns: undefined
                           },
"set_profile_avatar":
{ Args: { "p_path": string | null }; Returns: {
              "age_confirmed_at": string,
"avatar_color": string | null,
"avatar_path": string | null,
"bio": string | null,
"campus_id": string,
"created_at": string,
"display_name": string,
"id": string,
"text_contacts_on_missed_check_in": boolean
            }
                          SetofOptions: {
        from: "*"
        to: "profiles"
        isOneToOne: true
        isSetofReturn: false
      } },
"sms_mode":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"snooze_check_in":
{ Args: { "p_session_id": string }; Returns: string
                           },
"start_driving":
{ Args: { "p_eta": string,"p_leave_behind"?: boolean,"p_session_id": string }; Returns: string
                           },
"start_heading_home":
{ Args: { "p_eta": string,"p_session_id": string,"p_travel": string }; Returns: string
                           },
"start_session":
{ Args: { "p_session_id": string }; Returns: {
              "auto_end_at": string | null,
"check_in_interval_minutes": number,
"created_at": string,
"end_reason": string | null,
"ended_at": string | null,
"ended_by": string | null,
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
"stop_driving":
{ Args: { "p_driver_id"?: string,"p_session_id": string }; Returns: undefined
                           },
"stop_sharing_everywhere":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"tracking_info":
{ Args: { "p_token": string }; Returns: Json
                           },
"unregister_push_token":
{ Args: { "p_token": string }; Returns: undefined
                           },
"update_my_location":
{ Args: { "p_accuracy_m": number,"p_latitude": number,"p_longitude": number,"p_recorded_at": string,"p_session_id": string }; Returns: boolean
                           },
"update_profile":
{ Args: { "p_campus_id": string,"p_display_name": string }; Returns: {
              "age_confirmed_at": string,
"avatar_color": string | null,
"avatar_path": string | null,
"bio": string | null,
"campus_id": string,
"created_at": string,
"display_name": string,
"id": string,
"text_contacts_on_missed_check_in": boolean
            }
                          SetofOptions: {
        from: "*"
        to: "profiles"
        isOneToOne: true
        isSetofReturn: false
      } },
"update_profile_details":
{ Args: { "p_avatar_color": string | null,"p_bio": string | null }; Returns: {
              "age_confirmed_at": string,
"avatar_color": string | null,
"avatar_path": string | null,
"bio": string | null,
"campus_id": string,
"created_at": string,
"display_name": string,
"id": string,
"text_contacts_on_missed_check_in": boolean
            }
                          SetofOptions: {
        from: "*"
        to: "profiles"
        isOneToOne: true
        isSetofReturn: false
      } },
"update_sos":
{ Args: { "p_accuracy_m"?: number,"p_battery_level"?: number,"p_id": string,"p_latitude": number,"p_location_at"?: string,"p_longitude": number }; Returns: boolean
                           }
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
