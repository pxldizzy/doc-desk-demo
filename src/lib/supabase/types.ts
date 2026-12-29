
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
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
                },"benchmark_fields": {
                  Row: {
                    "correct": boolean,"document_id": string,"expected": string | null,"field": string,"found": string | null,"run_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "correct": boolean,"document_id": string,"expected"?: string | null,"field": string,"found"?: string | null,"run_id": string
                  }
                  Update: {
                    "correct"?: boolean,"document_id"?: string,"expected"?: string | null,"field"?: string,"found"?: string | null,"run_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "benchmark_fields_run_id_document_id_fkey"
      columns: ["run_id","document_id"]
isOneToOne: false
      referencedRelation: "benchmark_documents"
      referencedColumns: ["run_id","document_id"]
    },{
      foreignKeyName: "benchmark_fields_run_id_document_id_fkey"
      columns: ["run_id","document_id"]
isOneToOne: false
      referencedRelation: "benchmark_results"
      referencedColumns: ["run_id","document_id"]
    }
                  ]
                },"benchmark_results": {
                  Row: {
                    "answered": boolean,"document_id": string,"expected_reason": Database["public"]['Enums']["check_code"] | null,"kind": string,"new_supplier": boolean,"position": number,"reason_found": boolean,"run_id": string,"trap": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "answered": boolean,"document_id": string,"expected_reason"?: Database["public"]['Enums']["check_code"] | null,"kind": string,"new_supplier"?: boolean,"position": number,"reason_found": boolean,"run_id": string,"trap"?: string | null
                  }
                  Update: {
                    "answered"?: boolean,"document_id"?: string,"expected_reason"?: Database["public"]['Enums']["check_code"] | null,"kind"?: string,"new_supplier"?: boolean,"position"?: number,"reason_found"?: boolean,"run_id"?: string,"trap"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "benchmark_results_document_id_fkey"
      columns: ["document_id"]
isOneToOne: false
      referencedRelation: "document_rows"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "benchmark_results_document_id_fkey"
      columns: ["document_id"]
isOneToOne: false
      referencedRelation: "documents"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "benchmark_results_run_id_fkey"
      columns: ["run_id"]
isOneToOne: false
      referencedRelation: "benchmark_runs"
      referencedColumns: ["id"]
    }
                  ]
                },"benchmark_runs": {
                  Row: {
                    "checked_as_of": string,"fingerprint": string,"id": string,"measured_on": string,"model": string,"part": string,"round": number
                  }
                  ComputedFields: never
                  Insert: {
                    "checked_as_of": string,"fingerprint": string,"id"?: string,"measured_on": string,"model": string,"part": string,"round"?: number
                  }
                  Update: {
                    "checked_as_of"?: string,"fingerprint"?: string,"id"?: string,"measured_on"?: string,"model"?: string,"part"?: string,"round"?: number
                  }
                  Relationships: [
                    
                  ]
                },"benchmark_times": {
                  Row: {
                    "hands_on_seconds": number | null,"interrupted": boolean,"invoice": number,"kind": string,"method": string,"mistakes": number | null,"part": string,"seconds": number
                  }
                  ComputedFields: never
                  Insert: {
                    "hands_on_seconds"?: number | null,"interrupted"?: boolean,"invoice": number,"kind": string,"method": string,"mistakes"?: number | null,"part"?: string,"seconds": number
                  }
                  Update: {
                    "hands_on_seconds"?: number | null,"interrupted"?: boolean,"invoice"?: number,"kind"?: string,"method"?: string,"mistakes"?: number | null,"part"?: string,"seconds"?: number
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
                    "attempts": number,"claim_id": string | null,"claimed_at": string | null,"decided_at": string | null,"decided_by": string | null,"failed_at": string | null,"file_hash": string,"file_name": string,"file_path": string | null,"guest_id": string | null,"id": string,"mime_type": string | null,"next_attempt_at": string | null,"outcome_at": string | null,"primary_reason": Database["public"]['Enums']["check_code"] | null,"received_at": string,"recorded_on": string | null,"reject_reason": string | null,"scope": Database["public"]['Enums']["doc_scope"],"shared_file": string | null,"size_bytes": number | null,"source": Database["public"]['Enums']["doc_source"],"status": Database["public"]['Enums']["doc_status"],"supplier_id": string | null,"version": number,"wait_reason": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "attempts"?: number,"claim_id"?: string | null,"claimed_at"?: string | null,"decided_at"?: string | null,"decided_by"?: string | null,"failed_at"?: string | null,"file_hash": string,"file_name": string,"file_path"?: string | null,"guest_id"?: string | null,"id"?: string,"mime_type"?: string | null,"next_attempt_at"?: string | null,"outcome_at"?: never,"primary_reason"?: Database["public"]['Enums']["check_code"] | null,"received_at"?: string,"recorded_on"?: string | null,"reject_reason"?: string | null,"scope": Database["public"]['Enums']["doc_scope"],"shared_file"?: string | null,"size_bytes"?: number | null,"source": Database["public"]['Enums']["doc_source"],"status"?: Database["public"]['Enums']["doc_status"],"supplier_id"?: string | null,"version"?: number,"wait_reason"?: string | null
                  }
                  Update: {
                    "attempts"?: number,"claim_id"?: string | null,"claimed_at"?: string | null,"decided_at"?: string | null,"decided_by"?: string | null,"failed_at"?: string | null,"file_hash"?: string,"file_name"?: string,"file_path"?: string | null,"guest_id"?: string | null,"id"?: string,"mime_type"?: string | null,"next_attempt_at"?: string | null,"outcome_at"?: never,"primary_reason"?: Database["public"]['Enums']["check_code"] | null,"received_at"?: string,"recorded_on"?: string | null,"reject_reason"?: string | null,"scope"?: Database["public"]['Enums']["doc_scope"],"shared_file"?: string | null,"size_bytes"?: number | null,"source"?: Database["public"]['Enums']["doc_source"],"status"?: Database["public"]['Enums']["doc_status"],"supplier_id"?: string | null,"version"?: number,"wait_reason"?: string | null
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
                    "actor_id": string | null,"actor_label": string,"created_at": string,"details": Json | null,"document_id": string,"from_status": Database["public"]['Enums']["doc_status"] | null,"id": number,"message": string | null,"to_status": Database["public"]['Enums']["doc_status"]
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_id"?: string | null,"actor_label": string,"created_at"?: string,"details"?: Json | null,"document_id": string,"from_status"?: Database["public"]['Enums']["doc_status"] | null,"id"?: never,"message"?: string | null,"to_status": Database["public"]['Enums']["doc_status"]
                  }
                  Update: {
                    "actor_id"?: string | null,"actor_label"?: string,"created_at"?: string,"details"?: Json | null,"document_id"?: string,"from_status"?: Database["public"]['Enums']["doc_status"] | null,"id"?: never,"message"?: string | null,"to_status"?: Database["public"]['Enums']["doc_status"]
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
                },"field_edits": {
                  Row: {
                    "actor_id": string | null,"actor_label": string,"created_at": string,"document_id": string,"field": string,"id": number,"line": number | null,"new_value": string | null,"old_value": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_id"?: string | null,"actor_label": string,"created_at"?: string,"document_id": string,"field": string,"id"?: never,"line"?: number | null,"new_value"?: string | null,"old_value"?: string | null
                  }
                  Update: {
                    "actor_id"?: string | null,"actor_label"?: string,"created_at"?: string,"document_id"?: string,"field"?: string,"id"?: never,"line"?: number | null,"new_value"?: string | null,"old_value"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "field_edits_document_id_fkey"
      columns: ["document_id"]
isOneToOne: false
      referencedRelation: "document_rows"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "field_edits_document_id_fkey"
      columns: ["document_id"]
isOneToOne: false
      referencedRelation: "documents"
      referencedColumns: ["id"]
    }
                  ]
                },"guest_starts": {
                  Row: {
                    "address_hash": string,"created_at": string,"id": number
                  }
                  ComputedFields: never
                  Insert: {
                    "address_hash": string,"created_at"?: string,"id"?: never
                  }
                  Update: {
                    "address_hash"?: string,"created_at"?: string,"id"?: never
                  }
                  Relationships: [
                    
                  ]
                },"guests": {
                  Row: {
                    "created_at": string,"expires_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"expires_at"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"expires_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"invoices": {
                  Row: {
                    "ai_values": Json | null,"bank_account": string | null,"currency": string | null,"document_id": string,"due_date": string | null,"invoice_number": string | null,"issue_date": string | null,"quotes": NonNullable<Json>,"subtotal": number | null,"supplier_name": string | null,"supplier_tax_id": string | null,"tax": number | null,"total": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "ai_values"?: Json | null,"bank_account"?: string | null,"currency"?: string | null,"document_id": string,"due_date"?: string | null,"invoice_number"?: string | null,"issue_date"?: string | null,"quotes"?: NonNullable<Json>,"subtotal"?: number | null,"supplier_name"?: string | null,"supplier_tax_id"?: string | null,"tax"?: number | null,"total"?: number | null
                  }
                  Update: {
                    "ai_values"?: Json | null,"bank_account"?: string | null,"currency"?: string | null,"document_id"?: string,"due_date"?: string | null,"invoice_number"?: string | null,"issue_date"?: string | null,"quotes"?: NonNullable<Json>,"subtotal"?: number | null,"supplier_name"?: string | null,"supplier_tax_id"?: string | null,"tax"?: number | null,"total"?: number | null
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
                },"review_actions": {
                  Row: {
                    "action": string,"created_at": string,"document_id": string,"request_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"created_at"?: string,"document_id": string,"request_id": string
                  }
                  Update: {
                    "action"?: string,"created_at"?: string,"document_id"?: string,"request_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "review_actions_document_id_fkey"
      columns: ["document_id"]
isOneToOne: false
      referencedRelation: "document_rows"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "review_actions_document_id_fkey"
      columns: ["document_id"]
isOneToOne: false
      referencedRelation: "documents"
      referencedColumns: ["id"]
    }
                  ]
                },"supplier_accounts": {
                  Row: {
                    "added_by_document": string | null,"bank_hash": string,"bank_last4": string | null,"created_at": string,"id": string,"supplier_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "added_by_document"?: string | null,"bank_hash": string,"bank_last4"?: string | null,"created_at"?: string,"id"?: string,"supplier_id": string
                  }
                  Update: {
                    "added_by_document"?: string | null,"bank_hash"?: string,"bank_last4"?: string | null,"created_at"?: string,"id"?: string,"supplier_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "supplier_accounts_supplier_id_fkey"
      columns: ["supplier_id"]
isOneToOne: false
      referencedRelation: "suppliers"
      referencedColumns: ["id"]
    }
                  ]
                },"suppliers": {
                  Row: {
                    "added_by_document": string | null,"bank_hash": string | null,"bank_last4": string | null,"created_at": string,"guest_id": string | null,"id": string,"name": string,"scope": Database["public"]['Enums']["doc_scope"],"tax_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "added_by_document"?: string | null,"bank_hash"?: string | null,"bank_last4"?: string | null,"created_at"?: string,"guest_id"?: string | null,"id"?: string,"name": string,"scope": Database["public"]['Enums']["doc_scope"],"tax_id"?: string | null
                  }
                  Update: {
                    "added_by_document"?: string | null,"bank_hash"?: string | null,"bank_last4"?: string | null,"created_at"?: string,"guest_id"?: string | null,"id"?: string,"name"?: string,"scope"?: Database["public"]['Enums']["doc_scope"],"tax_id"?: string | null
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
            "benchmark_documents": {
                  Row: {
                    "answered": boolean,"document_id": string,"expected_reason": Database["public"]['Enums']["check_code"] | null,"file_name": string,"fully_right": boolean | null,"kind": string,"latest": boolean | null,"missed": boolean | null,"new_supplier": boolean,"part": string,"passed": boolean | null,"position": number,"primary_reason": Database["public"]['Enums']["check_code"] | null,"reason_found": boolean,"round": number,"run_id": string,"should_pass": boolean | null,"status": Database["public"]['Enums']["doc_status"],"trap": string | null,"wrong": number
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "benchmark_results_document_id_fkey"
      columns: ["document_id"]
isOneToOne: false
      referencedRelation: "document_rows"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "benchmark_results_document_id_fkey"
      columns: ["document_id"]
isOneToOne: false
      referencedRelation: "documents"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "benchmark_results_run_id_fkey"
      columns: ["run_id"]
isOneToOne: false
      referencedRelation: "benchmark_runs"
      referencedColumns: ["id"]
    }
                  ]
                },"document_rows": {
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
"approve_document":
{ Args: { "p_actor": string,"p_bank_confirmed": boolean,"p_bank_hash": string,"p_bank_last4": string,"p_facts": Json,"p_id": string,"p_invoice": Json,"p_request": string,"p_version": number }; Returns: string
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
"export_documents":
{ Args: { "p_day"?: string,"p_days"?: number,"p_decided_only"?: boolean,"p_reason"?: Database["public"]['Enums']["check_code"],"p_scope": Database["public"]['Enums']["doc_scope"],"p_search"?: string,"p_statuses": (Database["public"]['Enums']["doc_status"])[] }; Returns: {
              "bank_last4": string,"corrected": (string)[],"currency": string,"decided_at": string,"due_date": string,"failed_checks": (Database["public"]['Enums']["check_code"])[],"file_name": string,"id": string,"invoice_number": string,"issue_date": string,"received_at": string,"status": Database["public"]['Enums']["doc_status"],"subtotal": number,"supplier": string,"tax": number,"tax_id": string,"total": number
            }[]
                           },
"facts_for":
{ Args: { "i": Json,"p_id": string }; Returns: Json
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
"open_guest":
{ Args: { "p_user": string }; Returns: undefined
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
"plain_code":
{ Args: { "p_text": string }; Returns: string
                           },
"plain_name":
{ Args: { "p_text": string }; Returns: string
                           },
"quality_fields":
{ Args: { "p_part": string }; Returns: {
              "correct": number,"field": string,"total": number
            }[]
                           },
"quality_history":
{ Args: { "p_part": string }; Returns: {
              "documents": number,"fields_all": number,"fields_right": number,"measured_on": string,"missed": number,"round": number
            }[]
                           },
"quality_mistakes":
{ Args: { "p_part": string }; Returns: {
              "document_id": string,"expected": string,"field": string,"file_name": string,"found": string,"kind": string,"passed": boolean,"position": number
            }[]
                           },
"quality_summary":
{ Args: { "p_part": string }; Returns: {
              "checked_as_of": string,"documents": number,"extra_stops": number,"fields_all": number,"fields_right": number,"fingerprint": string,"fully_right": number,"measured_on": string,"missed": number,"model": string,"new_suppliers": number,"new_suppliers_stopped": number,"passed": number,"scans": number,"scans_stopped": number,"should_pass": number
            }[]
                           },
"quality_time_pairs":
{ Args: { "p_part"?: string }; Returns: {
              "desk_seconds": number,"desk_slower": boolean,"hand_seconds": number,"hands_on_seconds": number,"interrupted": boolean,"invoice": number,"kind": string,"slower_invoices": number
            }[]
                           },
"quality_times":
{ Args: { "p_part"?: string }; Returns: {
              "invoices": number,"median_hands_on": number,"median_seconds": number,"method": string,"mistakes": number
            }[]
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
"refresh_checks":
{ Args: { "p_facts": Json,"p_id": string,"p_invoice": Json,"p_result": Json,"p_version": number }; Returns: string
                           },
"reject_document":
{ Args: { "p_actor": string,"p_id": string,"p_reason": string,"p_request": string,"p_version": number }; Returns: string
                           },
"release_document":
{ Args: { "p_claim": string,"p_counts": boolean,"p_id": string,"p_reason": string,"p_until": string }; Returns: Database["public"]['Enums']["doc_status"]
                           },
"reopen_document":
{ Args: { "p_actor": string,"p_id": string,"p_request": string,"p_version": number }; Returns: string
                           },
"reserve_ai_call":
{ Args: { "p_claim": string,"p_daily_limit"?: number,"p_id": string,"p_minute_limit"?: number,"p_model": string }; Returns: {
              "request_id": string,"wait_reason": string,"wait_until": string
            }[]
                           },
"reserve_guest":
{ Args: { "p_address_hash": string,"p_address_limit"?: number,"p_site_limit"?: number }; Returns: string
                           },
"retry_document":
{ Args: { "p_id": string }; Returns: boolean
                           },
"review_gate":
{ Args: { "p_actor": string,"p_id": string,"p_request": string,"p_version": number,"p_wanted": (Database["public"]['Enums']["doc_status"])[] }; Returns: string
                           },
"save_correction":
{ Args: { "p_actor": string,"p_edits": Json,"p_facts": Json,"p_id": string,"p_invoice": Json,"p_request": string,"p_result": Json,"p_version": number }; Returns: string
                           },
"scope_now":
{ Args: { "p_scope": Database["public"]['Enums']["doc_scope"] }; Returns: string
                           },
"start_guest_sample":
{ Args: { "p_file_hash": string,"p_file_name": string,"p_guest": string,"p_mime_type": string,"p_recorded_on": string,"p_shared_file": string,"p_size": number }; Returns: {
              "claim": string,"document_id": string
            }[]
                           },
"store_checks":
{ Args: { "p_facts": Json,"p_id": string,"p_result": Json }; Returns: boolean
                           },
"waiting_relatives":
{ Args: { "p_id": string }; Returns: string[]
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
  "public": {
          Enums: {
            "check_code": ["bank_changed", "duplicate", "not_invoice", "sum_mismatch", "possible_duplicate", "missing_field", "quote_not_found", "bad_date", "high_amount", "new_supplier", "no_text_layer"],"check_result": ["pass", "fail", "skipped"],"doc_scope": ["sample", "live", "guest", "benchmark", "test"],"doc_source": ["upload", "email"],"doc_status": ["received", "extracting", "needs_review", "auto_approved", "approved", "rejected", "failed"],"user_role": ["owner", "guest"]
          }
        }
} as const
