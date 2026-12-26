
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "app_settings": {
                  Row: {
                    "ai_daily_limit": number,"ai_minute_limit": number,"bank_key_check": string | null,"high_amount_limits": NonNullable<Json>,"id": boolean,"sample_now": string,"timezone": string
                  }
                  ComputedFields: never
                  Insert: {
                    "ai_daily_limit"?: number,"ai_minute_limit"?: number,"bank_key_check"?: string | null,"high_amount_limits"?: NonNullable<Json>,"id"?: boolean,"sample_now": string,"timezone"?: string
                  }
                  Update: {
                    "ai_daily_limit"?: number,"ai_minute_limit"?: number,"bank_key_check"?: string | null,"high_amount_limits"?: NonNullable<Json>,"id"?: boolean,"sample_now"?: string,"timezone"?: string
                  }
                  Relationships: [
                    
                  ]
                },"checks": {
                  Row: {
                    "code": Database["public"]['Enums']["check_code"],"document_id": string,"message": string | null,"related_document_id": string | null,"result": Database["public"]['Enums']["check_result"]
                  }
                  ComputedFields: never
                  Insert: {
                    "code": Database["public"]['Enums']["check_code"],"document_id": string,"message"?: string | null,"related_document_id"?: string | null,"result": Database["public"]['Enums']["check_result"]
                  }
                  Update: {
                    "code"?: Database["public"]['Enums']["check_code"],"document_id"?: string,"message"?: string | null,"related_document_id"?: string | null,"result"?: Database["public"]['Enums']["check_result"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "checks_document_id_fkey"
      columns: ["document_id"]
isOneToOne: false
      referencedRelation: "document_rows"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "checks_document_id_fkey"
      columns: ["document_id"]
isOneToOne: false
      referencedRelation: "documents"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "checks_related_document_id_fkey"
      columns: ["related_document_id"]
isOneToOne: false
      referencedRelation: "document_rows"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "checks_related_document_id_fkey"
      columns: ["related_document_id"]
isOneToOne: false
      referencedRelation: "documents"
      referencedColumns: ["id"]
    }
                  ]
                },"documents": {
                  Row: {
                    "attempts": number,"claim_id": string | null,"claimed_at": string | null,"decided_at": string | null,"decided_by": string | null,"failed_at": string | null,"file_hash": string,"file_name": string,"file_path": string | null,"guest_id": string | null,"id": string,"mime_type": string | null,"next_attempt_at": string | null,"outcome_at": string | null,"primary_reason": Database["public"]['Enums']["check_code"] | null,"received_at": string,"reject_reason": string | null,"scope": Database["public"]['Enums']["doc_scope"],"size_bytes": number | null,"source": Database["public"]['Enums']["doc_source"],"status": Database["public"]['Enums']["doc_status"],"supplier_id": string | null,"wait_reason": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "attempts"?: number,"claim_id"?: string | null,"claimed_at"?: string | null,"decided_at"?: string | null,"decided_by"?: string | null,"failed_at"?: string | null,"file_hash": string,"file_name": string,"file_path"?: string | null,"guest_id"?: string | null,"id"?: string,"mime_type"?: string | null,"next_attempt_at"?: string | null,"outcome_at"?: never,"primary_reason"?: Database["public"]['Enums']["check_code"] | null,"received_at"?: string,"reject_reason"?: string | null,"scope": Database["public"]['Enums']["doc_scope"],"size_bytes"?: number | null,"source": Database["public"]['Enums']["doc_source"],"status"?: Database["public"]['Enums']["doc_status"],"supplier_id"?: string | null,"wait_reason"?: string | null
                  }
                  Update: {
                    "attempts"?: number,"claim_id"?: string | null,"claimed_at"?: string | null,"decided_at"?: string | null,"decided_by"?: string | null,"failed_at"?: string | null,"file_hash"?: string,"file_name"?: string,"file_path"?: string | null,"guest_id"?: string | null,"id"?: string,"mime_type"?: string | null,"next_attempt_at"?: string | null,"outcome_at"?: never,"primary_reason"?: Database["public"]['Enums']["check_code"] | null,"received_at"?: string,"reject_reason"?: string | null,"scope"?: Database["public"]['Enums']["doc_scope"],"size_bytes"?: number | null,"source"?: Database["public"]['Enums']["doc_source"],"status"?: Database["public"]['Enums']["doc_status"],"supplier_id"?: string | null,"wait_reason"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "documents_decided_by_fkey"
      columns: ["decided_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["user_id"]
    },{
      foreignKeyName: "documents_supplier_id_fkey"
      columns: ["supplier_id"]
isOneToOne: false
      referencedRelation: "suppliers"
      referencedColumns: ["id"]
    }
                  ]
                },"events": {
                  Row: {
                    "actor_id": string | null,"actor_label": string,"created_at": string,"document_id": string,"from_status": Database["public"]['Enums']["doc_status"] | null,"id": number,"message": string | null,"to_status": Database["public"]['Enums']["doc_status"]
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_id"?: string | null,"actor_label": string,"created_at"?: string,"document_id": string,"from_status"?: Database["public"]['Enums']["doc_status"] | null,"id"?: never,"message"?: string | null,"to_status": Database["public"]['Enums']["doc_status"]
                  }
                  Update: {
                    "actor_id"?: string | null,"actor_label"?: string,"created_at"?: string,"document_id"?: string,"from_status"?: Database["public"]['Enums']["doc_status"] | null,"id"?: never,"message"?: string | null,"to_status"?: Database["public"]['Enums']["doc_status"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "events_document_id_fkey"
      columns: ["document_id"]
isOneToOne: false
      referencedRelation: "document_rows"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "events_document_id_fkey"
      columns: ["document_id"]
isOneToOne: false
      referencedRelation: "documents"
      referencedColumns: ["id"]
    }
                  ]
                },"extractions": {
                  Row: {
                    "created_at": string,"document_id": string | null,"duration_ms": number | null,"id": string,"input_tokens": number | null,"model": string,"outcome": string,"output_tokens": number | null,"response": Json | null,"scope": Database["public"]['Enums']["doc_scope"]
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"document_id"?: string | null,"duration_ms"?: number | null,"id"?: string,"input_tokens"?: number | null,"model": string,"outcome"?: string,"output_tokens"?: number | null,"response"?: Json | null,"scope": Database["public"]['Enums']["doc_scope"]
                  }
                  Update: {
                    "created_at"?: string,"document_id"?: string | null,"duration_ms"?: number | null,"id"?: string,"input_tokens"?: number | null,"model"?: string,"outcome"?: string,"output_tokens"?: number | null,"response"?: Json | null,"scope"?: Database["public"]['Enums']["doc_scope"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "extractions_document_id_fkey"
      columns: ["document_id"]
isOneToOne: false
      referencedRelation: "document_rows"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "extractions_document_id_fkey"
      columns: ["document_id"]
isOneToOne: false
      referencedRelation: "documents"
      referencedColumns: ["id"]
    }
                  ]
                },"invoices": {
                  Row: {
                    "bank_account": string | null,"currency": string | null,"document_id": string,"due_date": string | null,"invoice_number": string | null,"issue_date": string | null,"quotes": NonNullable<Json>,"subtotal": number | null,"supplier_name": string | null,"supplier_tax_id": string | null,"tax": number | null,"total": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "bank_account"?: string | null,"currency"?: string | null,"document_id": string,"due_date"?: string | null,"invoice_number"?: string | null,"issue_date"?: string | null,"quotes"?: NonNullable<Json>,"subtotal"?: number | null,"supplier_name"?: string | null,"supplier_tax_id"?: string | null,"tax"?: number | null,"total"?: number | null
                  }
                  Update: {
                    "bank_account"?: string | null,"currency"?: string | null,"document_id"?: string,"due_date"?: string | null,"invoice_number"?: string | null,"issue_date"?: string | null,"quotes"?: NonNullable<Json>,"subtotal"?: number | null,"supplier_name"?: string | null,"supplier_tax_id"?: string | null,"tax"?: number | null,"total"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "invoices_document_id_fkey"
      columns: ["document_id"]
isOneToOne: true
      referencedRelation: "document_rows"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invoices_document_id_fkey"
      columns: ["document_id"]
isOneToOne: true
      referencedRelation: "documents"
      referencedColumns: ["id"]
    }
                  ]
                },"line_items": {
                  Row: {
                    "amount": number,"description": string,"document_id": string,"id": number,"position": number,"quantity": number,"unit_price": number
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"description": string,"document_id": string,"id"?: never,"position": number,"quantity": number,"unit_price": number
                  }
                  Update: {
                    "amount"?: number,"description"?: string,"document_id"?: string,"id"?: never,"position"?: number,"quantity"?: number,"unit_price"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "line_items_document_id_fkey"
      columns: ["document_id"]
isOneToOne: false
      referencedRelation: "invoices"
      referencedColumns: ["document_id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "created_at": string,"role": Database["public"]['Enums']["user_role"],"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"role"?: Database["public"]['Enums']["user_role"],"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"role"?: Database["public"]['Enums']["user_role"],"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"suppliers": {
                  Row: {
                    "bank_hash": string | null,"bank_last4": string | null,"created_at": string,"id": string,"name": string,"scope": Database["public"]['Enums']["doc_scope"],"tax_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "bank_hash"?: string | null,"bank_last4"?: string | null,"created_at"?: string,"id"?: string,"name": string,"scope": Database["public"]['Enums']["doc_scope"],"tax_id"?: string | null
                  }
                  Update: {
                    "bank_hash"?: string | null,"bank_last4"?: string | null,"created_at"?: string,"id"?: string,"name"?: string,"scope"?: Database["public"]['Enums']["doc_scope"],"tax_id"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"uploads": {
                  Row: {
                    "created_at": string,"file_name": string,"file_path": string,"id": string,"mime_type": string,"scope": Database["public"]['Enums']["doc_scope"],"size_bytes": number,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"file_name": string,"file_path": string,"id"?: string,"mime_type": string,"scope": Database["public"]['Enums']["doc_scope"],"size_bytes": number,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"file_name"?: string,"file_path"?: string,"id"?: string,"mime_type"?: string,"scope"?: Database["public"]['Enums']["doc_scope"],"size_bytes"?: number,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                }
          }
          Views: {
            "document_rows": {
                  Row: {
                    "age_seconds": number | null,"currency": string | null,"decided_at": string | null,"decision_seconds": number | null,"file_name": string,"id": string,"invoice_number": string | null,"is_bank_change": boolean,"issue_date": string | null,"next_attempt_at": string | null,"outcome_at": string | null,"outcome_day": string | null,"primary_reason": Database["public"]['Enums']["check_code"] | null,"reason_message": string | null,"received_at": string,"reject_reason": string | null,"scope": Database["public"]['Enums']["doc_scope"],"source": Database["public"]['Enums']["doc_source"],"status": Database["public"]['Enums']["doc_status"],"supplier_name": string | null,"total": number | null
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                }
          }
          Functions: {
            "ai_usage":
{ Args: { "p_scope": Database["public"]['Enums']["doc_scope"] }; Returns: {
              "daily_limit": number,"used": number
            }[]
                           },
"app_timezone":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"claim_document":
{ Args: { "p_id"?: string,"p_scope": Database["public"]['Enums']["doc_scope"] }; Returns: {
              "attempt": number,"claim_id": string,"file_hash": string,"file_name": string,"file_path": string,"id": string,"mime_type": string
            }[]
                           },
"complete_upload":
{ Args: { "p_hash": string,"p_upload": string }; Returns: {
              "document_id": string,"failed_document_id": string
            }[]
                           },
"fail_document":
{ Args: { "p_claim": string,"p_id": string,"p_message": string }; Returns: boolean
                           },
"finish_document":
{ Args: { "p_claim": string,"p_facts": Json,"p_id": string,"p_result": Json }; Returns: string
                           },
"invoice_facts":
{ Args: { "p_currency": string,"p_id": string,"p_issue_date": string,"p_number": string,"p_supplier": string,"p_tax_id": string,"p_total": number }; Returns: Json
                           },
"keep_alive":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"overview_per_day":
{ Args: { "p_days": number,"p_scope": Database["public"]['Enums']["doc_scope"] }; Returns: {
              "auto_approved": number,"day": string,"failed": number,"rejected": number,"reviewed": number
            }[]
                           },
"overview_period":
{ Args: { "p_days": number,"p_scope": Database["public"]['Enums']["doc_scope"] }; Returns: {
              "has_previous": boolean,"median_seconds": number,"no_touch": number,"previous_processed": number,"processed": number
            }[]
                           },
"overview_reasons":
{ Args: { "p_scope": Database["public"]['Enums']["doc_scope"] }; Returns: {
              "documents": number,"reason": Database["public"]['Enums']["check_code"]
            }[]
                           },
"overview_waiting":
{ Args: { "p_scope": Database["public"]['Enums']["doc_scope"] }; Returns: {
              "oldest_age_seconds": number,"waiting": number
            }[]
                           },
"period_start":
{ Args: { "p_days": number,"p_scope": Database["public"]['Enums']["doc_scope"] }; Returns: string
                           },
"queue_counts":
{ Args: { "p_day"?: string,"p_days"?: number,"p_decided_only"?: boolean,"p_reason"?: Database["public"]['Enums']["check_code"],"p_scope": Database["public"]['Enums']["doc_scope"],"p_search"?: string }; Returns: {
              "all_documents": number,"approved": number,"auto_approved": number,"failed": number,"rejected": number,"review": number
            }[]
                           },
"queue_documents":
{ Args: { "p_day"?: string,"p_days"?: number,"p_decided_only"?: boolean,"p_reason"?: Database["public"]['Enums']["check_code"],"p_scope": Database["public"]['Enums']["doc_scope"],"p_search"?: string }; Returns: {
              "age_seconds": number | null,
"currency": string | null,
"decided_at": string | null,
"decision_seconds": number | null,
"file_name": string,
"id": string,
"invoice_number": string | null,
"is_bank_change": boolean,
"issue_date": string | null,
"next_attempt_at": string | null,
"outcome_at": string | null,
"outcome_day": string | null,
"primary_reason": Database["public"]['Enums']["check_code"] | null,
"reason_message": string | null,
"received_at": string,
"reject_reason": string | null,
"scope": Database["public"]['Enums']["doc_scope"],
"source": Database["public"]['Enums']["doc_source"],
"status": Database["public"]['Enums']["doc_status"],
"supplier_name": string | null,
"total": number | null
            }[]
                          SetofOptions: {
        from: "*"
        to: "document_rows"
        isOneToOne: false
        isSetofReturn: true
      } },
"release_document":
{ Args: { "p_claim": string,"p_counts": boolean,"p_id": string,"p_reason": string,"p_until": string }; Returns: Database["public"]['Enums']["doc_status"]
                           },
"reserve_ai_call":
{ Args: { "p_claim": string,"p_daily_limit"?: number,"p_id": string,"p_minute_limit"?: number,"p_model": string }; Returns: {
              "request_id": string,"wait_reason": string,"wait_until": string
            }[]
                           },
"retry_document":
{ Args: { "p_id": string }; Returns: boolean
                           },
"scope_now":
{ Args: { "p_scope": Database["public"]['Enums']["doc_scope"] }; Returns: string
                           }
          }
          Enums: {
            "check_code": "bank_changed"|"duplicate"|"not_invoice"|"sum_mismatch"|"possible_duplicate"|"missing_field"|"quote_not_found"|"bad_date"|"high_amount"|"new_supplier"|"no_text_layer","check_result": "pass"|"fail"|"skipped","doc_scope": "sample"|"live"|"guest"|"benchmark"|"test","doc_source": "upload"|"email","doc_status": "received"|"extracting"|"needs_review"|"auto_approved"|"approved"|"rejected"|"failed","user_role": "owner"|"guest"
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
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            "check_code": ["bank_changed", "duplicate", "not_invoice", "sum_mismatch", "possible_duplicate", "missing_field", "quote_not_found", "bad_date", "high_amount", "new_supplier", "no_text_layer"],"check_result": ["pass", "fail", "skipped"],"doc_scope": ["sample", "live", "guest", "benchmark", "test"],"doc_source": ["upload", "email"],"doc_status": ["received", "extracting", "needs_review", "auto_approved", "approved", "rejected", "failed"],"user_role": ["owner", "guest"]
          }
        }
} as const
