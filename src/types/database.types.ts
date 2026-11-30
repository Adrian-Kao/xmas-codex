
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "room_sync": {
                  Row: {
                    "revision": number,"room_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "revision"?: number,"room_id": string
                  }
                  Update: {
                    "revision"?: number,"room_id"?: string
                  }
                  Relationships: [
                    
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "abandon_media_upload":
{ Args: { "p_upload_id": string }; Returns: Json
                           },
"archive_room":
{ Args: { "p_room_id": string }; Returns: Json
                           },
"backend_begin_media_commit":
{ Args: { "p_actor_id": string,"p_expected_revision": number,"p_upload_id": string }; Returns: Json
                           },
"backend_cleanup_media":
{ Args: { "p_dry_run"?: boolean,"p_limit"?: number }; Returns: Json
                           },
"backend_commit_media":
{ Args: { "p_actor_id": string,"p_byte_size": number,"p_claim_token": string,"p_expected_revision": number,"p_height": number,"p_mime_type": string,"p_sha256": string,"p_upload_id": string,"p_width": number }; Returns: Json
                           },
"backend_finish_cleanup":
{ Args: { "p_asset_id": string }; Returns: undefined
                           },
"begin_exchange":
{ Args: { "p_confirm_incomplete"?: boolean,"p_room_id": string }; Returns: Json
                           },
"cancel_room":
{ Args: { "p_confirm"?: boolean,"p_room_id": string }; Returns: Json
                           },
"commit_media_upload":
{ Args: { "p_expected_revision"?: number,"p_upload_id": string }; Returns: Json
                           },
"confirm_guess_accuracy":
{ Args: { "p_assignment_id": string,"p_is_correct": boolean,"p_room_id": string }; Returns: Json
                           },
"create_room":
{ Args: { "p_budget_max"?: number,"p_budget_min"?: number,"p_currency"?: string,"p_exchange_at"?: string,"p_join_deadline"?: string,"p_max_players": number,"p_mode": string,"p_name": string,"p_nickname"?: string,"p_request_id": string,"p_settings"?: Json,"p_wish_deadline"?: string }; Returns: Json
                           },
"draw_heaven_hell":
{ Args: { "p_room_id": string }; Returns: Json
                           },
"ensure_profile":
{ Args: { "p_display_name"?: string }; Returns: Json
                           },
"extend_wish_deadline":
{ Args: { "p_new_deadline": string,"p_room_id": string }; Returns: Json
                           },
"finalize_drawing":
{ Args: { "p_drawing_id": string,"p_expected_revision": number,"p_room_id": string,"p_upload_id": string }; Returns: Json
                           },
"generate_assignments":
{ Args: { "p_room_id": string }; Returns: Json
                           },
"get_anonymous_wishlist":
{ Args: { "p_room_id": string }; Returns: Json
                           },
"get_draw_status":
{ Args: { "p_room_id": string }; Returns: Json
                           },
"get_media_access":
{ Args: { "p_asset_id": string,"p_room_id": string }; Returns: Json
                           },
"get_my_assignment":
{ Args: { "p_room_id": string }; Returns: Json
                           },
"get_my_draw_results":
{ Args: { "p_room_id": string }; Returns: Json
                           },
"get_my_gift_labels":
{ Args: { "p_room_id": string }; Returns: Json
                           },
"get_my_rooms":
{ Args: { "p_cursor"?: string,"p_filter"?: string,"p_limit"?: number }; Returns: Json
                           },
"get_my_target_clue":
{ Args: { "p_room_id": string }; Returns: Json
                           },
"get_my_upload":
{ Args: { "p_upload_id": string }; Returns: Json
                           },
"get_my_wish":
{ Args: { "p_room_id": string }; Returns: Json
                           },
"get_room_history":
{ Args: { "p_room_id": string }; Returns: Json
                           },
"get_room_state":
{ Args: { "p_room_id": string }; Returns: Json
                           },
"join_room":
{ Args: { "p_join_code": string,"p_nickname": string }; Returns: Json
                           },
"leave_room":
{ Args: { "p_room_id": string }; Returns: Json
                           },
"lock_room":
{ Args: { "p_confirm_under_capacity"?: boolean,"p_room_id": string }; Returns: Json
                           },
"mark_assignment_viewed":
{ Args: { "p_room_id": string }; Returns: Json
                           },
"mark_exchanged":
{ Args: { "p_room_id": string }; Returns: Json
                           },
"mark_gift_ready":
{ Args: { "p_ready": boolean,"p_room_id": string }; Returns: Json
                           },
"mark_reveal_viewed":
{ Args: { "p_room_id": string }; Returns: Json
                           },
"remove_member":
{ Args: { "p_member_id": string,"p_room_id": string }; Returns: Json
                           },
"reserve_media_upload":
{ Args: { "p_mime_type"?: string,"p_purpose": string,"p_resource_id": string,"p_room_id": string,"p_source_revision"?: number }; Returns: Json
                           },
"reveal_results":
{ Args: { "p_confirm_early"?: boolean,"p_room_id": string }; Returns: Json
                           },
"save_drawing":
{ Args: { "p_answer": string,"p_expected_revision": number,"p_room_id": string,"p_strokes": Json }; Returns: Json
                           },
"save_wish":
{ Args: { "p_expected_revision": number,"p_payload": Json,"p_room_id": string }; Returns: Json
                           },
"set_member_ready":
{ Args: { "p_ready": boolean,"p_room_id": string }; Returns: Json
                           },
"start_preparing":
{ Args: { "p_room_id": string }; Returns: Json
                           },
"submit_guess":
{ Args: { "p_expected_revision": number,"p_guess_text"?: string,"p_room_id": string,"p_wishlist_item_id"?: string }; Returns: Json
                           },
"submit_sender_guess":
{ Args: { "p_guessed_giver_id": string,"p_room_id": string }; Returns: Json
                           },
"submit_wish":
{ Args: { "p_expected_revision": number,"p_room_id": string }; Returns: Json
                           },
"update_my_gift":
{ Args: { "p_description"?: string,"p_gift_type": string,"p_room_id": string,"p_upload_id"?: string }; Returns: Json
                           },
"update_room_settings":
{ Args: { "p_expected_revision": number,"p_patch": Json,"p_room_id": string }; Returns: Json
                           },
"withdraw_wish":
{ Args: { "p_expected_revision": number,"p_room_id": string }; Returns: Json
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
