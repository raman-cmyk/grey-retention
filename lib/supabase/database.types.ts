export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      admin_audit_events: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string
          detail: Json
          id: number
          target: string | null
          tenant_id: string | null
        }
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          detail?: Json
          id?: never
          target?: string | null
          tenant_id?: string | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          detail?: Json
          id?: never
          target?: string | null
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'admin_audit_events_actor_id_fkey'
            columns: ['actor_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'admin_audit_events_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      agent_fallbacks: {
        Row: {
          agent: string
          attempts: number
          campaign_id: string | null
          created_at: string
          dedupe_key: string
          detail: Json
          fallback: string
          id: string
          last_seen_at: string
          occurrences: number
          reason: string
          reason_code: string
          tenant_id: string | null
        }
        Insert: {
          agent: string
          attempts?: number
          campaign_id?: string | null
          created_at?: string
          dedupe_key: string
          detail?: Json
          fallback: string
          id?: string
          last_seen_at?: string
          occurrences?: number
          reason: string
          reason_code: string
          tenant_id?: string | null
        }
        Update: {
          agent?: string
          attempts?: number
          campaign_id?: string | null
          created_at?: string
          dedupe_key?: string
          detail?: Json
          fallback?: string
          id?: string
          last_seen_at?: string
          occurrences?: number
          reason?: string
          reason_code?: string
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'agent_fallbacks_tenant_id_campaign_id_fkey'
            columns: ['tenant_id', 'campaign_id']
            isOneToOne: false
            referencedRelation: 'campaigns'
            referencedColumns: ['tenant_id', 'id']
          },
          {
            foreignKeyName: 'agent_fallbacks_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      agent_memory_rules: {
        Row: {
          applies_to: string[]
          confidence: number
          created_at: string
          evidence: Json
          evidence_count: number
          expires_at: string | null
          id: string
          idempotency_key: string
          industry: string | null
          kind: string
          pinned: boolean
          retired_at: string | null
          retired_by: string | null
          revision: number
          rule: string
          source: string
          status: string
          tenant_id: string | null
          updated_at: string
          why: string
        }
        Insert: {
          applies_to?: string[]
          confidence: number
          created_at?: string
          evidence?: Json
          evidence_count?: number
          expires_at?: string | null
          id?: string
          idempotency_key: string
          industry?: string | null
          kind: string
          pinned?: boolean
          retired_at?: string | null
          retired_by?: string | null
          revision?: number
          rule: string
          source: string
          status?: string
          tenant_id?: string | null
          updated_at?: string
          why?: string
        }
        Update: {
          applies_to?: string[]
          confidence?: number
          created_at?: string
          evidence?: Json
          evidence_count?: number
          expires_at?: string | null
          id?: string
          idempotency_key?: string
          industry?: string | null
          kind?: string
          pinned?: boolean
          retired_at?: string | null
          retired_by?: string | null
          revision?: number
          rule?: string
          source?: string
          status?: string
          tenant_id?: string | null
          updated_at?: string
          why?: string
        }
        Relationships: [
          {
            foreignKeyName: 'agent_memory_rules_retired_by_fkey'
            columns: ['retired_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'agent_memory_rules_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      agent_prompt_active: {
        Row: {
          agent: string
          updated_at: string
          updated_by: string | null
          version_id: string
        }
        Insert: {
          agent: string
          updated_at?: string
          updated_by?: string | null
          version_id: string
        }
        Update: {
          agent?: string
          updated_at?: string
          updated_by?: string | null
          version_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'agent_prompt_active_agent_version_id_fkey'
            columns: ['agent', 'version_id']
            isOneToOne: false
            referencedRelation: 'agent_prompt_versions'
            referencedColumns: ['agent', 'id']
          },
          {
            foreignKeyName: 'agent_prompt_active_updated_by_fkey'
            columns: ['updated_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          }
        ]
      }
      agent_prompt_versions: {
        Row: {
          agent: string
          code_version: string
          created_at: string
          created_by: string | null
          id: string
          instructions: string
          n: number
          note: string | null
          purpose: string | null
        }
        Insert: {
          agent: string
          code_version: string
          created_at?: string
          created_by?: string | null
          id?: string
          instructions: string
          n: number
          note?: string | null
          purpose?: string | null
        }
        Update: {
          agent?: string
          code_version?: string
          created_at?: string
          created_by?: string | null
          id?: string
          instructions?: string
          n?: number
          note?: string | null
          purpose?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'agent_prompt_versions_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          }
        ]
      }
      agent_runs: {
        Row: {
          agent: string
          brand_book_version: number | null
          caller_key: string
          cost_micro: number
          created_at: string
          detail: string | null
          id: string
          model: string | null
          output: Json | null
          prompt_digest: string
          provider: string | null
          rule_ids: string[]
          run_key: string
          tenant_id: string | null
          verdict: string
          version: string
        }
        Insert: {
          agent: string
          brand_book_version?: number | null
          caller_key: string
          cost_micro?: number
          created_at?: string
          detail?: string | null
          id?: string
          model?: string | null
          output?: Json | null
          prompt_digest: string
          provider?: string | null
          rule_ids?: string[]
          run_key: string
          tenant_id?: string | null
          verdict: string
          version: string
        }
        Update: {
          agent?: string
          brand_book_version?: number | null
          caller_key?: string
          cost_micro?: number
          created_at?: string
          detail?: string | null
          id?: string
          model?: string | null
          output?: Json | null
          prompt_digest?: string
          provider?: string | null
          rule_ids?: string[]
          run_key?: string
          tenant_id?: string | null
          verdict?: string
          version?: string
        }
        Relationships: [
          {
            foreignKeyName: 'agent_runs_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      ai_calls: {
        Row: {
          cost_micro_usd: number
          created_at: string
          feature: string
          id: string
          input_revisions: Json
          input_tokens: number
          job_id: string
          output_tokens: number
          prompt_version: string
          provider: string
          status: string
          tenant_id: string
        }
        Insert: {
          cost_micro_usd?: number
          created_at?: string
          feature: string
          id?: string
          input_revisions: Json
          input_tokens: number
          job_id: string
          output_tokens: number
          prompt_version: string
          provider: string
          status: string
          tenant_id: string
        }
        Update: {
          cost_micro_usd?: number
          created_at?: string
          feature?: string
          id?: string
          input_revisions?: Json
          input_tokens?: number
          job_id?: string
          output_tokens?: number
          prompt_version?: string
          provider?: string
          status?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'ai_calls_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'ai_job'
            columns: ['job_id']
            isOneToOne: true
            referencedRelation: 'job_runs'
            referencedColumns: ['id']
          }
        ]
      }
      asset_events: {
        Row: {
          action: string
          actor_id: string | null
          asset_id: string
          created_at: string
          detail: Json
          id: string
          tenant_id: string
        }
        Insert: {
          action: string
          actor_id?: string | null
          asset_id: string
          created_at?: string
          detail: Json
          id?: string
          tenant_id: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          asset_id?: string
          created_at?: string
          detail?: Json
          id?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'asset_events_actor_id_fkey'
            columns: ['actor_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'asset_events_tenant_id_asset_id_fkey'
            columns: ['tenant_id', 'asset_id']
            isOneToOne: false
            referencedRelation: 'assets'
            referencedColumns: ['tenant_id', 'id']
          },
          {
            foreignKeyName: 'asset_events_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      asset_import_items: {
        Row: {
          asset_id: string | null
          error_code: string | null
          filename: string
          id: string
          import_id: string
          status: string
          tenant_id: string
        }
        Insert: {
          asset_id?: string | null
          error_code?: string | null
          filename: string
          id?: string
          import_id: string
          status: string
          tenant_id: string
        }
        Update: {
          asset_id?: string | null
          error_code?: string | null
          filename?: string
          id?: string
          import_id?: string
          status?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'asset_import_items_tenant_id_asset_id_fkey'
            columns: ['tenant_id', 'asset_id']
            isOneToOne: false
            referencedRelation: 'assets'
            referencedColumns: ['tenant_id', 'id']
          },
          {
            foreignKeyName: 'asset_import_items_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'asset_import_items_tenant_id_import_id_fkey'
            columns: ['tenant_id', 'import_id']
            isOneToOne: false
            referencedRelation: 'asset_imports'
            referencedColumns: ['tenant_id', 'id']
          }
        ]
      }
      asset_imports: {
        Row: {
          created_at: string
          created_by: string
          id: string
          idempotency_key: string
          source: string
          state: string
          tenant_id: string
        }
        Insert: {
          created_at?: string
          created_by: string
          id?: string
          idempotency_key: string
          source: string
          state?: string
          tenant_id: string
        }
        Update: {
          created_at?: string
          created_by?: string
          id?: string
          idempotency_key?: string
          source?: string
          state?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'asset_imports_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'asset_imports_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      assets: {
        Row: {
          byte_size: number
          category: string | null
          classification_source: string | null
          confidence: number | null
          created_at: string
          filename: string
          id: string
          media_type: string
          product_id: string | null
          revision: number
          sha256: string
          source: string
          storage_path: string
          synthetic: boolean
          tenant_id: string
          updated_at: string
          uploaded_by: string
          variant_id: string | null
        }
        Insert: {
          byte_size: number
          category?: string | null
          classification_source?: string | null
          confidence?: number | null
          created_at?: string
          filename: string
          id?: string
          media_type: string
          product_id?: string | null
          revision?: number
          sha256: string
          source: string
          storage_path: string
          synthetic?: boolean
          tenant_id: string
          updated_at?: string
          uploaded_by: string
          variant_id?: string | null
        }
        Update: {
          byte_size?: number
          category?: string | null
          classification_source?: string | null
          confidence?: number | null
          created_at?: string
          filename?: string
          id?: string
          media_type?: string
          product_id?: string | null
          revision?: number
          sha256?: string
          source?: string
          storage_path?: string
          synthetic?: boolean
          tenant_id?: string
          updated_at?: string
          uploaded_by?: string
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'assets_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'assets_tenant_id_product_id_fkey'
            columns: ['tenant_id', 'product_id']
            isOneToOne: false
            referencedRelation: 'products'
            referencedColumns: ['tenant_id', 'id']
          },
          {
            foreignKeyName: 'assets_tenant_id_variant_id_fkey'
            columns: ['tenant_id', 'variant_id']
            isOneToOne: false
            referencedRelation: 'product_variants'
            referencedColumns: ['tenant_id', 'id']
          },
          {
            foreignKeyName: 'assets_uploaded_by_fkey'
            columns: ['uploaded_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          }
        ]
      }
      assignment_requests: {
        Row: {
          campaign_id: string
          created_at: string
          id: string
          requested_by: string
          state: string
          tenant_id: string
        }
        Insert: {
          campaign_id: string
          created_at?: string
          id?: string
          requested_by: string
          state?: string
          tenant_id: string
        }
        Update: {
          campaign_id?: string
          created_at?: string
          id?: string
          requested_by?: string
          state?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'assignment_requests_requested_by_fkey'
            columns: ['requested_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'assignment_requests_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'request_campaign_tenant'
            columns: ['tenant_id', 'campaign_id']
            isOneToOne: false
            referencedRelation: 'campaigns'
            referencedColumns: ['tenant_id', 'id']
          }
        ]
      }
      audiences: {
        Row: {
          account_id: string
          canonical_key: string
          created_at: string
          excluded_provider_ids: string[]
          id: string
          label: string
          provider_id: string
          synthetic: boolean
          tenant_id: string
        }
        Insert: {
          account_id: string
          canonical_key: string
          created_at?: string
          excluded_provider_ids: string[]
          id?: string
          label: string
          provider_id: string
          synthetic?: boolean
          tenant_id: string
        }
        Update: {
          account_id?: string
          canonical_key?: string
          created_at?: string
          excluded_provider_ids?: string[]
          id?: string
          label?: string
          provider_id?: string
          synthetic?: boolean
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'audiences_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      autopilot_streaks: {
        Row: {
          consecutive_sends: number
          generation: number
          last_rejection_at: string | null
          tenant_id: string
          updated_at: string
        }
        Insert: {
          consecutive_sends?: number
          generation?: number
          last_rejection_at?: string | null
          tenant_id: string
          updated_at?: string
        }
        Update: {
          consecutive_sends?: number
          generation?: number
          last_rejection_at?: string | null
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'autopilot_streaks_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: true
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      block_variants: {
        Row: {
          created_at: string
          evidence: number
          family: string
          fingerprint: string
          id: string
          key: string
          layout: string
          model: string | null
          pass: string
          purpose: string
          source: string
          spec: Json
          styles: string[]
          updated_at: string
        }
        Insert: {
          created_at?: string
          evidence?: number
          family: string
          fingerprint: string
          id?: string
          key: string
          layout: string
          model?: string | null
          pass: string
          purpose: string
          source: string
          spec: Json
          styles?: string[]
          updated_at?: string
        }
        Update: {
          created_at?: string
          evidence?: number
          family?: string
          fingerprint?: string
          id?: string
          key?: string
          layout?: string
          model?: string | null
          pass?: string
          purpose?: string
          source?: string
          spec?: Json
          styles?: string[]
          updated_at?: string
        }
        Relationships: []
      }
      brand_book_corrections: {
        Row: {
          action: string
          created_at: string
          created_by: string | null
          id: string
          original: string | null
          replaced: boolean
          section: string
          tenant_id: string
          value: string | null
          withdrawn_at: string | null
        }
        Insert: {
          action: string
          created_at?: string
          created_by?: string | null
          id?: string
          original?: string | null
          replaced?: boolean
          section: string
          tenant_id: string
          value?: string | null
          withdrawn_at?: string | null
        }
        Update: {
          action?: string
          created_at?: string
          created_by?: string | null
          id?: string
          original?: string | null
          replaced?: boolean
          section?: string
          tenant_id?: string
          value?: string | null
          withdrawn_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'brand_book_corrections_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'brand_book_corrections_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      brand_books: {
        Row: {
          content: Json
          created_at: string
          tenant_id: string
          version: number
          written_by: string
        }
        Insert: {
          content: Json
          created_at?: string
          tenant_id: string
          version: number
          written_by: string
        }
        Update: {
          content?: Json
          created_at?: string
          tenant_id?: string
          version?: number
          written_by?: string
        }
        Relationships: [
          {
            foreignKeyName: 'brand_books_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      brand_design_preferences: {
        Row: {
          photos: string
          revision: number
          style: string
          tenant_id: string
          text_emails: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          photos?: string
          revision?: number
          style?: string
          tenant_id: string
          text_emails?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          photos?: string
          revision?: number
          style?: string
          tenant_id?: string
          text_emails?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'brand_design_preferences_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: true
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'brand_design_preferences_updated_by_fkey'
            columns: ['updated_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          }
        ]
      }
      brand_email_examples: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          reason: string
          ref: string
          sent_at: string | null
          source: string
          subject: string | null
          tenant_id: string
          updated_at: string
          verdict: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          reason?: string
          ref: string
          sent_at?: string | null
          source: string
          subject?: string | null
          tenant_id: string
          updated_at?: string
          verdict: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          reason?: string
          ref?: string
          sent_at?: string | null
          source?: string
          subject?: string | null
          tenant_id?: string
          updated_at?: string
          verdict?: string
        }
        Relationships: [
          {
            foreignKeyName: 'brand_email_examples_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'brand_email_examples_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      brand_events: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string
          id: string
          revision: number
          tenant_id: string
        }
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          id?: string
          revision: number
          tenant_id: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          id?: string
          revision?: number
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'brand_events_actor_id_fkey'
            columns: ['actor_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'brand_events_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      brand_findings: {
        Row: {
          confidence: number
          created_at: string
          evidence: Json
          id: string
          model: string | null
          pass: string
          run_id: string
          source: string
          statement: string
          superseded_at: string | null
          tenant_id: string
          topic: string
          value: Json
        }
        Insert: {
          confidence: number
          created_at?: string
          evidence: Json
          id?: string
          model?: string | null
          pass: string
          run_id: string
          source: string
          statement: string
          superseded_at?: string | null
          tenant_id: string
          topic: string
          value?: Json
        }
        Update: {
          confidence?: number
          created_at?: string
          evidence?: Json
          id?: string
          model?: string | null
          pass?: string
          run_id?: string
          source?: string
          statement?: string
          superseded_at?: string | null
          tenant_id?: string
          topic?: string
          value?: Json
        }
        Relationships: [
          {
            foreignKeyName: 'brand_findings_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'brand_findings_tenant_id_run_id_fkey'
            columns: ['tenant_id', 'run_id']
            isOneToOne: false
            referencedRelation: 'job_runs'
            referencedColumns: ['tenant_id', 'id']
          }
        ]
      }
      brand_fonts: {
        Row: {
          domain: string
          fonts: Json
          read_at: string
          run_id: string
          tenant_id: string
        }
        Insert: {
          domain: string
          fonts: Json
          read_at?: string
          run_id: string
          tenant_id: string
        }
        Update: {
          domain?: string
          fonts?: Json
          read_at?: string
          run_id?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'brand_fonts_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: true
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'brand_fonts_tenant_id_run_id_fkey'
            columns: ['tenant_id', 'run_id']
            isOneToOne: false
            referencedRelation: 'job_runs'
            referencedColumns: ['tenant_id', 'id']
          }
        ]
      }
      brand_guideline_files: {
        Row: {
          bytes: number
          created_at: string
          created_by: string | null
          id: string
          name: string
          pages: number
          path: string
          sha256: string
          tenant_id: string
        }
        Insert: {
          bytes: number
          created_at?: string
          created_by?: string | null
          id: string
          name: string
          pages: number
          path: string
          sha256: string
          tenant_id: string
        }
        Update: {
          bytes?: number
          created_at?: string
          created_by?: string | null
          id?: string
          name?: string
          pages?: number
          path?: string
          sha256?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'brand_guideline_files_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'brand_guideline_files_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      brand_kits: {
        Row: {
          approved_by: string | null
          colors: string[]
          fonts: string[]
          revision: number
          source_text: string
          synthetic: boolean
          tenant_id: string
          updated_at: string
        }
        Insert: {
          approved_by?: string | null
          colors?: string[]
          fonts?: string[]
          revision?: number
          source_text?: string
          synthetic?: boolean
          tenant_id: string
          updated_at?: string
        }
        Update: {
          approved_by?: string | null
          colors?: string[]
          fonts?: string[]
          revision?: number
          source_text?: string
          synthetic?: boolean
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'brand_kits_approved_by_fkey'
            columns: ['approved_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'brand_kits_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: true
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      brand_logos: {
        Row: {
          domain: string
          on_dark: string | null
          on_light: string | null
          read_at: string
          run_id: string
          tenant_id: string
        }
        Insert: {
          domain: string
          on_dark?: string | null
          on_light?: string | null
          read_at?: string
          run_id: string
          tenant_id: string
        }
        Update: {
          domain?: string
          on_dark?: string | null
          on_light?: string | null
          read_at?: string
          run_id?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'brand_logos_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: true
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'brand_logos_tenant_id_run_id_fkey'
            columns: ['tenant_id', 'run_id']
            isOneToOne: false
            referencedRelation: 'job_runs'
            referencedColumns: ['tenant_id', 'id']
          }
        ]
      }
      brand_never_words: {
        Row: {
          instead: Json
          kept: number
          phrase: string
          read_at: string
          removed: number
          run_id: string
          state: string
          tenant_id: string
        }
        Insert: {
          instead?: Json
          kept: number
          phrase: string
          read_at?: string
          removed: number
          run_id: string
          state: string
          tenant_id: string
        }
        Update: {
          instead?: Json
          kept?: number
          phrase?: string
          read_at?: string
          removed?: number
          run_id?: string
          state?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'brand_never_words_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'brand_never_words_tenant_id_run_id_fkey'
            columns: ['tenant_id', 'run_id']
            isOneToOne: false
            referencedRelation: 'job_runs'
            referencedColumns: ['tenant_id', 'id']
          }
        ]
      }
      brand_offers: {
        Row: {
          gross_margin_percent: number | null
          margin_floor_percent: number | null
          max_discount_percent: number
          revision: number
          tenant_id: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          gross_margin_percent?: number | null
          margin_floor_percent?: number | null
          max_discount_percent: number
          revision?: number
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          gross_margin_percent?: number | null
          margin_floor_percent?: number | null
          max_discount_percent?: number
          revision?: number
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'brand_offers_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: true
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'brand_offers_updated_by_fkey'
            columns: ['updated_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          }
        ]
      }
      brand_photo_sets: {
        Row: {
          domain: string
          kept_at: string
          run_id: string
          tenant_id: string
        }
        Insert: {
          domain: string
          kept_at?: string
          run_id: string
          tenant_id: string
        }
        Update: {
          domain?: string
          kept_at?: string
          run_id?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'brand_photo_sets_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: true
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'brand_photo_sets_tenant_id_run_id_fkey'
            columns: ['tenant_id', 'run_id']
            isOneToOne: false
            referencedRelation: 'job_runs'
            referencedColumns: ['tenant_id', 'id']
          }
        ]
      }
      brand_photos: {
        Row: {
          alt: string | null
          created_at: string
          id: string
          kind: string
          page: string
          position: number
          run_id: string
          source: string
          tenant_id: string
          url: string
        }
        Insert: {
          alt?: string | null
          created_at?: string
          id?: string
          kind: string
          page: string
          position: number
          run_id: string
          source: string
          tenant_id: string
          url: string
        }
        Update: {
          alt?: string | null
          created_at?: string
          id?: string
          kind?: string
          page?: string
          position?: number
          run_id?: string
          source?: string
          tenant_id?: string
          url?: string
        }
        Relationships: [
          {
            foreignKeyName: 'brand_photos_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'brand_photos_tenant_id_run_id_fkey'
            columns: ['tenant_id', 'run_id']
            isOneToOne: false
            referencedRelation: 'job_runs'
            referencedColumns: ['tenant_id', 'id']
          }
        ]
      }
      brand_profile_sections: {
        Row: {
          content: Json
          edited_at: string | null
          edited_by: string | null
          generated_at: string | null
          locked: string[]
          revision: number
          section: string
          source: string
          tenant_id: string
          updated_at: string
        }
        Insert: {
          content?: Json
          edited_at?: string | null
          edited_by?: string | null
          generated_at?: string | null
          locked?: string[]
          revision?: number
          section: string
          source: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          content?: Json
          edited_at?: string | null
          edited_by?: string | null
          generated_at?: string | null
          locked?: string[]
          revision?: number
          section?: string
          source?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'brand_profile_sections_edited_by_fkey'
            columns: ['edited_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'brand_profile_sections_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      brand_profiles: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          approved_revision: number | null
          brand_name: string
          corrections: Json
          created_at: string
          domain: string
          positioning: string
          prohibitions: string
          revision: number
          synthetic: boolean
          tenant_id: string
          updated_at: string
          voice: string
        }
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          approved_revision?: number | null
          brand_name: string
          corrections?: Json
          created_at?: string
          domain?: string
          positioning?: string
          prohibitions?: string
          revision?: number
          synthetic?: boolean
          tenant_id: string
          updated_at?: string
          voice?: string
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          approved_revision?: number | null
          brand_name?: string
          corrections?: Json
          created_at?: string
          domain?: string
          positioning?: string
          prohibitions?: string
          revision?: number
          synthetic?: boolean
          tenant_id?: string
          updated_at?: string
          voice?: string
        }
        Relationships: [
          {
            foreignKeyName: 'brand_profiles_approved_by_fkey'
            columns: ['approved_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'brand_profiles_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: true
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      brand_tokens: {
        Row: {
          domain: string
          read_at: string
          run_id: string
          tenant_id: string
          tokens: Json
        }
        Insert: {
          domain: string
          read_at?: string
          run_id: string
          tenant_id: string
          tokens: Json
        }
        Update: {
          domain?: string
          read_at?: string
          run_id?: string
          tenant_id?: string
          tokens?: Json
        }
        Relationships: [
          {
            foreignKeyName: 'brand_tokens_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: true
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'brand_tokens_tenant_id_run_id_fkey'
            columns: ['tenant_id', 'run_id']
            isOneToOne: false
            referencedRelation: 'job_runs'
            referencedColumns: ['tenant_id', 'id']
          }
        ]
      }
      brand_versions: {
        Row: {
          created_at: string
          id: string
          recorded_by: string | null
          revision: number
          snapshot: Json
          tenant_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          recorded_by?: string | null
          revision: number
          snapshot: Json
          tenant_id: string
        }
        Update: {
          created_at?: string
          id?: string
          recorded_by?: string | null
          revision?: number
          snapshot?: Json
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'brand_versions_recorded_by_fkey'
            columns: ['recorded_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'brand_versions_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      brand_voice_samples: {
        Row: {
          message_id: string
          read_at: string
          run_id: string
          sent_at: string | null
          tenant_id: string
          text: string
          weight: number
          words: number
        }
        Insert: {
          message_id: string
          read_at?: string
          run_id: string
          sent_at?: string | null
          tenant_id: string
          text: string
          weight: number
          words: number
        }
        Update: {
          message_id?: string
          read_at?: string
          run_id?: string
          sent_at?: string | null
          tenant_id?: string
          text?: string
          weight?: number
          words?: number
        }
        Relationships: [
          {
            foreignKeyName: 'brand_voice_samples_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'brand_voice_samples_tenant_id_run_id_fkey'
            columns: ['tenant_id', 'run_id']
            isOneToOne: false
            referencedRelation: 'job_runs'
            referencedColumns: ['tenant_id', 'id']
          }
        ]
      }
      budget_alerts: {
        Row: {
          created_at: string
          cycle_id: string
          tenant_id: string
          window_key: string
        }
        Insert: {
          created_at?: string
          cycle_id: string
          tenant_id: string
          window_key: string
        }
        Update: {
          created_at?: string
          cycle_id?: string
          tenant_id?: string
          window_key?: string
        }
        Relationships: [
          {
            foreignKeyName: 'budget_alerts_cycle_id_fkey'
            columns: ['cycle_id']
            isOneToOne: false
            referencedRelation: 'package_cycles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'budget_alerts_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      calendar_plans: {
        Row: {
          created_at: string
          created_by: string
          id: string
          input_revisions: Json
          lineage: Json
          starts_at: string
          synthetic: boolean
          tenant_id: string
        }
        Insert: {
          created_at?: string
          created_by: string
          id?: string
          input_revisions: Json
          lineage: Json
          starts_at: string
          synthetic?: boolean
          tenant_id: string
        }
        Update: {
          created_at?: string
          created_by?: string
          id?: string
          input_revisions?: Json
          lineage?: Json
          starts_at?: string
          synthetic?: boolean
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'calendar_plans_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'calendar_plans_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      campaign_approvals: {
        Row: {
          actor_id: string
          campaign_id: string
          created_at: string
          id: string
          kind: string
          revision: number
          tenant_id: string
        }
        Insert: {
          actor_id: string
          campaign_id: string
          created_at?: string
          id?: string
          kind: string
          revision: number
          tenant_id: string
        }
        Update: {
          actor_id?: string
          campaign_id?: string
          created_at?: string
          id?: string
          kind?: string
          revision?: number
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'campaign_approvals_actor_id_fkey'
            columns: ['actor_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'campaign_approvals_tenant_id_campaign_id_fkey'
            columns: ['tenant_id', 'campaign_id']
            isOneToOne: false
            referencedRelation: 'campaigns'
            referencedColumns: ['tenant_id', 'id']
          }
        ]
      }
      campaign_comments: {
        Row: {
          actor_id: string
          body: string
          campaign_id: string
          created_at: string
          id: string
          tenant_id: string
        }
        Insert: {
          actor_id: string
          body: string
          campaign_id: string
          created_at?: string
          id?: string
          tenant_id: string
        }
        Update: {
          actor_id?: string
          body?: string
          campaign_id?: string
          created_at?: string
          id?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'campaign_comments_actor_id_fkey'
            columns: ['actor_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'campaign_comments_tenant_id_campaign_id_fkey'
            columns: ['tenant_id', 'campaign_id']
            isOneToOne: false
            referencedRelation: 'campaigns'
            referencedColumns: ['tenant_id', 'id']
          }
        ]
      }
      campaign_content: {
        Row: {
          body: string
          campaign_id: string
          created_at: string
          created_by: string
          cta: string
          id: string
          input_revisions: Json
          preheader: string
          primary_url: string
          revision: number
          subject: string
          subject_options: string[]
          tenant_id: string
          validation_errors: string[]
          validation_state: string
          verified_claims: Json
        }
        Insert: {
          body?: string
          campaign_id: string
          created_at?: string
          created_by: string
          cta?: string
          id?: string
          input_revisions?: Json
          preheader?: string
          primary_url?: string
          revision: number
          subject?: string
          subject_options?: string[]
          tenant_id: string
          validation_errors?: string[]
          validation_state?: string
          verified_claims?: Json
        }
        Update: {
          body?: string
          campaign_id?: string
          created_at?: string
          created_by?: string
          cta?: string
          id?: string
          input_revisions?: Json
          preheader?: string
          primary_url?: string
          revision?: number
          subject?: string
          subject_options?: string[]
          tenant_id?: string
          validation_errors?: string[]
          validation_state?: string
          verified_claims?: Json
        }
        Relationships: [
          {
            foreignKeyName: 'campaign_content_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'campaign_content_tenant_id_campaign_id_fkey'
            columns: ['tenant_id', 'campaign_id']
            isOneToOne: false
            referencedRelation: 'campaigns'
            referencedColumns: ['tenant_id', 'id']
          }
        ]
      }
      campaign_defaults: {
        Row: {
          dont_send_to: string[]
          featured_product_id: string | null
          footer_source: string
          include_footer: boolean
          primary_link: string
          revision: number
          send_to: string[]
          sender_name: string
          tenant_id: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          dont_send_to?: string[]
          featured_product_id?: string | null
          footer_source?: string
          include_footer?: boolean
          primary_link?: string
          revision?: number
          send_to?: string[]
          sender_name?: string
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          dont_send_to?: string[]
          featured_product_id?: string | null
          footer_source?: string
          include_footer?: boolean
          primary_link?: string
          revision?: number
          send_to?: string[]
          sender_name?: string
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'campaign_defaults_tenant_id_featured_product_id_fkey'
            columns: ['tenant_id', 'featured_product_id']
            isOneToOne: false
            referencedRelation: 'products'
            referencedColumns: ['tenant_id', 'id']
          },
          {
            foreignKeyName: 'campaign_defaults_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: true
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'campaign_defaults_updated_by_fkey'
            columns: ['updated_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          }
        ]
      }
      campaign_events: {
        Row: {
          action: string
          actor_id: string
          campaign_id: string
          created_at: string
          detail: Json
          id: string
          tenant_id: string
        }
        Insert: {
          action: string
          actor_id: string
          campaign_id: string
          created_at?: string
          detail?: Json
          id?: string
          tenant_id: string
        }
        Update: {
          action?: string
          actor_id?: string
          campaign_id?: string
          created_at?: string
          detail?: Json
          id?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'campaign_events_actor_id_fkey'
            columns: ['actor_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'campaign_events_tenant_id_campaign_id_fkey'
            columns: ['tenant_id', 'campaign_id']
            isOneToOne: false
            referencedRelation: 'campaigns'
            referencedColumns: ['tenant_id', 'id']
          }
        ]
      }
      campaign_rejections: {
        Row: {
          actor_id: string
          campaign_id: string
          created_at: string
          id: string
          kind: string
          reason: string
          revision: number
          scope: string
          tenant_id: string
        }
        Insert: {
          actor_id: string
          campaign_id: string
          created_at?: string
          id?: string
          kind: string
          reason: string
          revision: number
          scope: string
          tenant_id: string
        }
        Update: {
          actor_id?: string
          campaign_id?: string
          created_at?: string
          id?: string
          kind?: string
          reason?: string
          revision?: number
          scope?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'campaign_rejections_actor_id_fkey'
            columns: ['actor_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'campaign_rejections_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'rejection_campaign_tenant'
            columns: ['tenant_id', 'campaign_id']
            isOneToOne: false
            referencedRelation: 'campaigns'
            referencedColumns: ['tenant_id', 'id']
          }
        ]
      }
      campaign_results: {
        Row: {
          clicks: number
          collected_at: string
          comparable: boolean
          complete: boolean
          confounders: Json
          created_at: string
          currency: string
          delivery_id: string
          id: string
          package_id: string
          recipients: number
          revenue_minor: number
          source: string
          spam: number
          tenant_id: string
          unsubscribes: number
          window_end: string
          window_key: string
          window_start: string
        }
        Insert: {
          clicks: number
          collected_at: string
          comparable: boolean
          complete: boolean
          confounders: Json
          created_at?: string
          currency: string
          delivery_id: string
          id?: string
          package_id: string
          recipients: number
          revenue_minor: number
          source: string
          spam: number
          tenant_id: string
          unsubscribes: number
          window_end: string
          window_key: string
          window_start: string
        }
        Update: {
          clicks?: number
          collected_at?: string
          comparable?: boolean
          complete?: boolean
          confounders?: Json
          created_at?: string
          currency?: string
          delivery_id?: string
          id?: string
          package_id?: string
          recipients?: number
          revenue_minor?: number
          source?: string
          spam?: number
          tenant_id?: string
          unsubscribes?: number
          window_end?: string
          window_key?: string
          window_start?: string
        }
        Relationships: [
          {
            foreignKeyName: 'campaign_results_delivery_id_fkey'
            columns: ['delivery_id']
            isOneToOne: false
            referencedRelation: 'fixture_deliveries'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'campaign_results_package_id_fkey'
            columns: ['package_id']
            isOneToOne: false
            referencedRelation: 'delivery_packages'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'campaign_results_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      campaign_send_metadata: {
        Row: {
          campaign_id: string
          comparison_key: Json
          created_at: string
          package_id: string
          snapshot: Json
          subject_group: string
          tenant_id: string
        }
        Insert: {
          campaign_id: string
          comparison_key: Json
          created_at?: string
          package_id: string
          snapshot: Json
          subject_group: string
          tenant_id: string
        }
        Update: {
          campaign_id?: string
          comparison_key?: Json
          created_at?: string
          package_id?: string
          snapshot?: Json
          subject_group?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'campaign_send_metadata_package_id_fkey'
            columns: ['package_id']
            isOneToOne: true
            referencedRelation: 'delivery_packages'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'campaign_send_metadata_tenant_id_campaign_id_fkey'
            columns: ['tenant_id', 'campaign_id']
            isOneToOne: false
            referencedRelation: 'campaigns'
            referencedColumns: ['tenant_id', 'id']
          },
          {
            foreignKeyName: 'campaign_send_metadata_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      campaign_sequences: {
        Row: {
          brief: string
          created_at: string
          id: string
          key: string
          plan_id: string
          tenant_id: string
        }
        Insert: {
          brief: string
          created_at?: string
          id?: string
          key: string
          plan_id: string
          tenant_id: string
        }
        Update: {
          brief?: string
          created_at?: string
          id?: string
          key?: string
          plan_id?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'campaign_sequences_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'sequence_plan_tenant'
            columns: ['tenant_id', 'plan_id']
            isOneToOne: false
            referencedRelation: 'calendar_plans'
            referencedColumns: ['tenant_id', 'id']
          }
        ]
      }
      campaigns: {
        Row: {
          audience_id: string | null
          calendar_revision: number
          calendar_state: string
          channel: string
          copy_revision: number
          copy_state: string
          created_at: string
          created_by: string
          delivery_revision: number
          delivery_state: string
          design_revision: number
          design_state: string
          goal: string
          id: string
          lineage: Json
          offer_id: string | null
          planned_at: string
          product_id: string | null
          reference_notes: string
          sequence_id: string | null
          sequence_position: number | null
          superseded_by_plan: string | null
          synthetic: boolean
          tenant_id: string
          timezone: string
          title: string
          updated_at: string
        }
        Insert: {
          audience_id?: string | null
          calendar_revision?: number
          calendar_state?: string
          channel: string
          copy_revision?: number
          copy_state?: string
          created_at?: string
          created_by: string
          delivery_revision?: number
          delivery_state?: string
          design_revision?: number
          design_state?: string
          goal?: string
          id?: string
          lineage?: Json
          offer_id?: string | null
          planned_at: string
          product_id?: string | null
          reference_notes?: string
          sequence_id?: string | null
          sequence_position?: number | null
          superseded_by_plan?: string | null
          synthetic?: boolean
          tenant_id: string
          timezone: string
          title: string
          updated_at?: string
        }
        Update: {
          audience_id?: string | null
          calendar_revision?: number
          calendar_state?: string
          channel?: string
          copy_revision?: number
          copy_state?: string
          created_at?: string
          created_by?: string
          delivery_revision?: number
          delivery_state?: string
          design_revision?: number
          design_state?: string
          goal?: string
          id?: string
          lineage?: Json
          offer_id?: string | null
          planned_at?: string
          product_id?: string | null
          reference_notes?: string
          sequence_id?: string | null
          sequence_position?: number | null
          superseded_by_plan?: string | null
          synthetic?: boolean
          tenant_id?: string
          timezone?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'campaign_sequence_tenant'
            columns: ['tenant_id', 'sequence_id']
            isOneToOne: false
            referencedRelation: 'campaign_sequences'
            referencedColumns: ['tenant_id', 'id']
          },
          {
            foreignKeyName: 'campaign_superseded_tenant'
            columns: ['tenant_id', 'superseded_by_plan']
            isOneToOne: false
            referencedRelation: 'calendar_plans'
            referencedColumns: ['tenant_id', 'id']
          },
          {
            foreignKeyName: 'campaigns_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'campaigns_tenant_id_audience_id_fkey'
            columns: ['tenant_id', 'audience_id']
            isOneToOne: false
            referencedRelation: 'audiences'
            referencedColumns: ['tenant_id', 'id']
          },
          {
            foreignKeyName: 'campaigns_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'campaigns_tenant_id_offer_id_fkey'
            columns: ['tenant_id', 'offer_id']
            isOneToOne: false
            referencedRelation: 'offers'
            referencedColumns: ['tenant_id', 'id']
          },
          {
            foreignKeyName: 'campaigns_tenant_id_product_id_fkey'
            columns: ['tenant_id', 'product_id']
            isOneToOne: false
            referencedRelation: 'products'
            referencedColumns: ['tenant_id', 'id']
          }
        ]
      }
      catalog_status: {
        Row: {
          complete: boolean
          currency: string | null
          currency_check: string
          featurable: number
          live: boolean
          products: number
          reason: string | null
          run_id: string
          source: string | null
          state: string
          tenant_id: string
          updated_at: string
        }
        Insert: {
          complete?: boolean
          currency?: string | null
          currency_check?: string
          featurable?: number
          live: boolean
          products?: number
          reason?: string | null
          run_id: string
          source?: string | null
          state: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          complete?: boolean
          currency?: string | null
          currency_check?: string
          featurable?: number
          live?: boolean
          products?: number
          reason?: string | null
          run_id?: string
          source?: string | null
          state?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'catalog_status_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: true
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'catalog_status_tenant_id_run_id_fkey'
            columns: ['tenant_id', 'run_id']
            isOneToOne: false
            referencedRelation: 'job_runs'
            referencedColumns: ['tenant_id', 'id']
          }
        ]
      }
      chat_messages: {
        Row: {
          actor_id: string
          body: string
          conversation_id: string
          created_at: string
          evidence: Json
          id: string
          message_index: number
          role: string
          synthetic: boolean
          tenant_id: string
        }
        Insert: {
          actor_id: string
          body: string
          conversation_id: string
          created_at?: string
          evidence?: Json
          id?: string
          message_index: number
          role: string
          synthetic?: boolean
          tenant_id: string
        }
        Update: {
          actor_id?: string
          body?: string
          conversation_id?: string
          created_at?: string
          evidence?: Json
          id?: string
          message_index?: number
          role?: string
          synthetic?: boolean
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'chat_messages_actor_id_fkey'
            columns: ['actor_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'chat_messages_tenant_id_conversation_id_fkey'
            columns: ['tenant_id', 'conversation_id']
            isOneToOne: false
            referencedRelation: 'conversations'
            referencedColumns: ['tenant_id', 'id']
          }
        ]
      }
      chat_proposals: {
        Row: {
          actor_id: string
          campaign_id: string
          confirmed_at: string | null
          consequence: string
          conversation_id: string
          created_at: string
          expires_at: string
          id: string
          kind: string
          payload: Json
          payload_hash: string | null
          status: string
          target_revisions: Json
          tenant_id: string
        }
        Insert: {
          actor_id: string
          campaign_id: string
          confirmed_at?: string | null
          consequence: string
          conversation_id: string
          created_at?: string
          expires_at?: string
          id?: string
          kind: string
          payload: Json
          payload_hash?: string | null
          status?: string
          target_revisions: Json
          tenant_id: string
        }
        Update: {
          actor_id?: string
          campaign_id?: string
          confirmed_at?: string | null
          consequence?: string
          conversation_id?: string
          created_at?: string
          expires_at?: string
          id?: string
          kind?: string
          payload?: Json
          payload_hash?: string | null
          status?: string
          target_revisions?: Json
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'chat_proposals_actor_id_fkey'
            columns: ['actor_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'chat_proposals_tenant_id_conversation_id_fkey'
            columns: ['tenant_id', 'conversation_id']
            isOneToOne: false
            referencedRelation: 'conversations'
            referencedColumns: ['tenant_id', 'id']
          },
          {
            foreignKeyName: 'proposal_campaign_tenant'
            columns: ['tenant_id', 'campaign_id']
            isOneToOne: false
            referencedRelation: 'campaigns'
            referencedColumns: ['tenant_id', 'id']
          }
        ]
      }
      competitor_best_picks: {
        Row: {
          email_id: string
          note: string
          picked_at: string
          picked_by: string
        }
        Insert: {
          email_id: string
          note: string
          picked_at?: string
          picked_by: string
        }
        Update: {
          email_id?: string
          note?: string
          picked_at?: string
          picked_by?: string
        }
        Relationships: [
          {
            foreignKeyName: 'competitor_best_picks_email_id_fkey'
            columns: ['email_id']
            isOneToOne: true
            referencedRelation: 'competitor_emails'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'competitor_best_picks_picked_by_fkey'
            columns: ['picked_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          }
        ]
      }
      competitor_captures: {
        Row: {
          alias_slug: string | null
          brand_name: string | null
          created_at: string
          cursor: string | null
          domain: string
          id: string
          last_error: string | null
          last_received_at: string | null
          niche: string | null
          pending_since: string | null
          status: string
          subscription_status: string
          synthetic: boolean
        }
        Insert: {
          alias_slug?: string | null
          brand_name?: string | null
          created_at?: string
          cursor?: string | null
          domain: string
          id?: string
          last_error?: string | null
          last_received_at?: string | null
          niche?: string | null
          pending_since?: string | null
          status?: string
          subscription_status?: string
          synthetic?: boolean
        }
        Update: {
          alias_slug?: string | null
          brand_name?: string | null
          created_at?: string
          cursor?: string | null
          domain?: string
          id?: string
          last_error?: string | null
          last_received_at?: string | null
          niche?: string | null
          pending_since?: string | null
          status?: string
          subscription_status?: string
          synthetic?: boolean
        }
        Relationships: []
      }
      competitor_emails: {
        Row: {
          angle: string | null
          brand_size: string | null
          capture_id: string
          created_at: string
          email_type: string | null
          external_id: string
          extraction_version: number | null
          facts: Json | null
          format_override: string | null
          html_path: string | null
          id: string
          inbox_message_id: string | null
          industry: string | null
          labelled_at: string | null
          labels_confidence: number | null
          labels_model: string | null
          labels_pass: string | null
          labels_state: string | null
          micro: Json
          offer_type: string | null
          preview_text: string | null
          raw_path: string | null
          received_at: string
          removed_at: string | null
          removed_by: string | null
          safe_html: string
          screenshot_height: number | null
          screenshot_path: string | null
          screenshot_width: number | null
          season: string | null
          subject: string
          synthetic: boolean
          text_content: string
        }
        Insert: {
          angle?: string | null
          brand_size?: string | null
          capture_id: string
          created_at?: string
          email_type?: string | null
          external_id: string
          extraction_version?: number | null
          facts?: Json | null
          format_override?: string | null
          html_path?: string | null
          id?: string
          inbox_message_id?: string | null
          industry?: string | null
          labelled_at?: string | null
          labels_confidence?: number | null
          labels_model?: string | null
          labels_pass?: string | null
          labels_state?: string | null
          micro: Json
          offer_type?: string | null
          preview_text?: string | null
          raw_path?: string | null
          received_at: string
          removed_at?: string | null
          removed_by?: string | null
          safe_html: string
          screenshot_height?: number | null
          screenshot_path?: string | null
          screenshot_width?: number | null
          season?: string | null
          subject: string
          synthetic?: boolean
          text_content: string
        }
        Update: {
          angle?: string | null
          brand_size?: string | null
          capture_id?: string
          created_at?: string
          email_type?: string | null
          external_id?: string
          extraction_version?: number | null
          facts?: Json | null
          format_override?: string | null
          html_path?: string | null
          id?: string
          inbox_message_id?: string | null
          industry?: string | null
          labelled_at?: string | null
          labels_confidence?: number | null
          labels_model?: string | null
          labels_pass?: string | null
          labels_state?: string | null
          micro?: Json
          offer_type?: string | null
          preview_text?: string | null
          raw_path?: string | null
          received_at?: string
          removed_at?: string | null
          removed_by?: string | null
          safe_html?: string
          screenshot_height?: number | null
          screenshot_path?: string | null
          screenshot_width?: number | null
          season?: string | null
          subject?: string
          synthetic?: boolean
          text_content?: string
        }
        Relationships: [
          {
            foreignKeyName: 'competitor_emails_capture_id_fkey'
            columns: ['capture_id']
            isOneToOne: false
            referencedRelation: 'competitor_captures'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'competitor_emails_inbox_message_id_fkey'
            columns: ['inbox_message_id']
            isOneToOne: true
            referencedRelation: 'inbox_messages'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'competitor_emails_removed_by_fkey'
            columns: ['removed_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          }
        ]
      }
      competitor_hidden: {
        Row: {
          capture_id: string
          hidden_at: string
          hidden_by: string
          tenant_id: string
        }
        Insert: {
          capture_id: string
          hidden_at?: string
          hidden_by: string
          tenant_id: string
        }
        Update: {
          capture_id?: string
          hidden_at?: string
          hidden_by?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'competitor_hidden_capture_id_fkey'
            columns: ['capture_id']
            isOneToOne: false
            referencedRelation: 'competitor_captures'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'competitor_hidden_hidden_by_fkey'
            columns: ['hidden_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'competitor_hidden_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      competitor_sender_domains: {
        Row: {
          capture_id: string
          created_at: string
          domain: string
        }
        Insert: {
          capture_id: string
          created_at?: string
          domain: string
        }
        Update: {
          capture_id?: string
          created_at?: string
          domain?: string
        }
        Relationships: [
          {
            foreignKeyName: 'competitor_sender_domains_capture_id_fkey'
            columns: ['capture_id']
            isOneToOne: false
            referencedRelation: 'competitor_captures'
            referencedColumns: ['id']
          }
        ]
      }
      competitor_sequences: {
        Row: {
          capture_id: string
          confidence: string
          evidence_ids: string[]
          id: string
          key: string
          pattern: string
          synthetic: boolean
        }
        Insert: {
          capture_id: string
          confidence: string
          evidence_ids: string[]
          id?: string
          key: string
          pattern: string
          synthetic?: boolean
        }
        Update: {
          capture_id?: string
          confidence?: string
          evidence_ids?: string[]
          id?: string
          key?: string
          pattern?: string
          synthetic?: boolean
        }
        Relationships: [
          {
            foreignKeyName: 'competitor_sequences_capture_id_fkey'
            columns: ['capture_id']
            isOneToOne: false
            referencedRelation: 'competitor_captures'
            referencedColumns: ['id']
          }
        ]
      }
      competitor_subscriptions: {
        Row: {
          active: boolean
          capture_id: string
          created_at: string
          created_by: string
          id: string
          label: string
          private_rules: string
          revision: number
          tenant_id: string
        }
        Insert: {
          active?: boolean
          capture_id: string
          created_at?: string
          created_by: string
          id?: string
          label: string
          private_rules?: string
          revision?: number
          tenant_id: string
        }
        Update: {
          active?: boolean
          capture_id?: string
          created_at?: string
          created_by?: string
          id?: string
          label?: string
          private_rules?: string
          revision?: number
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'competitor_subscriptions_capture_id_fkey'
            columns: ['capture_id']
            isOneToOne: false
            referencedRelation: 'competitor_captures'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'competitor_subscriptions_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'competitor_subscriptions_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      conversations: {
        Row: {
          created_at: string
          creator_id: string
          id: string
          status: string
          tenant_id: string
          title: string
          visibility: string
        }
        Insert: {
          created_at?: string
          creator_id: string
          id?: string
          status?: string
          tenant_id: string
          title: string
          visibility?: string
        }
        Update: {
          created_at?: string
          creator_id?: string
          id?: string
          status?: string
          tenant_id?: string
          title?: string
          visibility?: string
        }
        Relationships: [
          {
            foreignKeyName: 'conversations_creator_id_fkey'
            columns: ['creator_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'conversations_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      copy_review_batches: {
        Row: {
          approved_at: string | null
          created_at: string
          created_by: string
          expires_at: string
          id: string
          revisions: Json
          status: string
          tenant_id: string
          timezone: string
          week_start: string
        }
        Insert: {
          approved_at?: string | null
          created_at?: string
          created_by: string
          expires_at?: string
          id?: string
          revisions: Json
          status?: string
          tenant_id: string
          timezone: string
          week_start: string
        }
        Update: {
          approved_at?: string | null
          created_at?: string
          created_by?: string
          expires_at?: string
          id?: string
          revisions?: Json
          status?: string
          tenant_id?: string
          timezone?: string
          week_start?: string
        }
        Relationships: [
          {
            foreignKeyName: 'copy_review_batches_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'copy_review_batches_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      customer_insights: {
        Row: {
          claim_token: string | null
          failed_at: string | null
          failure: string | null
          insights: Json | null
          read_at: string | null
          reading_since: string | null
          tenant_id: string
          updated_at: string
        }
        Insert: {
          claim_token?: string | null
          failed_at?: string | null
          failure?: string | null
          insights?: Json | null
          read_at?: string | null
          reading_since?: string | null
          tenant_id: string
          updated_at?: string
        }
        Update: {
          claim_token?: string | null
          failed_at?: string | null
          failure?: string | null
          insights?: Json | null
          read_at?: string | null
          reading_since?: string | null
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'customer_insights_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: true
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      delivery_packages: {
        Row: {
          campaign_id: string
          created_at: string
          created_by: string
          id: string
          revision: number
          snapshot: Json
          tenant_id: string
        }
        Insert: {
          campaign_id: string
          created_at?: string
          created_by: string
          id?: string
          revision: number
          snapshot: Json
          tenant_id: string
        }
        Update: {
          campaign_id?: string
          created_at?: string
          created_by?: string
          id?: string
          revision?: number
          snapshot?: Json
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'delivery_packages_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'delivery_packages_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'package_campaign_tenant'
            columns: ['tenant_id', 'campaign_id']
            isOneToOne: false
            referencedRelation: 'campaigns'
            referencedColumns: ['tenant_id', 'id']
          }
        ]
      }
      delivery_policies: {
        Row: {
          approved_by: string
          defaults: Json
          enabled: boolean
          level: string
          revision: number
          tenant_id: string
          updated_at: string
        }
        Insert: {
          approved_by: string
          defaults: Json
          enabled?: boolean
          level?: string
          revision?: number
          tenant_id: string
          updated_at?: string
        }
        Update: {
          approved_by?: string
          defaults?: Json
          enabled?: boolean
          level?: string
          revision?: number
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'delivery_policies_approved_by_fkey'
            columns: ['approved_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'delivery_policies_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: true
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      delivery_policy_events: {
        Row: {
          actor_id: string
          created_at: string
          id: string
          revision: number
          snapshot: Json
          tenant_id: string
        }
        Insert: {
          actor_id: string
          created_at?: string
          id?: string
          revision: number
          snapshot: Json
          tenant_id: string
        }
        Update: {
          actor_id?: string
          created_at?: string
          id?: string
          revision?: number
          snapshot?: Json
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'delivery_policy_events_actor_id_fkey'
            columns: ['actor_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'delivery_policy_events_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      design_renders: {
        Row: {
          campaign_id: string
          copy_revision: number
          created_at: string
          created_by: string
          id: string
          input_revisions: Json
          revision: number
          source: string
          source_id: string | null
          strips: Json
          tenant_id: string
        }
        Insert: {
          campaign_id: string
          copy_revision: number
          created_at?: string
          created_by: string
          id?: string
          input_revisions: Json
          revision: number
          source: string
          source_id?: string | null
          strips: Json
          tenant_id: string
        }
        Update: {
          campaign_id?: string
          copy_revision?: number
          created_at?: string
          created_by?: string
          id?: string
          input_revisions?: Json
          revision?: number
          source?: string
          source_id?: string | null
          strips?: Json
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'design_renders_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'design_renders_tenant_id_campaign_id_fkey'
            columns: ['tenant_id', 'campaign_id']
            isOneToOne: false
            referencedRelation: 'campaigns'
            referencedColumns: ['tenant_id', 'id']
          }
        ]
      }
      designer_assignments: {
        Row: {
          assigned_by: string
          brief: Json
          campaign_id: string
          copy_revision: number
          created_at: string
          designer_id: string
          due_at: string
          id: string
          state: string
          tenant_id: string
          updated_at: string
        }
        Insert: {
          assigned_by: string
          brief: Json
          campaign_id: string
          copy_revision: number
          created_at?: string
          designer_id: string
          due_at: string
          id?: string
          state?: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          assigned_by?: string
          brief?: Json
          campaign_id?: string
          copy_revision?: number
          created_at?: string
          designer_id?: string
          due_at?: string
          id?: string
          state?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'designer_assignments_assigned_by_fkey'
            columns: ['assigned_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'designer_assignments_designer_id_fkey'
            columns: ['designer_id']
            isOneToOne: false
            referencedRelation: 'designers'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'designer_assignments_tenant_id_campaign_id_fkey'
            columns: ['tenant_id', 'campaign_id']
            isOneToOne: false
            referencedRelation: 'campaigns'
            referencedColumns: ['tenant_id', 'id']
          }
        ]
      }
      designer_reviews: {
        Row: {
          actor_id: string
          assignment_id: string
          created_at: string
          decision: string
          feedback: string
          id: string
          section: string
          submission_id: string
          tenant_id: string
        }
        Insert: {
          actor_id: string
          assignment_id: string
          created_at?: string
          decision: string
          feedback: string
          id?: string
          section: string
          submission_id: string
          tenant_id: string
        }
        Update: {
          actor_id?: string
          assignment_id?: string
          created_at?: string
          decision?: string
          feedback?: string
          id?: string
          section?: string
          submission_id?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'designer_reviews_actor_id_fkey'
            columns: ['actor_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'designer_reviews_submission_id_fkey'
            columns: ['submission_id']
            isOneToOne: false
            referencedRelation: 'designer_submissions'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'designer_reviews_tenant_id_assignment_id_fkey'
            columns: ['tenant_id', 'assignment_id']
            isOneToOne: false
            referencedRelation: 'designer_assignments'
            referencedColumns: ['tenant_id', 'id']
          }
        ]
      }
      designer_submissions: {
        Row: {
          assignment_id: string
          copy_revision: number
          created_at: string
          id: string
          notes: string
          revision: number
          storage_path: string
          submitted_by: string
          tenant_id: string
        }
        Insert: {
          assignment_id: string
          copy_revision: number
          created_at?: string
          id?: string
          notes: string
          revision: number
          storage_path: string
          submitted_by: string
          tenant_id: string
        }
        Update: {
          assignment_id?: string
          copy_revision?: number
          created_at?: string
          id?: string
          notes?: string
          revision?: number
          storage_path?: string
          submitted_by?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'designer_submissions_storage_path_fkey'
            columns: ['storage_path']
            isOneToOne: true
            referencedRelation: 'verified_design_uploads'
            referencedColumns: ['storage_path']
          },
          {
            foreignKeyName: 'designer_submissions_submitted_by_fkey'
            columns: ['submitted_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'designer_submissions_tenant_id_assignment_id_fkey'
            columns: ['tenant_id', 'assignment_id']
            isOneToOne: false
            referencedRelation: 'designer_assignments'
            referencedColumns: ['tenant_id', 'id']
          }
        ]
      }
      designer_tenant_access: {
        Row: {
          created_at: string
          designer_id: string
          granted_by: string | null
          id: string
          tenant_id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          designer_id: string
          granted_by?: string | null
          id?: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          designer_id?: string
          granted_by?: string | null
          id?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'designer_tenant_access_designer_id_fkey'
            columns: ['designer_id']
            isOneToOne: false
            referencedRelation: 'designers'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'designer_tenant_access_granted_by_fkey'
            columns: ['granted_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'designer_tenant_access_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      designers: {
        Row: {
          activated_at: string | null
          activation_sent_at: string | null
          created_at: string
          id: string
          last_login_at: string | null
          profile_id: string
          status: Database['public']['Enums']['designer_status']
          updated_at: string
        }
        Insert: {
          activated_at?: string | null
          activation_sent_at?: string | null
          created_at?: string
          id?: string
          last_login_at?: string | null
          profile_id: string
          status?: Database['public']['Enums']['designer_status']
          updated_at?: string
        }
        Update: {
          activated_at?: string | null
          activation_sent_at?: string | null
          created_at?: string
          id?: string
          last_login_at?: string | null
          profile_id?: string
          status?: Database['public']['Enums']['designer_status']
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'designers_profile_id_fkey'
            columns: ['profile_id']
            isOneToOne: true
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          }
        ]
      }
      discount_codes: {
        Row: {
          code: string
          created_at: string
          created_by: string | null
          expires_at: string | null
          id: string
          percent: number
          retired_at: string | null
          status: string
          tenant_id: string
        }
        Insert: {
          code: string
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          id?: string
          percent: number
          retired_at?: string | null
          status?: string
          tenant_id: string
        }
        Update: {
          code?: string
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          id?: string
          percent?: number
          retired_at?: string | null
          status?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'discount_codes_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'discount_codes_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      email_builds: {
        Row: {
          attempts: number
          created_at: string
          created_by: string
          email: Json | null
          error_code: string | null
          id: string
          klaviyo_campaign_id: string | null
          lease_token: string | null
          lease_until: string | null
          mode: string
          not_before: string | null
          progress: Json
          push_key: string
          reference_id: string | null
          restore_campaign_id: string | null
          restore_email: Json | null
          restore_push: Json | null
          restore_version: string | null
          run_id: string
          sample_draft: boolean
          slot: number
          state: string
          step: string
          tenant_id: string
          updated_at: string
          upload_id: string | null
          waits: number
        }
        Insert: {
          attempts?: number
          created_at?: string
          created_by: string
          email?: Json | null
          error_code?: string | null
          id?: string
          klaviyo_campaign_id?: string | null
          lease_token?: string | null
          lease_until?: string | null
          mode?: string
          not_before?: string | null
          progress?: Json
          push_key?: string
          reference_id?: string | null
          restore_campaign_id?: string | null
          restore_email?: Json | null
          restore_push?: Json | null
          restore_version?: string | null
          run_id: string
          sample_draft?: boolean
          slot: number
          state?: string
          step?: string
          tenant_id: string
          updated_at?: string
          upload_id?: string | null
          waits?: number
        }
        Update: {
          attempts?: number
          created_at?: string
          created_by?: string
          email?: Json | null
          error_code?: string | null
          id?: string
          klaviyo_campaign_id?: string | null
          lease_token?: string | null
          lease_until?: string | null
          mode?: string
          not_before?: string | null
          progress?: Json
          push_key?: string
          reference_id?: string | null
          restore_campaign_id?: string | null
          restore_email?: Json | null
          restore_push?: Json | null
          restore_version?: string | null
          run_id?: string
          sample_draft?: boolean
          slot?: number
          state?: string
          step?: string
          tenant_id?: string
          updated_at?: string
          upload_id?: string | null
          waits?: number
        }
        Relationships: [
          {
            foreignKeyName: 'email_builds_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'email_builds_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'email_builds_tenant_id_run_id_fkey'
            columns: ['tenant_id', 'run_id']
            isOneToOne: false
            referencedRelation: 'strategy_runs'
            referencedColumns: ['tenant_id', 'id']
          }
        ]
      }
      email_copies: {
        Row: {
          blocks: string[] | null
          build_id: string
          cleaned_at: string | null
          created_at: string
          failure: string | null
          inbox_message_id: string | null
          input: Json
          photos: number
          result: Json | null
          state: string
          tenant_id: string
          updated_at: string
          upload_id: string | null
        }
        Insert: {
          blocks?: string[] | null
          build_id: string
          cleaned_at?: string | null
          created_at?: string
          failure?: string | null
          inbox_message_id?: string | null
          input: Json
          photos?: number
          result?: Json | null
          state?: string
          tenant_id: string
          updated_at?: string
          upload_id?: string | null
        }
        Update: {
          blocks?: string[] | null
          build_id?: string
          cleaned_at?: string | null
          created_at?: string
          failure?: string | null
          inbox_message_id?: string | null
          input?: Json
          photos?: number
          result?: Json | null
          state?: string
          tenant_id?: string
          updated_at?: string
          upload_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'email_copies_inbox_message_id_fkey'
            columns: ['inbox_message_id']
            isOneToOne: false
            referencedRelation: 'inbox_messages'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'email_copies_tenant_id_build_id_fkey'
            columns: ['tenant_id', 'build_id']
            isOneToOne: false
            referencedRelation: 'email_builds'
            referencedColumns: ['tenant_id', 'id']
          },
          {
            foreignKeyName: 'email_copies_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      email_file_imports: {
        Row: {
          attachment_count: number | null
          byte_size: number
          content_format: string | null
          created_at: string
          created_by: string
          failure_code: string | null
          file_kind: string
          file_name: string
          header_date: string | null
          header_from: string | null
          header_subject: string | null
          id: string
          job_id: string | null
          media_type: string
          notes: string[]
          reference_import_id: string | null
          retries: number
          sha256: string
          state: string
          storage_path: string
          tenant_id: string
          title: string
          updated_at: string
          upload_expires_at: string
        }
        Insert: {
          attachment_count?: number | null
          byte_size: number
          content_format?: string | null
          created_at?: string
          created_by: string
          failure_code?: string | null
          file_kind: string
          file_name: string
          header_date?: string | null
          header_from?: string | null
          header_subject?: string | null
          id?: string
          job_id?: string | null
          media_type: string
          notes?: string[]
          reference_import_id?: string | null
          retries?: number
          sha256: string
          state?: string
          storage_path: string
          tenant_id: string
          title?: string
          updated_at?: string
          upload_expires_at?: string
        }
        Update: {
          attachment_count?: number | null
          byte_size?: number
          content_format?: string | null
          created_at?: string
          created_by?: string
          failure_code?: string | null
          file_kind?: string
          file_name?: string
          header_date?: string | null
          header_from?: string | null
          header_subject?: string | null
          id?: string
          job_id?: string | null
          media_type?: string
          notes?: string[]
          reference_import_id?: string | null
          retries?: number
          sha256?: string
          state?: string
          storage_path?: string
          tenant_id?: string
          title?: string
          updated_at?: string
          upload_expires_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'email_file_imports_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'email_file_imports_reference_fkey'
            columns: ['tenant_id', 'reference_import_id']
            isOneToOne: false
            referencedRelation: 'reference_imports'
            referencedColumns: ['tenant_id', 'id']
          },
          {
            foreignKeyName: 'email_file_imports_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'email_file_imports_tenant_id_job_id_fkey'
            columns: ['tenant_id', 'job_id']
            isOneToOne: false
            referencedRelation: 'job_runs'
            referencedColumns: ['tenant_id', 'id']
          }
        ]
      }
      email_generations: {
        Row: {
          brand_revision: number
          cost_micro: number
          created_at: string
          created_by: string
          diagnostic: string | null
          dispatches: number
          failure_code: string | null
          id: string
          input_tokens: number
          job_id: string
          model: string | null
          options: Json
          output_revision: number | null
          output_tokens: number
          prompt_version: string
          provider: string | null
          request_key: string
          response_id: string | null
          result_id: string
          source_sha256: string
          state: string
          target_revision: number
          tenant_id: string
          updated_at: string
        }
        Insert: {
          brand_revision: number
          cost_micro?: number
          created_at?: string
          created_by: string
          diagnostic?: string | null
          dispatches?: number
          failure_code?: string | null
          id?: string
          input_tokens?: number
          job_id: string
          model?: string | null
          options?: Json
          output_revision?: number | null
          output_tokens?: number
          prompt_version: string
          provider?: string | null
          request_key: string
          response_id?: string | null
          result_id: string
          source_sha256: string
          state?: string
          target_revision: number
          tenant_id: string
          updated_at?: string
        }
        Update: {
          brand_revision?: number
          cost_micro?: number
          created_at?: string
          created_by?: string
          diagnostic?: string | null
          dispatches?: number
          failure_code?: string | null
          id?: string
          input_tokens?: number
          job_id?: string
          model?: string | null
          options?: Json
          output_revision?: number | null
          output_tokens?: number
          prompt_version?: string
          provider?: string | null
          request_key?: string
          response_id?: string | null
          result_id?: string
          source_sha256?: string
          state?: string
          target_revision?: number
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'email_generations_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'email_generations_tenant_id_job_id_fkey'
            columns: ['tenant_id', 'job_id']
            isOneToOne: false
            referencedRelation: 'job_runs'
            referencedColumns: ['tenant_id', 'id']
          },
          {
            foreignKeyName: 'email_generations_tenant_id_result_id_fkey'
            columns: ['tenant_id', 'result_id']
            isOneToOne: false
            referencedRelation: 'email_results'
            referencedColumns: ['tenant_id', 'id']
          }
        ]
      }
      email_renders: {
        Row: {
          build_id: string
          bytes: number | null
          created_at: string
          cut: boolean | null
          document: string
          etag: string | null
          failure: string | null
          finished_at: string | null
          height: number | null
          id: string
          origins: string[]
          path: string | null
          render_key: string
          state: string
          tenant_id: string
          view: string
          wide: boolean | null
        }
        Insert: {
          build_id: string
          bytes?: number | null
          created_at?: string
          cut?: boolean | null
          document: string
          etag?: string | null
          failure?: string | null
          finished_at?: string | null
          height?: number | null
          id?: string
          origins: string[]
          path?: string | null
          render_key: string
          state?: string
          tenant_id: string
          view: string
          wide?: boolean | null
        }
        Update: {
          build_id?: string
          bytes?: number | null
          created_at?: string
          cut?: boolean | null
          document?: string
          etag?: string | null
          failure?: string | null
          finished_at?: string | null
          height?: number | null
          id?: string
          origins?: string[]
          path?: string | null
          render_key?: string
          state?: string
          tenant_id?: string
          view?: string
          wide?: boolean | null
        }
        Relationships: [
          {
            foreignKeyName: 'email_renders_tenant_id_build_id_fkey'
            columns: ['tenant_id', 'build_id']
            isOneToOne: false
            referencedRelation: 'email_builds'
            referencedColumns: ['tenant_id', 'id']
          }
        ]
      }
      email_result_revisions: {
        Row: {
          body_text: string
          campaign_copy_revision: number
          checks: Json
          created_at: string
          created_by: string
          cta_label: string
          cta_url: string
          generation_id: string | null
          html: string | null
          id: string
          origin: string
          preheader: string
          restored_from: number | null
          result_id: string
          revision: number
          subject: string
          subject_options: string[]
          tenant_id: string
        }
        Insert: {
          body_text?: string
          campaign_copy_revision: number
          checks?: Json
          created_at?: string
          created_by: string
          cta_label?: string
          cta_url?: string
          generation_id?: string | null
          html?: string | null
          id?: string
          origin: string
          preheader?: string
          restored_from?: number | null
          result_id: string
          revision: number
          subject: string
          subject_options?: string[]
          tenant_id: string
        }
        Update: {
          body_text?: string
          campaign_copy_revision?: number
          checks?: Json
          created_at?: string
          created_by?: string
          cta_label?: string
          cta_url?: string
          generation_id?: string | null
          html?: string | null
          id?: string
          origin?: string
          preheader?: string
          restored_from?: number | null
          result_id?: string
          revision?: number
          subject?: string
          subject_options?: string[]
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'email_result_revisions_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'email_result_revisions_tenant_id_result_id_fkey'
            columns: ['tenant_id', 'result_id']
            isOneToOne: false
            referencedRelation: 'email_results'
            referencedColumns: ['tenant_id', 'id']
          },
          {
            foreignKeyName: 'email_revision_generation'
            columns: ['tenant_id', 'generation_id']
            isOneToOne: false
            referencedRelation: 'email_generations'
            referencedColumns: ['tenant_id', 'id']
          }
        ]
      }
      email_results: {
        Row: {
          campaign_id: string
          created_at: string
          created_by: string
          current_revision: number
          id: string
          mode: string
          source_id: string
          tenant_id: string
          updated_at: string
        }
        Insert: {
          campaign_id: string
          created_at?: string
          created_by: string
          current_revision?: number
          id?: string
          mode: string
          source_id: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          campaign_id?: string
          created_at?: string
          created_by?: string
          current_revision?: number
          id?: string
          mode?: string
          source_id?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'email_results_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'email_results_tenant_id_campaign_id_fkey'
            columns: ['tenant_id', 'campaign_id']
            isOneToOne: false
            referencedRelation: 'campaigns'
            referencedColumns: ['tenant_id', 'id']
          },
          {
            foreignKeyName: 'email_results_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'email_results_tenant_id_source_id_fkey'
            columns: ['tenant_id', 'source_id']
            isOneToOne: false
            referencedRelation: 'email_sources'
            referencedColumns: ['tenant_id', 'id']
          }
        ]
      }
      email_sections: {
        Row: {
          block_type: string | null
          confidence: number | null
          created_at: string
          height: number | null
          html: string
          id: string
          image_path: string | null
          images: number
          inbox_message_id: string
          kind: string
          label_model: string | null
          label_source: string | null
          labelled_at: string | null
          layout: string | null
          links: Json
          ordinal: number
          owner_block_type: string | null
          owner_labelled_at: string | null
          owner_labelled_by: string | null
          purpose: string | null
          skeleton_fingerprint: string | null
          styles: string[] | null
          tag_pass: string | null
          tag_state: string | null
          tag_version: string | null
          text: string
          top: number | null
          variant_id: string | null
          variant_state: string | null
          variant_version: string | null
          wide_images: number
          words: number
        }
        Insert: {
          block_type?: string | null
          confidence?: number | null
          created_at?: string
          height?: number | null
          html: string
          id?: string
          image_path?: string | null
          images: number
          inbox_message_id: string
          kind: string
          label_model?: string | null
          label_source?: string | null
          labelled_at?: string | null
          layout?: string | null
          links?: Json
          ordinal: number
          owner_block_type?: string | null
          owner_labelled_at?: string | null
          owner_labelled_by?: string | null
          purpose?: string | null
          skeleton_fingerprint?: string | null
          styles?: string[] | null
          tag_pass?: string | null
          tag_state?: string | null
          tag_version?: string | null
          text?: string
          top?: number | null
          variant_id?: string | null
          variant_state?: string | null
          variant_version?: string | null
          wide_images?: number
          words: number
        }
        Update: {
          block_type?: string | null
          confidence?: number | null
          created_at?: string
          height?: number | null
          html?: string
          id?: string
          image_path?: string | null
          images?: number
          inbox_message_id?: string
          kind?: string
          label_model?: string | null
          label_source?: string | null
          labelled_at?: string | null
          layout?: string | null
          links?: Json
          ordinal?: number
          owner_block_type?: string | null
          owner_labelled_at?: string | null
          owner_labelled_by?: string | null
          purpose?: string | null
          skeleton_fingerprint?: string | null
          styles?: string[] | null
          tag_pass?: string | null
          tag_state?: string | null
          tag_version?: string | null
          text?: string
          top?: number | null
          variant_id?: string | null
          variant_state?: string | null
          variant_version?: string | null
          wide_images?: number
          words?: number
        }
        Relationships: [
          {
            foreignKeyName: 'email_sections_inbox_message_id_fkey'
            columns: ['inbox_message_id']
            isOneToOne: false
            referencedRelation: 'inbox_messages'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'email_sections_owner_labelled_by_fkey'
            columns: ['owner_labelled_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'email_sections_variant_id_fkey'
            columns: ['variant_id']
            isOneToOne: false
            referencedRelation: 'block_variants'
            referencedColumns: ['id']
          }
        ]
      }
      email_sources: {
        Row: {
          created_at: string
          created_by: string
          format: string
          id: string
          original: string
          original_sha256: string
          reference_import_id: string
          subject: string
          tenant_id: string
        }
        Insert: {
          created_at?: string
          created_by: string
          format: string
          id?: string
          original: string
          original_sha256: string
          reference_import_id: string
          subject: string
          tenant_id: string
        }
        Update: {
          created_at?: string
          created_by?: string
          format?: string
          id?: string
          original?: string
          original_sha256?: string
          reference_import_id?: string
          subject?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'email_sources_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'email_sources_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'email_sources_tenant_id_reference_import_id_fkey'
            columns: ['tenant_id', 'reference_import_id']
            isOneToOne: true
            referencedRelation: 'reference_imports'
            referencedColumns: ['tenant_id', 'id']
          }
        ]
      }
      email_upload_adds: {
        Row: {
          added_at: string
          tenant_id: string
        }
        Insert: {
          added_at?: string
          tenant_id: string
        }
        Update: {
          added_at?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'email_upload_adds_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      email_uploads: {
        Row: {
          blueprint: Json | null
          byte_size: number
          created_at: string
          created_by: string
          design: string
          failure: string | null
          file_kind: string
          html_etag: string | null
          html_size: number | null
          id: string
          missing: Json
          name: string
          original_etag: string | null
          pictures: Json
          request_key: string
          sha256: string
          state: string
          tenant_id: string
          updated_at: string
        }
        Insert: {
          blueprint?: Json | null
          byte_size: number
          created_at?: string
          created_by: string
          design: string
          failure?: string | null
          file_kind: string
          html_etag?: string | null
          html_size?: number | null
          id?: string
          missing?: Json
          name: string
          original_etag?: string | null
          pictures?: Json
          request_key: string
          sha256: string
          state?: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          blueprint?: Json | null
          byte_size?: number
          created_at?: string
          created_by?: string
          design?: string
          failure?: string | null
          file_kind?: string
          html_etag?: string | null
          html_size?: number | null
          id?: string
          missing?: Json
          name?: string
          original_etag?: string | null
          pictures?: Json
          request_key?: string
          sha256?: string
          state?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'email_uploads_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'email_uploads_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      email_versions: {
        Row: {
          build_id: string
          created_at: string
          created_by: string | null
          email: Json
          failure: string | null
          how: string
          id: string
          number: number
          outcome: string | null
          restored_from: number | null
          run_id: string
          slot: number
          subject: string
          tenant_id: string
        }
        Insert: {
          build_id: string
          created_at?: string
          created_by?: string | null
          email: Json
          failure?: string | null
          how: string
          id?: string
          number: number
          outcome?: string | null
          restored_from?: number | null
          run_id: string
          slot: number
          subject: string
          tenant_id: string
        }
        Update: {
          build_id?: string
          created_at?: string
          created_by?: string | null
          email?: Json
          failure?: string | null
          how?: string
          id?: string
          number?: number
          outcome?: string | null
          restored_from?: number | null
          run_id?: string
          slot?: number
          subject?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'email_versions_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'email_versions_tenant_id_build_id_fkey'
            columns: ['tenant_id', 'build_id']
            isOneToOne: false
            referencedRelation: 'email_builds'
            referencedColumns: ['tenant_id', 'id']
          },
          {
            foreignKeyName: 'email_versions_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'email_versions_tenant_id_run_id_fkey'
            columns: ['tenant_id', 'run_id']
            isOneToOne: false
            referencedRelation: 'strategy_runs'
            referencedColumns: ['tenant_id', 'id']
          }
        ]
      }
      fixture_deliveries: {
        Row: {
          created_at: string
          id: string
          idempotency_key: string
          package_id: string
          scheduled_at: string | null
          sent_at: string | null
          snapshot: Json
          state: string
          tenant_id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          idempotency_key: string
          package_id: string
          scheduled_at?: string | null
          sent_at?: string | null
          snapshot: Json
          state: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          idempotency_key?: string
          package_id?: string
          scheduled_at?: string | null
          sent_at?: string | null
          snapshot?: Json
          state?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'fixture_deliveries_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'fixture_deliveries_tenant_id_package_id_fkey'
            columns: ['tenant_id', 'package_id']
            isOneToOne: false
            referencedRelation: 'delivery_packages'
            referencedColumns: ['tenant_id', 'id']
          }
        ]
      }
      fixture_delivery_history: {
        Row: {
          delivery_id: string
          id: string
          package_id: string
          recorded_at: string
          scheduled_at: string | null
          snapshot: Json
          state: string
          tenant_id: string
        }
        Insert: {
          delivery_id: string
          id?: string
          package_id: string
          recorded_at?: string
          scheduled_at?: string | null
          snapshot: Json
          state: string
          tenant_id: string
        }
        Update: {
          delivery_id?: string
          id?: string
          package_id?: string
          recorded_at?: string
          scheduled_at?: string | null
          snapshot?: Json
          state?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'fixture_delivery_history_delivery_id_fkey'
            columns: ['delivery_id']
            isOneToOne: false
            referencedRelation: 'fixture_deliveries'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'fixture_delivery_history_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'fixture_delivery_history_tenant_id_package_id_fkey'
            columns: ['tenant_id', 'package_id']
            isOneToOne: false
            referencedRelation: 'delivery_packages'
            referencedColumns: ['tenant_id', 'id']
          }
        ]
      }
      fixture_fault_controls: {
        Row: {
          campaign_id: string
          consumed: boolean
          revision: number
          scenario: string
          tenant_id: string
          updated_at: string
          updated_by: string
        }
        Insert: {
          campaign_id: string
          consumed?: boolean
          revision?: number
          scenario: string
          tenant_id: string
          updated_at?: string
          updated_by: string
        }
        Update: {
          campaign_id?: string
          consumed?: boolean
          revision?: number
          scenario?: string
          tenant_id?: string
          updated_at?: string
          updated_by?: string
        }
        Relationships: [
          {
            foreignKeyName: 'fault_campaign_tenant'
            columns: ['tenant_id', 'campaign_id']
            isOneToOne: true
            referencedRelation: 'campaigns'
            referencedColumns: ['tenant_id', 'id']
          },
          {
            foreignKeyName: 'fixture_fault_controls_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'fixture_fault_controls_updated_by_fkey'
            columns: ['updated_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          }
        ]
      }
      fixture_metric_controls: {
        Row: {
          delivery_id: string
          scenario: string
          tenant_id: string
          updated_at: string
        }
        Insert: {
          delivery_id: string
          scenario: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          delivery_id?: string
          scenario?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'fixture_metric_controls_delivery_id_fkey'
            columns: ['delivery_id']
            isOneToOne: true
            referencedRelation: 'fixture_deliveries'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'fixture_metric_controls_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      gros_chat_files: {
        Row: {
          actor_id: string
          bytes: number
          created_at: string
          deleted_at: string | null
          id: string
          media_type: string
          name: string
          pages: number | null
          path: string
          tenant_id: string
          turn_id: string | null
        }
        Insert: {
          actor_id: string
          bytes: number
          created_at?: string
          deleted_at?: string | null
          id: string
          media_type: string
          name: string
          pages?: number | null
          path: string
          tenant_id: string
          turn_id?: string | null
        }
        Update: {
          actor_id?: string
          bytes?: number
          created_at?: string
          deleted_at?: string | null
          id?: string
          media_type?: string
          name?: string
          pages?: number | null
          path?: string
          tenant_id?: string
          turn_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'gros_chat_files_actor_id_fkey'
            columns: ['actor_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'gros_chat_files_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'gros_chat_files_turn_id_fkey'
            columns: ['turn_id']
            isOneToOne: false
            referencedRelation: 'gros_turns'
            referencedColumns: ['id']
          }
        ]
      }
      gros_turns: {
        Row: {
          actor_id: string
          answer_id: string
          attempts: number
          campaign_id: string | null
          checkpoint: Json
          conversation_id: string
          created_at: string
          id: string
          lease_token: string | null
          lease_until: string | null
          progress: string
          question: string
          request_id: string
          status: string
          tenant_id: string
          updated_at: string
        }
        Insert: {
          actor_id: string
          answer_id: string
          attempts?: number
          campaign_id?: string | null
          checkpoint?: Json
          conversation_id: string
          created_at?: string
          id?: string
          lease_token?: string | null
          lease_until?: string | null
          progress?: string
          question: string
          request_id: string
          status?: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          actor_id?: string
          answer_id?: string
          attempts?: number
          campaign_id?: string | null
          checkpoint?: Json
          conversation_id?: string
          created_at?: string
          id?: string
          lease_token?: string | null
          lease_until?: string | null
          progress?: string
          question?: string
          request_id?: string
          status?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'gros_turns_actor_id_fkey'
            columns: ['actor_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'gros_turns_answer_id_fkey'
            columns: ['answer_id']
            isOneToOne: false
            referencedRelation: 'chat_messages'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'gros_turns_tenant_id_campaign_id_fkey'
            columns: ['tenant_id', 'campaign_id']
            isOneToOne: false
            referencedRelation: 'campaigns'
            referencedColumns: ['tenant_id', 'id']
          },
          {
            foreignKeyName: 'gros_turns_tenant_id_conversation_id_fkey'
            columns: ['tenant_id', 'conversation_id']
            isOneToOne: false
            referencedRelation: 'conversations'
            referencedColumns: ['tenant_id', 'id']
          },
          {
            foreignKeyName: 'gros_turns_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      gros_work_items: {
        Row: {
          actor_id: string
          attempts: number
          checkpoint: Json
          confirmed_by: string | null
          confirmed_revision: number | null
          conversation_id: string
          created_at: string
          id: string
          lease_token: string | null
          lease_until: string | null
          progress: string
          proposal: Json
          revision: number
          source_turn: string
          status: string
          tenant_id: string
          updated_at: string
        }
        Insert: {
          actor_id: string
          attempts?: number
          checkpoint?: Json
          confirmed_by?: string | null
          confirmed_revision?: number | null
          conversation_id: string
          created_at?: string
          id?: string
          lease_token?: string | null
          lease_until?: string | null
          progress?: string
          proposal: Json
          revision?: number
          source_turn: string
          status?: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          actor_id?: string
          attempts?: number
          checkpoint?: Json
          confirmed_by?: string | null
          confirmed_revision?: number | null
          conversation_id?: string
          created_at?: string
          id?: string
          lease_token?: string | null
          lease_until?: string | null
          progress?: string
          proposal?: Json
          revision?: number
          source_turn?: string
          status?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'gros_work_items_actor_id_fkey'
            columns: ['actor_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'gros_work_items_confirmed_by_fkey'
            columns: ['confirmed_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'gros_work_items_source_turn_fkey'
            columns: ['source_turn']
            isOneToOne: true
            referencedRelation: 'gros_turns'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'gros_work_items_tenant_id_conversation_id_fkey'
            columns: ['tenant_id', 'conversation_id']
            isOneToOne: false
            referencedRelation: 'conversations'
            referencedColumns: ['tenant_id', 'id']
          },
          {
            foreignKeyName: 'gros_work_items_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      gros_work_versions: {
        Row: {
          actor_id: string
          created_at: string
          proposal: Json
          revision: number
          tenant_id: string
          work_id: string
        }
        Insert: {
          actor_id: string
          created_at?: string
          proposal: Json
          revision: number
          tenant_id: string
          work_id: string
        }
        Update: {
          actor_id?: string
          created_at?: string
          proposal?: Json
          revision?: number
          tenant_id?: string
          work_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'gros_work_versions_actor_id_fkey'
            columns: ['actor_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'gros_work_versions_tenant_id_work_id_fkey'
            columns: ['tenant_id', 'work_id']
            isOneToOne: false
            referencedRelation: 'gros_work_items'
            referencedColumns: ['tenant_id', 'id']
          }
        ]
      }
      holiday_preferences: {
        Row: {
          country: string
          tenant_id: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          country: string
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          country?: string
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'holiday_preferences_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: true
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'holiday_preferences_updated_by_fkey'
            columns: ['updated_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          }
        ]
      }
      holidays: {
        Row: {
          created_at: string
          created_by: string
          event_date: string
          id: string
          kind: string
          name: string
          notes: string
          repeats_annually: boolean
          revision: number
          tenant_id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          created_by: string
          event_date: string
          id?: string
          kind?: string
          name: string
          notes?: string
          repeats_annually?: boolean
          revision?: number
          tenant_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string
          event_date?: string
          id?: string
          kind?: string
          name?: string
          notes?: string
          repeats_annually?: boolean
          revision?: number
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'holidays_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'holidays_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      inbox_blueprints: {
        Row: {
          blueprint: Json | null
          failure: string | null
          inbox_message_id: string
          measured_at: string
          sections: number | null
          state: string
          unsupported: number | null
          version: number
        }
        Insert: {
          blueprint?: Json | null
          failure?: string | null
          inbox_message_id: string
          measured_at?: string
          sections?: number | null
          state: string
          unsupported?: number | null
          version: number
        }
        Update: {
          blueprint?: Json | null
          failure?: string | null
          inbox_message_id?: string
          measured_at?: string
          sections?: number | null
          state?: string
          unsupported?: number | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: 'inbox_blueprints_inbox_message_id_fkey'
            columns: ['inbox_message_id']
            isOneToOne: false
            referencedRelation: 'inbox_messages'
            referencedColumns: ['id']
          }
        ]
      }
      inbox_confirmation_clicks: {
        Row: {
          capture_id: string
          created_at: string
          final_host: string | null
          host: string
          http_status: number | null
          id: string
          inbox_message_id: string
          outcome: string
          updated_at: string
        }
        Insert: {
          capture_id: string
          created_at?: string
          final_host?: string | null
          host: string
          http_status?: number | null
          id?: string
          inbox_message_id: string
          outcome: string
          updated_at?: string
        }
        Update: {
          capture_id?: string
          created_at?: string
          final_host?: string | null
          host?: string
          http_status?: number | null
          id?: string
          inbox_message_id?: string
          outcome?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'inbox_confirmation_clicks_capture_id_fkey'
            columns: ['capture_id']
            isOneToOne: false
            referencedRelation: 'competitor_captures'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'inbox_confirmation_clicks_inbox_message_id_fkey'
            columns: ['inbox_message_id']
            isOneToOne: true
            referencedRelation: 'inbox_messages'
            referencedColumns: ['id']
          }
        ]
      }
      inbox_mailboxes: {
        Row: {
          created_at: string
          id: string
          key: string
          last_error_code: string | null
          last_polled_at: string | null
          last_uid: number
          paused_until: string | null
          transport: string
          uidvalidity: number | null
        }
        Insert: {
          created_at?: string
          id?: string
          key: string
          last_error_code?: string | null
          last_polled_at?: string | null
          last_uid?: number
          paused_until?: string | null
          transport: string
          uidvalidity?: number | null
        }
        Update: {
          created_at?: string
          id?: string
          key?: string
          last_error_code?: string | null
          last_polled_at?: string | null
          last_uid?: number
          paused_until?: string | null
          transport?: string
          uidvalidity?: number | null
        }
        Relationships: []
      }
      inbox_message_images: {
        Row: {
          bytes: number | null
          content_type: string | null
          created_at: string
          failure: string | null
          id: string
          inbox_message_id: string
          ordinal: number
          path: string | null
          sha256: string | null
          source: string
          source_ref: string
          state: string
        }
        Insert: {
          bytes?: number | null
          content_type?: string | null
          created_at?: string
          failure?: string | null
          id?: string
          inbox_message_id: string
          ordinal: number
          path?: string | null
          sha256?: string | null
          source: string
          source_ref: string
          state: string
        }
        Update: {
          bytes?: number | null
          content_type?: string | null
          created_at?: string
          failure?: string | null
          id?: string
          inbox_message_id?: string
          ordinal?: number
          path?: string | null
          sha256?: string | null
          source?: string
          source_ref?: string
          state?: string
        }
        Relationships: [
          {
            foreignKeyName: 'inbox_message_images_inbox_message_id_fkey'
            columns: ['inbox_message_id']
            isOneToOne: false
            referencedRelation: 'inbox_messages'
            referencedColumns: ['id']
          }
        ]
      }
      inbox_messages: {
        Row: {
          alias_slug: string | null
          angle: string | null
          assets_state: string
          brand_size: string | null
          capture_id: string | null
          confirm_url: string | null
          created_at: string
          email_type: string | null
          extraction_version: number | null
          facts: Json | null
          from_address: string | null
          from_domain: string | null
          html_path: string | null
          id: string
          images_failed: number
          images_stored: number
          industry: string | null
          labelled_at: string | null
          labels_confidence: number | null
          labels_model: string | null
          labels_pass: string | null
          labels_state: string | null
          mailbox_id: string
          marked_html_path: string | null
          message_key: string
          method: string | null
          offer_type: string | null
          preheader: string | null
          raw_bytes: number
          raw_path: string | null
          raw_sha256: string | null
          received_at: string
          screenshot_at: string | null
          screenshot_height: number | null
          screenshot_path: string | null
          screenshot_width: number | null
          season: string | null
          signal: string | null
          state: string
          subject: string
          synthetic: boolean
          text_part: string | null
          text_ratio: number | null
          transport_id: string | null
          uid: number
          uidvalidity: number
        }
        Insert: {
          alias_slug?: string | null
          angle?: string | null
          assets_state?: string
          brand_size?: string | null
          capture_id?: string | null
          confirm_url?: string | null
          created_at?: string
          email_type?: string | null
          extraction_version?: number | null
          facts?: Json | null
          from_address?: string | null
          from_domain?: string | null
          html_path?: string | null
          id?: string
          images_failed?: number
          images_stored?: number
          industry?: string | null
          labelled_at?: string | null
          labels_confidence?: number | null
          labels_model?: string | null
          labels_pass?: string | null
          labels_state?: string | null
          mailbox_id: string
          marked_html_path?: string | null
          message_key: string
          method?: string | null
          offer_type?: string | null
          preheader?: string | null
          raw_bytes: number
          raw_path?: string | null
          raw_sha256?: string | null
          received_at: string
          screenshot_at?: string | null
          screenshot_height?: number | null
          screenshot_path?: string | null
          screenshot_width?: number | null
          season?: string | null
          signal?: string | null
          state: string
          subject?: string
          synthetic: boolean
          text_part?: string | null
          text_ratio?: number | null
          transport_id?: string | null
          uid: number
          uidvalidity: number
        }
        Update: {
          alias_slug?: string | null
          angle?: string | null
          assets_state?: string
          brand_size?: string | null
          capture_id?: string | null
          confirm_url?: string | null
          created_at?: string
          email_type?: string | null
          extraction_version?: number | null
          facts?: Json | null
          from_address?: string | null
          from_domain?: string | null
          html_path?: string | null
          id?: string
          images_failed?: number
          images_stored?: number
          industry?: string | null
          labelled_at?: string | null
          labels_confidence?: number | null
          labels_model?: string | null
          labels_pass?: string | null
          labels_state?: string | null
          mailbox_id?: string
          marked_html_path?: string | null
          message_key?: string
          method?: string | null
          offer_type?: string | null
          preheader?: string | null
          raw_bytes?: number
          raw_path?: string | null
          raw_sha256?: string | null
          received_at?: string
          screenshot_at?: string | null
          screenshot_height?: number | null
          screenshot_path?: string | null
          screenshot_width?: number | null
          season?: string | null
          signal?: string | null
          state?: string
          subject?: string
          synthetic?: boolean
          text_part?: string | null
          text_ratio?: number | null
          transport_id?: string | null
          uid?: number
          uidvalidity?: number
        }
        Relationships: [
          {
            foreignKeyName: 'inbox_messages_capture_id_fkey'
            columns: ['capture_id']
            isOneToOne: false
            referencedRelation: 'competitor_captures'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'inbox_messages_mailbox_id_fkey'
            columns: ['mailbox_id']
            isOneToOne: false
            referencedRelation: 'inbox_mailboxes'
            referencedColumns: ['id']
          }
        ]
      }
      job_runs: {
        Row: {
          attempt: number
          available_at: string
          campaign_id: string | null
          checkpoint: Json
          created_at: string
          created_by: string
          error_code: string | null
          failure_class: string | null
          id: string
          idempotency_key: string
          input: Json
          kind: string
          lease_token: string | null
          lease_until: string | null
          max_attempts: number
          status: string
          tenant_id: string
          updated_at: string
        }
        Insert: {
          attempt?: number
          available_at?: string
          campaign_id?: string | null
          checkpoint?: Json
          created_at?: string
          created_by: string
          error_code?: string | null
          failure_class?: string | null
          id?: string
          idempotency_key: string
          input: Json
          kind: string
          lease_token?: string | null
          lease_until?: string | null
          max_attempts?: number
          status?: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          attempt?: number
          available_at?: string
          campaign_id?: string | null
          checkpoint?: Json
          created_at?: string
          created_by?: string
          error_code?: string | null
          failure_class?: string | null
          id?: string
          idempotency_key?: string
          input?: Json
          kind?: string
          lease_token?: string | null
          lease_until?: string | null
          max_attempts?: number
          status?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'job_campaign_tenant'
            columns: ['tenant_id', 'campaign_id']
            isOneToOne: false
            referencedRelation: 'campaigns'
            referencedColumns: ['tenant_id', 'id']
          },
          {
            foreignKeyName: 'job_runs_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'job_runs_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      klaviyo_credentials: {
        Row: {
          api_revision: string
          checked_at: string
          created_at: string
          key_hint: string
          klaviyo_account_id: string
          later_missing: string[]
          secret_id: string
          status: string
          tenant_id: string
          updated_at: string
        }
        Insert: {
          api_revision: string
          checked_at?: string
          created_at?: string
          key_hint: string
          klaviyo_account_id: string
          later_missing?: string[]
          secret_id: string
          status?: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          api_revision?: string
          checked_at?: string
          created_at?: string
          key_hint?: string
          klaviyo_account_id?: string
          later_missing?: string[]
          secret_id?: string
          status?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'klaviyo_credentials_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: true
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      klaviyo_draft_pushes: {
        Row: {
          ab: string | null
          audience_id: string | null
          campaign_id: string | null
          checks: Json
          create_started_at: string | null
          created_at: string
          delete_answered_at: string | null
          designs: string | null
          fallback: string | null
          images: Json
          message_id: string | null
          message_started_at: string | null
          push_key: string
          reason: string | null
          shown: string | null
          state: string
          target: string | null
          template_started_at: string | null
          templates: Json
          tenant_id: string
          updated_at: string
          written: string | null
        }
        Insert: {
          ab?: string | null
          audience_id?: string | null
          campaign_id?: string | null
          checks?: Json
          create_started_at?: string | null
          created_at?: string
          delete_answered_at?: string | null
          designs?: string | null
          fallback?: string | null
          images?: Json
          message_id?: string | null
          message_started_at?: string | null
          push_key: string
          reason?: string | null
          shown?: string | null
          state?: string
          target?: string | null
          template_started_at?: string | null
          templates?: Json
          tenant_id: string
          updated_at?: string
          written?: string | null
        }
        Update: {
          ab?: string | null
          audience_id?: string | null
          campaign_id?: string | null
          checks?: Json
          create_started_at?: string | null
          created_at?: string
          delete_answered_at?: string | null
          designs?: string | null
          fallback?: string | null
          images?: Json
          message_id?: string | null
          message_started_at?: string | null
          push_key?: string
          reason?: string | null
          shown?: string | null
          state?: string
          target?: string | null
          template_started_at?: string | null
          templates?: Json
          tenant_id?: string
          updated_at?: string
          written?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'klaviyo_draft_pushes_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      klaviyo_email_results: {
        Row: {
          build_id: string
          campaign_id: string
          changed: boolean
          checked_at: string | null
          clicks: Json
          complete: boolean
          context: Json
          created_at: string
          design_changed: boolean
          design_evidence: Json | null
          final: boolean
          lease_token: string | null
          lease_until: string | null
          message_id: string | null
          next_check_at: string
          paused: string | null
          planned: Json
          pulls: number
          results: Json
          results_at: string | null
          run_id: string
          sample: boolean
          scheduled_for: string | null
          send_strategy: string | null
          sent_at: string | null
          slot: number
          status: string
          tenant_id: string
          updated_at: string
        }
        Insert: {
          build_id: string
          campaign_id: string
          changed?: boolean
          checked_at?: string | null
          clicks?: Json
          complete?: boolean
          context?: Json
          created_at?: string
          design_changed?: boolean
          design_evidence?: Json | null
          final?: boolean
          lease_token?: string | null
          lease_until?: string | null
          message_id?: string | null
          next_check_at?: string
          paused?: string | null
          planned: Json
          pulls?: number
          results?: Json
          results_at?: string | null
          run_id: string
          sample: boolean
          scheduled_for?: string | null
          send_strategy?: string | null
          sent_at?: string | null
          slot: number
          status?: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          build_id?: string
          campaign_id?: string
          changed?: boolean
          checked_at?: string | null
          clicks?: Json
          complete?: boolean
          context?: Json
          created_at?: string
          design_changed?: boolean
          design_evidence?: Json | null
          final?: boolean
          lease_token?: string | null
          lease_until?: string | null
          message_id?: string | null
          next_check_at?: string
          paused?: string | null
          planned?: Json
          pulls?: number
          results?: Json
          results_at?: string | null
          run_id?: string
          sample?: boolean
          scheduled_for?: string | null
          send_strategy?: string | null
          sent_at?: string | null
          slot?: number
          status?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'klaviyo_email_results_tenant_id_build_id_fkey'
            columns: ['tenant_id', 'build_id']
            isOneToOne: true
            referencedRelation: 'email_builds'
            referencedColumns: ['tenant_id', 'id']
          },
          {
            foreignKeyName: 'klaviyo_email_results_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      klaviyo_history: {
        Row: {
          audiences: number
          complete: boolean
          flows: number
          flows_read: boolean
          live: boolean
          read_at: string
          reason: string | null
          run_id: string
          scheduled: number
          sent: number
          snapshot: Json | null
          state: string
          tenant_id: string
          updated_at: string
        }
        Insert: {
          audiences?: number
          complete?: boolean
          flows?: number
          flows_read?: boolean
          live: boolean
          read_at?: string
          reason?: string | null
          run_id: string
          scheduled?: number
          sent?: number
          snapshot?: Json | null
          state: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          audiences?: number
          complete?: boolean
          flows?: number
          flows_read?: boolean
          live?: boolean
          read_at?: string
          reason?: string | null
          run_id?: string
          scheduled?: number
          sent?: number
          snapshot?: Json | null
          state?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'klaviyo_history_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: true
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'klaviyo_history_tenant_id_run_id_fkey'
            columns: ['tenant_id', 'run_id']
            isOneToOne: false
            referencedRelation: 'job_runs'
            referencedColumns: ['tenant_id', 'id']
          }
        ]
      }
      klaviyo_hygiene_segments: {
        Row: {
          claim_build: string | null
          counted_at: string | null
          create_started_at: string | null
          created_at: string
          fingerprint: string | null
          klaviyo_account_id: string | null
          profile_count: number | null
          reason: string | null
          rule_key: string
          segment_id: string | null
          state: string
          tenant_id: string
          updated_at: string
        }
        Insert: {
          claim_build?: string | null
          counted_at?: string | null
          create_started_at?: string | null
          created_at?: string
          fingerprint?: string | null
          klaviyo_account_id?: string | null
          profile_count?: number | null
          reason?: string | null
          rule_key: string
          segment_id?: string | null
          state: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          claim_build?: string | null
          counted_at?: string | null
          create_started_at?: string | null
          created_at?: string
          fingerprint?: string | null
          klaviyo_account_id?: string | null
          profile_count?: number | null
          reason?: string | null
          rule_key?: string
          segment_id?: string | null
          state?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'klaviyo_hygiene_segments_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      klaviyo_key_checks: {
        Row: {
          checked_at: string
          id: number
          tenant_id: string
        }
        Insert: {
          checked_at?: string
          id?: never
          tenant_id: string
        }
        Update: {
          checked_at?: string
          id?: never
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'klaviyo_key_checks_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      klaviyo_mcp_authorization_state: {
        Row: {
          generation: string
          tenant_id: string
        }
        Insert: {
          generation?: string
          tenant_id: string
        }
        Update: {
          generation?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'klaviyo_mcp_authorization_state_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: true
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      klaviyo_mcp_connections: {
        Row: {
          account_id: string
          expires_at: string
          refresh_until: string | null
          revision: number
          secret_id: string
          tenant_id: string
          updated_at: string
        }
        Insert: {
          account_id: string
          expires_at: string
          refresh_until?: string | null
          revision?: number
          secret_id: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          account_id?: string
          expires_at?: string
          refresh_until?: string | null
          revision?: number
          secret_id?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'klaviyo_mcp_connections_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: true
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      klaviyo_mcp_sessions: {
        Row: {
          actor_id: string
          created_at: string
          expires_at: string
          secret_id: string
          state_hash: string
          tenant_id: string
        }
        Insert: {
          actor_id: string
          created_at?: string
          expires_at?: string
          secret_id: string
          state_hash: string
          tenant_id: string
        }
        Update: {
          actor_id?: string
          created_at?: string
          expires_at?: string
          secret_id?: string
          state_hash?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'klaviyo_mcp_sessions_actor_id_fkey'
            columns: ['actor_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'klaviyo_mcp_sessions_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      klaviyo_send_times: {
        Row: {
          audience_id: string
          best_hour: number | null
          best_weekday: string | null
          compared: boolean
          facts: Json
          live: boolean
          read_at: string
          reason: string
          rivals: number
          run_id: string
          tenant_id: string
          timezone: string
        }
        Insert: {
          audience_id: string
          best_hour?: number | null
          best_weekday?: string | null
          compared: boolean
          facts: Json
          live: boolean
          read_at?: string
          reason: string
          rivals: number
          run_id: string
          tenant_id: string
          timezone: string
        }
        Update: {
          audience_id?: string
          best_hour?: number | null
          best_weekday?: string | null
          compared?: boolean
          facts?: Json
          live?: boolean
          read_at?: string
          reason?: string
          rivals?: number
          run_id?: string
          tenant_id?: string
          timezone?: string
        }
        Relationships: [
          {
            foreignKeyName: 'klaviyo_send_times_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'klaviyo_send_times_tenant_id_run_id_fkey'
            columns: ['tenant_id', 'run_id']
            isOneToOne: false
            referencedRelation: 'job_runs'
            referencedColumns: ['tenant_id', 'id']
          }
        ]
      }
      l2_silence_candidates: {
        Row: {
          brand_revision: number
          campaign_id: string
          content_id: string
          created_at: string
          created_by: string
          eligible_at: string
          id: string
          policy_revision: number
          simulated_at: string | null
          status: string
          streak_generation: number
          target_revisions: Json
          tenant_id: string
        }
        Insert: {
          brand_revision: number
          campaign_id: string
          content_id: string
          created_at?: string
          created_by: string
          eligible_at: string
          id?: string
          policy_revision: number
          simulated_at?: string | null
          status?: string
          streak_generation: number
          target_revisions: Json
          tenant_id: string
        }
        Update: {
          brand_revision?: number
          campaign_id?: string
          content_id?: string
          created_at?: string
          created_by?: string
          eligible_at?: string
          id?: string
          policy_revision?: number
          simulated_at?: string | null
          status?: string
          streak_generation?: number
          target_revisions?: Json
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'l2_silence_candidates_content_id_fkey'
            columns: ['content_id']
            isOneToOne: false
            referencedRelation: 'campaign_content'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'l2_silence_candidates_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'l2_silence_candidates_tenant_id_campaign_id_fkey'
            columns: ['tenant_id', 'campaign_id']
            isOneToOne: false
            referencedRelation: 'campaigns'
            referencedColumns: ['tenant_id', 'id']
          }
        ]
      }
      l2_simulation_policies: {
        Row: {
          approved_by: string
          design_delegation: boolean
          enabled: boolean
          production_enabled: boolean
          required_sends: number
          revision: number
          silence_hours: number
          tenant_id: string
          updated_at: string
        }
        Insert: {
          approved_by: string
          design_delegation?: boolean
          enabled?: boolean
          production_enabled?: boolean
          required_sends?: number
          revision?: number
          silence_hours?: number
          tenant_id: string
          updated_at?: string
        }
        Update: {
          approved_by?: string
          design_delegation?: boolean
          enabled?: boolean
          production_enabled?: boolean
          required_sends?: number
          revision?: number
          silence_hours?: number
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'l2_simulation_policies_approved_by_fkey'
            columns: ['approved_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'l2_simulation_policies_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: true
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      learned_rules: {
        Row: {
          comparison_key: Json
          created_at: string
          evidence: Json
          evidence_hash: string
          id: string
          kind: string
          preferred_group: string
          revision: number
          status: string
          summary: string
          tenant_id: string
          updated_at: string
        }
        Insert: {
          comparison_key: Json
          created_at?: string
          evidence: Json
          evidence_hash: string
          id?: string
          kind: string
          preferred_group: string
          revision?: number
          status?: string
          summary: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          comparison_key?: Json
          created_at?: string
          evidence?: Json
          evidence_hash?: string
          id?: string
          kind?: string
          preferred_group?: string
          revision?: number
          status?: string
          summary?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'learned_rules_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      learning_runs: {
        Row: {
          created_at: string
          detail: Json
          id: string
          job_id: string
          status: string
          tenant_id: string
        }
        Insert: {
          created_at?: string
          detail: Json
          id?: string
          job_id: string
          status: string
          tenant_id: string
        }
        Update: {
          created_at?: string
          detail?: Json
          id?: string
          job_id?: string
          status?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'learning_runs_job_id_fkey'
            columns: ['job_id']
            isOneToOne: true
            referencedRelation: 'job_runs'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'learning_runs_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      library_block_hides: {
        Row: {
          block_id: string
          hidden_at: string
          hidden_by: string
          tenant_id: string
        }
        Insert: {
          block_id: string
          hidden_at?: string
          hidden_by: string
          tenant_id: string
        }
        Update: {
          block_id?: string
          hidden_at?: string
          hidden_by?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'library_block_hides_block_id_fkey'
            columns: ['block_id']
            isOneToOne: false
            referencedRelation: 'library_blocks'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'library_block_hides_hidden_by_fkey'
            columns: ['hidden_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'library_block_hides_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      library_block_retired: {
        Row: {
          block_id: string
          reason: string
          retired_at: string
          retired_by: string | null
        }
        Insert: {
          block_id: string
          reason: string
          retired_at?: string
          retired_by?: string | null
        }
        Update: {
          block_id?: string
          reason?: string
          retired_at?: string
          retired_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'library_block_retired_block_id_fkey'
            columns: ['block_id']
            isOneToOne: true
            referencedRelation: 'library_blocks'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'library_block_retired_retired_by_fkey'
            columns: ['retired_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          }
        ]
      }
      library_block_sources: {
        Row: {
          block_id: string
          brand: string | null
          created_at: string
          inbox_message_id: string | null
          ordinal: number
          upload_id: string | null
        }
        Insert: {
          block_id: string
          brand?: string | null
          created_at?: string
          inbox_message_id?: string | null
          ordinal: number
          upload_id?: string | null
        }
        Update: {
          block_id?: string
          brand?: string | null
          created_at?: string
          inbox_message_id?: string | null
          ordinal?: number
          upload_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'library_block_sources_block_id_fkey'
            columns: ['block_id']
            isOneToOne: false
            referencedRelation: 'library_blocks'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'library_block_sources_inbox_message_id_fkey'
            columns: ['inbox_message_id']
            isOneToOne: false
            referencedRelation: 'inbox_messages'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'library_block_sources_upload_id_fkey'
            columns: ['upload_id']
            isOneToOne: false
            referencedRelation: 'email_uploads'
            referencedColumns: ['id']
          }
        ]
      }
      library_blocks: {
        Row: {
          blueprint: Json
          brands: number
          created_at: string
          email_types: string[]
          facts: Json
          failure: string | null
          family: string | null
          fingerprint: string
          geometry_message: string | null
          geometry_upload: string | null
          id: string
          industries: string[]
          kind: string
          layout: string | null
          purpose: string | null
          quality: string
          roles: string[]
          source: string
          styles: string[] | null
          tenant_id: string | null
          updated_at: string
          uses: number
          version: number
        }
        Insert: {
          blueprint: Json
          brands?: number
          created_at?: string
          email_types?: string[]
          facts: Json
          failure?: string | null
          family?: string | null
          fingerprint: string
          geometry_message?: string | null
          geometry_upload?: string | null
          id?: string
          industries?: string[]
          kind: string
          layout?: string | null
          purpose?: string | null
          quality: string
          roles: string[]
          source: string
          styles?: string[] | null
          tenant_id?: string | null
          updated_at?: string
          uses?: number
          version: number
        }
        Update: {
          blueprint?: Json
          brands?: number
          created_at?: string
          email_types?: string[]
          facts?: Json
          failure?: string | null
          family?: string | null
          fingerprint?: string
          geometry_message?: string | null
          geometry_upload?: string | null
          id?: string
          industries?: string[]
          kind?: string
          layout?: string | null
          purpose?: string | null
          quality?: string
          roles?: string[]
          source?: string
          styles?: string[] | null
          tenant_id?: string | null
          updated_at?: string
          uses?: number
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: 'library_blocks_geometry_message_fkey'
            columns: ['geometry_message']
            isOneToOne: false
            referencedRelation: 'inbox_messages'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'library_blocks_geometry_upload_fkey'
            columns: ['geometry_upload']
            isOneToOne: false
            referencedRelation: 'email_uploads'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'library_blocks_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      list_hygiene_settings: {
        Row: {
          days: number
          enabled: boolean
          revision: number
          tenant_id: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          days: number
          enabled: boolean
          revision?: number
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          days?: number
          enabled?: boolean
          revision?: number
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'list_hygiene_settings_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: true
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'list_hygiene_settings_updated_by_fkey'
            columns: ['updated_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          }
        ]
      }
      notification_deliveries: {
        Row: {
          channel: string
          created_at: string
          id: string
          notification_id: string
          provider: string
          state: string
          tenant_id: string
        }
        Insert: {
          channel: string
          created_at?: string
          id?: string
          notification_id: string
          provider: string
          state: string
          tenant_id: string
        }
        Update: {
          channel?: string
          created_at?: string
          id?: string
          notification_id?: string
          provider?: string
          state?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'notification_deliveries_notification_id_fkey'
            columns: ['notification_id']
            isOneToOne: true
            referencedRelation: 'notifications'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'notification_deliveries_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      notification_events: {
        Row: {
          created_at: string
          event_key: string
          item_key: string
          tenant_id: string
        }
        Insert: {
          created_at?: string
          event_key: string
          item_key: string
          tenant_id: string
        }
        Update: {
          created_at?: string
          event_key?: string
          item_key?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'notification_events_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      notification_settings: {
        Row: {
          email_on: boolean
          email_since: string | null
          tenant_id: string
          updated_at: string
          updated_by: string
        }
        Insert: {
          email_on?: boolean
          email_since?: string | null
          tenant_id: string
          updated_at?: string
          updated_by: string
        }
        Update: {
          email_on?: boolean
          email_since?: string | null
          tenant_id?: string
          updated_at?: string
          updated_by?: string
        }
        Relationships: [
          {
            foreignKeyName: 'notification_settings_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: true
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'notification_settings_updated_by_fkey'
            columns: ['updated_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          }
        ]
      }
      notifications: {
        Row: {
          created_at: string
          entity_id: string | null
          event_key: string | null
          href: string | null
          id: string
          kind: string
          message: string
          read_at: string | null
          recipient_id: string
          tenant_id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          entity_id?: string | null
          event_key?: string | null
          href?: string | null
          id?: string
          kind: string
          message: string
          read_at?: string | null
          recipient_id: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          entity_id?: string | null
          event_key?: string | null
          href?: string | null
          id?: string
          kind?: string
          message?: string
          read_at?: string | null
          recipient_id?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'notifications_recipient_id_fkey'
            columns: ['recipient_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'notifications_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      offers: {
        Row: {
          approved_by: string
          conditions: string
          created_at: string
          depth_percent: number
          ends_at: string
          id: string
          kind: string
          label: string
          revision: number
          starts_at: string
          synthetic: boolean
          tenant_id: string
          updated_at: string
        }
        Insert: {
          approved_by: string
          conditions: string
          created_at?: string
          depth_percent?: number
          ends_at: string
          id?: string
          kind: string
          label: string
          revision?: number
          starts_at: string
          synthetic?: boolean
          tenant_id: string
          updated_at?: string
        }
        Update: {
          approved_by?: string
          conditions?: string
          created_at?: string
          depth_percent?: number
          ends_at?: string
          id?: string
          kind?: string
          label?: string
          revision?: number
          starts_at?: string
          synthetic?: boolean
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'offers_approved_by_fkey'
            columns: ['approved_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'offers_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      onboarding_steps: {
        Row: {
          brand_confirmed_at: string | null
          brand_site: string | null
          finished_at: string | null
          rivals_skipped_at: string | null
          tenant_id: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          brand_confirmed_at?: string | null
          brand_site?: string | null
          finished_at?: string | null
          rivals_skipped_at?: string | null
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          brand_confirmed_at?: string | null
          brand_site?: string | null
          finished_at?: string | null
          rivals_skipped_at?: string | null
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'onboarding_steps_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: true
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'onboarding_steps_updated_by_fkey'
            columns: ['updated_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          }
        ]
      }
      ops_tasks: {
        Row: {
          created_at: string
          dedupe_key: string
          detail: Json
          id: string
          kind: string
          occurrences: number
          resolved_at: string | null
          resolved_by: string | null
          state: string
          subject_id: string | null
          updated_at: string
        }
        Insert: {
          created_at?: string
          dedupe_key: string
          detail?: Json
          id?: string
          kind: string
          occurrences?: number
          resolved_at?: string | null
          resolved_by?: string | null
          state?: string
          subject_id?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          dedupe_key?: string
          detail?: Json
          id?: string
          kind?: string
          occurrences?: number
          resolved_at?: string | null
          resolved_by?: string | null
          state?: string
          subject_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'ops_tasks_resolved_by_fkey'
            columns: ['resolved_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          }
        ]
      }
      optimizer_candidates: {
        Row: {
          eligible: boolean
          profile_id: string
          profile_revision: number
          reason: string
          state: string
          sweep_id: string
          tenant_id: string
          updated_at: string
        }
        Insert: {
          eligible: boolean
          profile_id: string
          profile_revision: number
          reason: string
          state?: string
          sweep_id: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          eligible?: boolean
          profile_id?: string
          profile_revision?: number
          reason?: string
          state?: string
          sweep_id?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'optimizer_candidates_sweep_id_fkey'
            columns: ['sweep_id']
            isOneToOne: false
            referencedRelation: 'optimizer_sweeps'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'optimizer_candidates_tenant_id_profile_id_fkey'
            columns: ['tenant_id', 'profile_id']
            isOneToOne: false
            referencedRelation: 'optimizer_profiles'
            referencedColumns: ['tenant_id', 'id']
          }
        ]
      }
      optimizer_events: {
        Row: {
          created_at: string
          detail: Json
          id: string
          kind: string
          profile_id: string
          sweep_id: string | null
          tenant_id: string
        }
        Insert: {
          created_at?: string
          detail: Json
          id?: string
          kind: string
          profile_id: string
          sweep_id?: string | null
          tenant_id: string
        }
        Update: {
          created_at?: string
          detail?: Json
          id?: string
          kind?: string
          profile_id?: string
          sweep_id?: string | null
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'optimizer_events_sweep_id_fkey'
            columns: ['sweep_id']
            isOneToOne: false
            referencedRelation: 'optimizer_sweeps'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'optimizer_events_tenant_id_profile_id_fkey'
            columns: ['tenant_id', 'profile_id']
            isOneToOne: false
            referencedRelation: 'optimizer_profiles'
            referencedColumns: ['tenant_id', 'id']
          }
        ]
      }
      optimizer_profiles: {
        Row: {
          consent: string
          created_at: string
          email: string
          external_id: string
          fixture_responds: boolean
          hard_bounce: boolean
          id: string
          last_engaged_at: string | null
          last_order_at: string | null
          revision: number
          spam: boolean
          suppression_reasons: string[]
          synthetic: boolean
          tenant_id: string
        }
        Insert: {
          consent: string
          created_at?: string
          email: string
          external_id: string
          fixture_responds?: boolean
          hard_bounce?: boolean
          id?: string
          last_engaged_at?: string | null
          last_order_at?: string | null
          revision?: number
          spam?: boolean
          suppression_reasons?: string[]
          synthetic?: boolean
          tenant_id: string
        }
        Update: {
          consent?: string
          created_at?: string
          email?: string
          external_id?: string
          fixture_responds?: boolean
          hard_bounce?: boolean
          id?: string
          last_engaged_at?: string | null
          last_order_at?: string | null
          revision?: number
          spam?: boolean
          suppression_reasons?: string[]
          synthetic?: boolean
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'optimizer_profiles_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      optimizer_sweeps: {
        Row: {
          approved_by: string | null
          created_at: string
          created_by: string
          expires_at: string
          id: string
          observed_at: string
          pricing_snapshot: Json
          revision: number
          snapshot: Json
          state: string
          tenant_id: string
        }
        Insert: {
          approved_by?: string | null
          created_at?: string
          created_by: string
          expires_at?: string
          id?: string
          observed_at: string
          pricing_snapshot: Json
          revision?: number
          snapshot: Json
          state?: string
          tenant_id: string
        }
        Update: {
          approved_by?: string | null
          created_at?: string
          created_by?: string
          expires_at?: string
          id?: string
          observed_at?: string
          pricing_snapshot?: Json
          revision?: number
          snapshot?: Json
          state?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'optimizer_sweeps_approved_by_fkey'
            columns: ['approved_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'optimizer_sweeps_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'optimizer_sweeps_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      own_templates: {
        Row: {
          campaign_id: string
          created_at: string
          created_by: string
          delivery_id: string
          id: string
          name: string
          skeleton: Json
          tenant_id: string
        }
        Insert: {
          campaign_id: string
          created_at?: string
          created_by: string
          delivery_id: string
          id?: string
          name: string
          skeleton: Json
          tenant_id: string
        }
        Update: {
          campaign_id?: string
          created_at?: string
          created_by?: string
          delivery_id?: string
          id?: string
          name?: string
          skeleton?: Json
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'own_templates_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'own_templates_delivery_id_fkey'
            columns: ['delivery_id']
            isOneToOne: true
            referencedRelation: 'fixture_deliveries'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'own_templates_tenant_id_campaign_id_fkey'
            columns: ['tenant_id', 'campaign_id']
            isOneToOne: false
            referencedRelation: 'campaigns'
            referencedColumns: ['tenant_id', 'id']
          },
          {
            foreignKeyName: 'own_templates_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      owner_rules: {
        Row: {
          active: boolean
          audience_id: string | null
          campaign_id: string | null
          created_at: string
          created_by: string
          forbidden_phrase: string
          id: string
          revision: number
          scope: string
          sequence_id: string | null
          tenant_id: string
        }
        Insert: {
          active?: boolean
          audience_id?: string | null
          campaign_id?: string | null
          created_at?: string
          created_by: string
          forbidden_phrase: string
          id?: string
          revision?: number
          scope: string
          sequence_id?: string | null
          tenant_id: string
        }
        Update: {
          active?: boolean
          audience_id?: string | null
          campaign_id?: string | null
          created_at?: string
          created_by?: string
          forbidden_phrase?: string
          id?: string
          revision?: number
          scope?: string
          sequence_id?: string | null
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'owner_rules_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'owner_rules_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'rule_audience_tenant'
            columns: ['tenant_id', 'audience_id']
            isOneToOne: false
            referencedRelation: 'audiences'
            referencedColumns: ['tenant_id', 'id']
          },
          {
            foreignKeyName: 'rule_campaign_tenant'
            columns: ['tenant_id', 'campaign_id']
            isOneToOne: false
            referencedRelation: 'campaigns'
            referencedColumns: ['tenant_id', 'id']
          },
          {
            foreignKeyName: 'rule_sequence_tenant'
            columns: ['tenant_id', 'sequence_id']
            isOneToOne: false
            referencedRelation: 'campaign_sequences'
            referencedColumns: ['tenant_id', 'id']
          }
        ]
      }
      package_cycles: {
        Row: {
          allocation_micro: number
          created_at: string
          daily_micro: number
          ends_at: string
          id: string
          package_id: string
          reserved_micro: number
          snapshot: Json
          starts_at: string
          state: string
          tenant_id: string
          used_micro: number
        }
        Insert: {
          allocation_micro: number
          created_at?: string
          daily_micro: number
          ends_at: string
          id?: string
          package_id: string
          reserved_micro?: number
          snapshot: Json
          starts_at?: string
          state?: string
          tenant_id: string
          used_micro?: number
        }
        Update: {
          allocation_micro?: number
          created_at?: string
          daily_micro?: number
          ends_at?: string
          id?: string
          package_id?: string
          reserved_micro?: number
          snapshot?: Json
          starts_at?: string
          state?: string
          tenant_id?: string
          used_micro?: number
        }
        Relationships: [
          {
            foreignKeyName: 'package_cycles_package_id_fkey'
            columns: ['package_id']
            isOneToOne: false
            referencedRelation: 'packages'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'package_cycles_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      packages: {
        Row: {
          active: boolean
          allocation_micro: number
          created_at: string
          currency: string
          cycle_days: number
          daily_micro: number
          description: string | null
          emails_per_month: number | null
          id: string
          is_default: boolean
          name: string
          price_minor: number
          revision: number
          synthetic: boolean
          trial_days: number
          updated_at: string
        }
        Insert: {
          active?: boolean
          allocation_micro: number
          created_at?: string
          currency?: string
          cycle_days?: number
          daily_micro: number
          description?: string | null
          emails_per_month?: number | null
          id?: string
          is_default?: boolean
          name: string
          price_minor?: number
          revision?: number
          synthetic?: boolean
          trial_days?: number
          updated_at?: string
        }
        Update: {
          active?: boolean
          allocation_micro?: number
          created_at?: string
          currency?: string
          cycle_days?: number
          daily_micro?: number
          description?: string | null
          emails_per_month?: number | null
          id?: string
          is_default?: boolean
          name?: string
          price_minor?: number
          revision?: number
          synthetic?: boolean
          trial_days?: number
          updated_at?: string
        }
        Relationships: []
      }
      planning_preferences: {
        Row: {
          discount_cap: number
          generation: number
          revision: number
          sitewide_gap: number
          tenant_id: string
          updated_at: string
          updated_by: string | null
          weekly_cap: number
        }
        Insert: {
          discount_cap?: number
          generation?: number
          revision?: number
          sitewide_gap?: number
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          weekly_cap?: number
        }
        Update: {
          discount_cap?: number
          generation?: number
          revision?: number
          sitewide_gap?: number
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          weekly_cap?: number
        }
        Relationships: [
          {
            foreignKeyName: 'planning_preferences_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: true
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'planning_preferences_updated_by_fkey'
            columns: ['updated_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          }
        ]
      }
      platform_admin_invites: {
        Row: {
          accepted_at: string | null
          created_at: string
          email: string
          expires_at: string
          id: string
          invited_by: string | null
          revoked_at: string | null
          role: Database['public']['Enums']['platform_admin_role']
        }
        Insert: {
          accepted_at?: string | null
          created_at?: string
          email: string
          expires_at?: string
          id?: string
          invited_by?: string | null
          revoked_at?: string | null
          role: Database['public']['Enums']['platform_admin_role']
        }
        Update: {
          accepted_at?: string | null
          created_at?: string
          email?: string
          expires_at?: string
          id?: string
          invited_by?: string | null
          revoked_at?: string | null
          role?: Database['public']['Enums']['platform_admin_role']
        }
        Relationships: [
          {
            foreignKeyName: 'platform_admin_invites_invited_by_fkey'
            columns: ['invited_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          }
        ]
      }
      platform_admins: {
        Row: {
          accepted_at: string | null
          active: boolean
          created_at: string
          invited_at: string | null
          profile_id: string
          role: Database['public']['Enums']['platform_admin_role']
          updated_at: string
        }
        Insert: {
          accepted_at?: string | null
          active?: boolean
          created_at?: string
          invited_at?: string | null
          profile_id: string
          role?: Database['public']['Enums']['platform_admin_role']
          updated_at?: string
        }
        Update: {
          accepted_at?: string | null
          active?: boolean
          created_at?: string
          invited_at?: string | null
          profile_id?: string
          role?: Database['public']['Enums']['platform_admin_role']
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'platform_admins_profile_id_fkey'
            columns: ['profile_id']
            isOneToOne: true
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          }
        ]
      }
      platform_jobs: {
        Row: {
          attempt: number
          available_at: string
          created_at: string
          failure_class: string | null
          finished_at: string | null
          id: string
          idempotency_key: string
          kind: string
          last_error_code: string | null
          lease_expires_at: string | null
          lease_token: string | null
          result: Json
          status: string
          subject_key: string
          updated_at: string
        }
        Insert: {
          attempt?: number
          available_at?: string
          created_at?: string
          failure_class?: string | null
          finished_at?: string | null
          id?: string
          idempotency_key: string
          kind: string
          last_error_code?: string | null
          lease_expires_at?: string | null
          lease_token?: string | null
          result?: Json
          status?: string
          subject_key: string
          updated_at?: string
        }
        Update: {
          attempt?: number
          available_at?: string
          created_at?: string
          failure_class?: string | null
          finished_at?: string | null
          id?: string
          idempotency_key?: string
          kind?: string
          last_error_code?: string | null
          lease_expires_at?: string | null
          lease_token?: string | null
          result?: Json
          status?: string
          subject_key?: string
          updated_at?: string
        }
        Relationships: []
      }
      playbooks: {
        Row: {
          brand_revision: number
          created_at: string
          created_by: string
          evidence_ids: string[]
          id: string
          patterns: Json
          revision: number
          source_count: number
          subscription_revisions: Json
          synthetic: boolean
          tenant_id: string
        }
        Insert: {
          brand_revision: number
          created_at?: string
          created_by: string
          evidence_ids: string[]
          id?: string
          patterns: Json
          revision: number
          source_count: number
          subscription_revisions: Json
          synthetic?: boolean
          tenant_id: string
        }
        Update: {
          brand_revision?: number
          created_at?: string
          created_by?: string
          evidence_ids?: string[]
          id?: string
          patterns?: Json
          revision?: number
          source_count?: number
          subscription_revisions?: Json
          synthetic?: boolean
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'playbooks_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'playbooks_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      product_variants: {
        Row: {
          id: string
          observed_at: string
          product_id: string
          sku: string
          stock: number
          synthetic: boolean
          tenant_id: string
          title: string
        }
        Insert: {
          id?: string
          observed_at?: string
          product_id: string
          sku: string
          stock: number
          synthetic?: boolean
          tenant_id: string
          title: string
        }
        Update: {
          id?: string
          observed_at?: string
          product_id?: string
          sku?: string
          stock?: number
          synthetic?: boolean
          tenant_id?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: 'product_variants_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'product_variants_tenant_id_product_id_fkey'
            columns: ['tenant_id', 'product_id']
            isOneToOne: false
            referencedRelation: 'products'
            referencedColumns: ['tenant_id', 'id']
          }
        ]
      }
      products: {
        Row: {
          bestseller_rank: number | null
          catalog_run_id: string | null
          compare_at_is_sale: boolean
          compare_at_minor: number | null
          created_at: string
          currency: string
          external_id: string | null
          featurable: boolean
          hidden_reason: string | null
          id: string
          image_url: string | null
          launched_at: string | null
          new_arrival: boolean
          price_minor: number
          retired_at: string | null
          source: string
          stock: number
          stock_known: boolean
          stock_observed_at: string
          synthetic: boolean
          tenant_id: string
          title: string
          units_30d: number | null
          units_90d: number | null
          updated_at: string
          url: string
          variant_count: number
        }
        Insert: {
          bestseller_rank?: number | null
          catalog_run_id?: string | null
          compare_at_is_sale?: boolean
          compare_at_minor?: number | null
          created_at?: string
          currency?: string
          external_id?: string | null
          featurable?: boolean
          hidden_reason?: string | null
          id?: string
          image_url?: string | null
          launched_at?: string | null
          new_arrival?: boolean
          price_minor?: number
          retired_at?: string | null
          source: string
          stock?: number
          stock_known?: boolean
          stock_observed_at: string
          synthetic?: boolean
          tenant_id: string
          title: string
          units_30d?: number | null
          units_90d?: number | null
          updated_at?: string
          url: string
          variant_count?: number
        }
        Update: {
          bestseller_rank?: number | null
          catalog_run_id?: string | null
          compare_at_is_sale?: boolean
          compare_at_minor?: number | null
          created_at?: string
          currency?: string
          external_id?: string | null
          featurable?: boolean
          hidden_reason?: string | null
          id?: string
          image_url?: string | null
          launched_at?: string | null
          new_arrival?: boolean
          price_minor?: number
          retired_at?: string | null
          source?: string
          stock?: number
          stock_known?: boolean
          stock_observed_at?: string
          synthetic?: boolean
          tenant_id?: string
          title?: string
          units_30d?: number | null
          units_90d?: number | null
          updated_at?: string
          url?: string
          variant_count?: number
        }
        Relationships: [
          {
            foreignKeyName: 'products_catalog_run_fk'
            columns: ['tenant_id', 'catalog_run_id']
            isOneToOne: false
            referencedRelation: 'job_runs'
            referencedColumns: ['tenant_id', 'id']
          },
          {
            foreignKeyName: 'products_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      profiles: {
        Row: {
          created_at: string
          full_name: string
          id: string
          job_title: string | null
          phone: string | null
          status: Database['public']['Enums']['profile_status']
          updated_at: string
        }
        Insert: {
          created_at?: string
          full_name?: string
          id: string
          job_title?: string | null
          phone?: string | null
          status?: Database['public']['Enums']['profile_status']
          updated_at?: string
        }
        Update: {
          created_at?: string
          full_name?: string
          id?: string
          job_title?: string | null
          phone?: string | null
          status?: Database['public']['Enums']['profile_status']
          updated_at?: string
        }
        Relationships: []
      }
      reference_imports: {
        Row: {
          content_format: string | null
          created_at: string
          created_by: string
          file_import_id: string | null
          id: string
          origin: string
          original_body: string
          readable_text: string
          source_description: string
          source_kind: string
          source_url: string | null
          structure: Json
          subject: string
          tenant_id: string
        }
        Insert: {
          content_format?: string | null
          created_at?: string
          created_by: string
          file_import_id?: string | null
          id?: string
          origin?: string
          original_body: string
          readable_text: string
          source_description?: string
          source_kind?: string
          source_url?: string | null
          structure: Json
          subject: string
          tenant_id: string
        }
        Update: {
          content_format?: string | null
          created_at?: string
          created_by?: string
          file_import_id?: string | null
          id?: string
          origin?: string
          original_body?: string
          readable_text?: string
          source_description?: string
          source_kind?: string
          source_url?: string | null
          structure?: Json
          subject?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'reference_imports_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'reference_imports_file_import_fkey'
            columns: ['tenant_id', 'file_import_id']
            isOneToOne: false
            referencedRelation: 'email_file_imports'
            referencedColumns: ['tenant_id', 'id']
          },
          {
            foreignKeyName: 'reference_imports_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      render_reviews: {
        Row: {
          actor_id: string
          created_at: string
          decision: string
          feedback: string
          id: string
          render_id: string
          section: string
          tenant_id: string
        }
        Insert: {
          actor_id: string
          created_at?: string
          decision: string
          feedback: string
          id?: string
          render_id: string
          section: string
          tenant_id: string
        }
        Update: {
          actor_id?: string
          created_at?: string
          decision?: string
          feedback?: string
          id?: string
          render_id?: string
          section?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'render_reviews_actor_id_fkey'
            columns: ['actor_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'render_reviews_render_id_fkey'
            columns: ['render_id']
            isOneToOne: false
            referencedRelation: 'design_renders'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'render_reviews_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      result_digests: {
        Row: {
          created_at: string
          id: string
          local_date: string
          observed_at: string
          snapshot: Json
          tenant_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          local_date: string
          observed_at: string
          snapshot: Json
          tenant_id: string
        }
        Update: {
          created_at?: string
          id?: string
          local_date?: string
          observed_at?: string
          snapshot?: Json
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'result_digests_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      revenue_goals: {
        Row: {
          amount: number | null
          currency: string | null
          month: string
          revision: number
          tenant_id: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          amount?: number | null
          currency?: string | null
          month: string
          revision?: number
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          amount?: number | null
          currency?: string | null
          month?: string
          revision?: number
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'revenue_goals_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'revenue_goals_updated_by_fkey'
            columns: ['updated_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          }
        ]
      }
      section_renders: {
        Row: {
          build_id: string
          bytes: number | null
          created_at: string
          etag: string | null
          failure: string | null
          finished_at: string | null
          grid: Json | null
          height: number | null
          id: string
          origins: string[]
          path: string | null
          reference_grid: Json | null
          reference_path: string | null
          section: Json
          section_key: string
          state: string
          tenant_id: string
        }
        Insert: {
          build_id: string
          bytes?: number | null
          created_at?: string
          etag?: string | null
          failure?: string | null
          finished_at?: string | null
          grid?: Json | null
          height?: number | null
          id?: string
          origins: string[]
          path?: string | null
          reference_grid?: Json | null
          reference_path?: string | null
          section: Json
          section_key: string
          state?: string
          tenant_id: string
        }
        Update: {
          build_id?: string
          bytes?: number | null
          created_at?: string
          etag?: string | null
          failure?: string | null
          finished_at?: string | null
          grid?: Json | null
          height?: number | null
          id?: string
          origins?: string[]
          path?: string | null
          reference_grid?: Json | null
          reference_path?: string | null
          section?: Json
          section_key?: string
          state?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'section_renders_tenant_id_build_id_fkey'
            columns: ['tenant_id', 'build_id']
            isOneToOne: false
            referencedRelation: 'email_builds'
            referencedColumns: ['tenant_id', 'id']
          }
        ]
      }
      segment_registry: {
        Row: {
          account_id: string
          canonical_key: string
          created_at: string
          definition: string
          provider_id: string
          synthetic: boolean
          tenant_id: string
        }
        Insert: {
          account_id: string
          canonical_key: string
          created_at?: string
          definition: string
          provider_id: string
          synthetic?: boolean
          tenant_id: string
        }
        Update: {
          account_id?: string
          canonical_key?: string
          created_at?: string
          definition?: string
          provider_id?: string
          synthetic?: boolean
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'segment_registry_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      store_billing: {
        Row: {
          note: string | null
          status: string
          tenant_id: string
          trial_ends_at: string | null
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          note?: string | null
          status: string
          tenant_id: string
          trial_ends_at?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          note?: string | null
          status?: string
          tenant_id?: string
          trial_ends_at?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'store_billing_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: true
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'store_billing_updated_by_fkey'
            columns: ['updated_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          }
        ]
      }
      strategy_runs: {
        Row: {
          attempts: number
          created_at: string
          created_by: string
          error_code: string | null
          id: string
          lease_token: string | null
          lease_until: string | null
          offer_pick: Json | null
          plan: Json | null
          pulse: Json | null
          start_on: string
          state: string
          tenant_id: string
          updated_at: string
        }
        Insert: {
          attempts?: number
          created_at?: string
          created_by: string
          error_code?: string | null
          id?: string
          lease_token?: string | null
          lease_until?: string | null
          offer_pick?: Json | null
          plan?: Json | null
          pulse?: Json | null
          start_on: string
          state?: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          attempts?: number
          created_at?: string
          created_by?: string
          error_code?: string | null
          id?: string
          lease_token?: string | null
          lease_until?: string | null
          offer_pick?: Json | null
          plan?: Json | null
          pulse?: Json | null
          start_on?: string
          state?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'strategy_runs_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'strategy_runs_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      support_access: {
        Row: {
          ended_at: string | null
          ended_by: string | null
          ends_at: string
          id: string
          profile_id: string
          reason: string
          starts_at: string
          tenant_id: string
        }
        Insert: {
          ended_at?: string | null
          ended_by?: string | null
          ends_at: string
          id?: string
          profile_id: string
          reason: string
          starts_at?: string
          tenant_id: string
        }
        Update: {
          ended_at?: string | null
          ended_by?: string | null
          ends_at?: string
          id?: string
          profile_id?: string
          reason?: string
          starts_at?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'support_access_ended_by_fkey'
            columns: ['ended_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'support_access_profile_id_fkey'
            columns: ['profile_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'support_access_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      support_messages: {
        Row: {
          actor_id: string
          body: string
          created_at: string
          id: string
          tenant_id: string
          ticket_id: string
        }
        Insert: {
          actor_id: string
          body: string
          created_at?: string
          id?: string
          tenant_id: string
          ticket_id: string
        }
        Update: {
          actor_id?: string
          body?: string
          created_at?: string
          id?: string
          tenant_id?: string
          ticket_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'support_messages_actor_id_fkey'
            columns: ['actor_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'support_messages_tenant_id_ticket_id_fkey'
            columns: ['tenant_id', 'ticket_id']
            isOneToOne: false
            referencedRelation: 'support_tickets'
            referencedColumns: ['tenant_id', 'id']
          }
        ]
      }
      support_tickets: {
        Row: {
          category: string | null
          created_at: string
          creator_id: string
          id: string
          kind: string
          revision: number
          state: string
          subject: string
          tenant_id: string
          updated_at: string
        }
        Insert: {
          category?: string | null
          created_at?: string
          creator_id: string
          id?: string
          kind: string
          revision?: number
          state?: string
          subject: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          category?: string | null
          created_at?: string
          creator_id?: string
          id?: string
          kind?: string
          revision?: number
          state?: string
          subject?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'support_tickets_creator_id_fkey'
            columns: ['creator_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'support_tickets_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      tenant_invites: {
        Row: {
          accepted_at: string | null
          created_at: string
          email: string
          expires_at: string
          id: string
          invited_by: string
          revoked_at: string | null
          role: Database['public']['Enums']['tenant_role']
          tenant_id: string
          token_hash: string
          updated_at: string
        }
        Insert: {
          accepted_at?: string | null
          created_at?: string
          email: string
          expires_at: string
          id?: string
          invited_by: string
          revoked_at?: string | null
          role: Database['public']['Enums']['tenant_role']
          tenant_id: string
          token_hash: string
          updated_at?: string
        }
        Update: {
          accepted_at?: string | null
          created_at?: string
          email?: string
          expires_at?: string
          id?: string
          invited_by?: string
          revoked_at?: string | null
          role?: Database['public']['Enums']['tenant_role']
          tenant_id?: string
          token_hash?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'tenant_invites_invited_by_fkey'
            columns: ['invited_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'tenant_invites_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      tenant_memberships: {
        Row: {
          accepted_at: string | null
          created_at: string
          id: string
          invited_by: string | null
          profile_id: string
          role: Database['public']['Enums']['tenant_role']
          status: Database['public']['Enums']['membership_status']
          tenant_id: string
          updated_at: string
        }
        Insert: {
          accepted_at?: string | null
          created_at?: string
          id?: string
          invited_by?: string | null
          profile_id: string
          role?: Database['public']['Enums']['tenant_role']
          status?: Database['public']['Enums']['membership_status']
          tenant_id: string
          updated_at?: string
        }
        Update: {
          accepted_at?: string | null
          created_at?: string
          id?: string
          invited_by?: string | null
          profile_id?: string
          role?: Database['public']['Enums']['tenant_role']
          status?: Database['public']['Enums']['membership_status']
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'tenant_memberships_invited_by_fkey'
            columns: ['invited_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'tenant_memberships_profile_id_fkey'
            columns: ['profile_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'tenant_memberships_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      tenants: {
        Row: {
          created_at: string
          id: string
          name: string
          onboarding_state: Database['public']['Enums']['onboarding_state']
          slug: string
          status: Database['public']['Enums']['tenant_status']
          timezone: string
          timezone_source: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          name: string
          onboarding_state?: Database['public']['Enums']['onboarding_state']
          slug: string
          status?: Database['public']['Enums']['tenant_status']
          timezone?: string
          timezone_source?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          onboarding_state?: Database['public']['Enums']['onboarding_state']
          slug?: string
          status?: Database['public']['Enums']['tenant_status']
          timezone?: string
          timezone_source?: string
          updated_at?: string
        }
        Relationships: []
      }
      usage_reservations: {
        Row: {
          actual_micro: number | null
          created_at: string
          cycle_id: string
          estimate_micro: number
          expires_at: string
          feature: string
          id: string
          local_date: string
          operation_id: string
          state: string
          tenant_id: string
        }
        Insert: {
          actual_micro?: number | null
          created_at?: string
          cycle_id: string
          estimate_micro: number
          expires_at?: string
          feature: string
          id?: string
          local_date: string
          operation_id: string
          state?: string
          tenant_id: string
        }
        Update: {
          actual_micro?: number | null
          created_at?: string
          cycle_id?: string
          estimate_micro?: number
          expires_at?: string
          feature?: string
          id?: string
          local_date?: string
          operation_id?: string
          state?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'usage_reservations_tenant_id_cycle_id_fkey'
            columns: ['tenant_id', 'cycle_id']
            isOneToOne: false
            referencedRelation: 'package_cycles'
            referencedColumns: ['tenant_id', 'id']
          }
        ]
      }
      verified_design_uploads: {
        Row: {
          assignment_id: string
          byte_size: number
          created_at: string
          media_type: string
          sha256: string
          storage_path: string
          tenant_id: string
          uploaded_by: string
        }
        Insert: {
          assignment_id: string
          byte_size: number
          created_at?: string
          media_type: string
          sha256: string
          storage_path: string
          tenant_id: string
          uploaded_by: string
        }
        Update: {
          assignment_id?: string
          byte_size?: number
          created_at?: string
          media_type?: string
          sha256?: string
          storage_path?: string
          tenant_id?: string
          uploaded_by?: string
        }
        Relationships: [
          {
            foreignKeyName: 'verified_design_uploads_tenant_id_assignment_id_fkey'
            columns: ['tenant_id', 'assignment_id']
            isOneToOne: false
            referencedRelation: 'designer_assignments'
            referencedColumns: ['tenant_id', 'id']
          },
          {
            foreignKeyName: 'verified_design_uploads_uploaded_by_fkey'
            columns: ['uploaded_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          }
        ]
      }
      verified_render_uploads: {
        Row: {
          byte_size: number
          created_at: string
          job_id: string
          section: string
          sha256: string
          storage_path: string
          tenant_id: string
        }
        Insert: {
          byte_size: number
          created_at?: string
          job_id: string
          section: string
          sha256: string
          storage_path: string
          tenant_id: string
        }
        Update: {
          byte_size?: number
          created_at?: string
          job_id?: string
          section?: string
          sha256?: string
          storage_path?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'verified_render_uploads_job_id_fkey'
            columns: ['job_id']
            isOneToOne: false
            referencedRelation: 'job_runs'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'verified_render_uploads_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      workspace_connections: {
        Row: {
          account_country: string | null
          account_currency: string | null
          account_label: string | null
          account_timezone: string | null
          account_website: string | null
          connected_at: string | null
          credential_hint: string | null
          fixture_account: string
          folder_id: string | null
          last_error: string | null
          last_sync_at: string | null
          mode: string
          provider: string
          read_only: boolean
          revision: number
          shop_domain: string | null
          status: string
          template_count: number | null
          tenant_id: string
          updated_at: string
        }
        Insert: {
          account_country?: string | null
          account_currency?: string | null
          account_label?: string | null
          account_timezone?: string | null
          account_website?: string | null
          connected_at?: string | null
          credential_hint?: string | null
          fixture_account: string
          folder_id?: string | null
          last_error?: string | null
          last_sync_at?: string | null
          mode?: string
          provider: string
          read_only?: boolean
          revision?: number
          shop_domain?: string | null
          status: string
          template_count?: number | null
          tenant_id: string
          updated_at?: string
        }
        Update: {
          account_country?: string | null
          account_currency?: string | null
          account_label?: string | null
          account_timezone?: string | null
          account_website?: string | null
          connected_at?: string | null
          credential_hint?: string | null
          fixture_account?: string
          folder_id?: string | null
          last_error?: string | null
          last_sync_at?: string | null
          mode?: string
          provider?: string
          read_only?: boolean
          revision?: number
          shop_domain?: string | null
          status?: string
          template_count?: number | null
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'workspace_connections_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
      workspace_events: {
        Row: {
          actor_id: string | null
          created_at: string
          detail: Json
          entity_id: string | null
          id: string
          kind: string
          tenant_id: string
        }
        Insert: {
          actor_id?: string | null
          created_at?: string
          detail?: Json
          entity_id?: string | null
          id?: string
          kind: string
          tenant_id: string
        }
        Update: {
          actor_id?: string | null
          created_at?: string
          detail?: Json
          entity_id?: string | null
          id?: string
          kind?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'workspace_events_actor_id_fkey'
            columns: ['actor_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'workspace_events_tenant_id_fkey'
            columns: ['tenant_id']
            isOneToOne: false
            referencedRelation: 'tenants'
            referencedColumns: ['id']
          }
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      accept_platform_admin_invite: {
        Args: never
        Returns: Database['public']['Enums']['platform_admin_role']
      }
      accept_team_invite: { Args: { invite: string }; Returns: string }
      active_agent_prompts: {
        Args: never
        Returns: {
          agent: string
          code_version: string
          instructions: string
          n: number
          purpose: string
        }[]
      }
      add_campaign_note: {
        Args: { body: string; t: string; target_id: string }
        Returns: undefined
      }
      add_discount_code: {
        Args: { code: string; expires_at: string; percent: number; t: string }
        Returns: string
      }
      add_email_upload: {
        Args: {
          byte_size: number
          design: string
          file_kind: string
          missing?: Json
          name: string
          pictures?: Json
          request: string
          sha256: string
          t: string
        }
        Returns: {
          id: string
          state: string
        }[]
      }
      add_guideline_file: {
        Args: {
          bytes: number
          file: string
          name: string
          pages: number
          sha256: string
          t: string
        }
        Returns: string
      }
      add_holiday: {
        Args: { event_date: string; name: string; notes: string; t: string }
        Returns: string
      }
      add_memory_rule: { Args: { r: Json }; Returns: string }
      admin_add_member: {
        Args: {
          email: string
          role: Database['public']['Enums']['tenant_role']
          store: string
        }
        Returns: string
      }
      admin_ai_usage: { Args: { days?: number }; Returns: Json }
      admin_assign_inbox_message: {
        Args: { brand: string; message: string }
        Returns: string
      }
      admin_assign_sender: {
        Args: { brand: string; sender: string }
        Returns: number
      }
      admin_audit_log: {
        Args: { before_id?: number; max_rows?: number; store?: string }
        Returns: Json
      }
      admin_change_invite: {
        Args: { invite: string; renew: boolean }
        Returns: undefined
      }
      admin_change_member: {
        Args: {
          membership: string
          role: Database['public']['Enums']['tenant_role']
          status: Database['public']['Enums']['membership_status']
        }
        Returns: undefined
      }
      admin_create_store: {
        Args: {
          name: string
          owner_email: string
          slug: string
          timezone: string
        }
        Returns: string
      }
      admin_end_support: { Args: { store: string }; Returns: undefined }
      admin_fallback_log: {
        Args: { max_rows?: number }
        Returns: {
          agent: string
          attempts: number
          campaign_id: string
          created_at: string
          detail: Json
          fallback: string
          id: string
          last_seen_at: string
          occurrences: number
          reason: string
          reason_code: string
          workspace: string
        }[]
      }
      admin_fix_block: {
        Args: { block: string; new_family: string; shown: string }
        Returns: undefined
      }
      admin_followed_brands: {
        Args: never
        Returns: {
          approved: number
          brand_name: string
          capture_id: string
          domain: string
          pending_since: string
          subscription_status: string
          workspaces: Json
        }[]
      }
      admin_inbox_brand_counts: {
        Args: never
        Returns: {
          capture_id: string
          emails: number
          senders: string[]
        }[]
      }
      admin_inbox_senders: {
        Args: never
        Returns: {
          brands: string[]
          emails: number
          last_received_at: string
          sender: string
          synthetic: boolean
          waiting: number
        }[]
      }
      admin_klaviyo_health: { Args: never; Returns: Json }
      admin_label_section: {
        Args: { block_type: string; section: string }
        Returns: undefined
      }
      admin_library_blocks: {
        Args: { kind_filter?: string; page?: number; state?: string }
        Returns: Json
      }
      admin_plans: { Args: never; Returns: Json }
      admin_prompt: { Args: { agent_name: string }; Returns: Json }
      admin_prompts: { Args: never; Returns: Json }
      admin_retire_block: {
        Args: { block: string; retire: boolean; shown: string; why: string }
        Returns: undefined
      }
      admin_save_inbox_brand: {
        Args: {
          alias: string
          brand_domain: string
          brand_niche: string
          name: string
          senders?: string[]
        }
        Returns: string
      }
      admin_save_plan: {
        Args: {
          active: boolean
          allocation_micro: number
          cycle_days: number
          daily_micro: number
          description: string
          emails_per_month: number
          plan: string
          plan_name: string
          price_minor: number
          revision: number
          trial_days: number
        }
        Returns: string
      }
      admin_save_prompt: {
        Args: {
          agent_name: string
          code_version: string
          instructions: string
          note: string
          purpose: string
          shown: string
        }
        Returns: number
      }
      admin_set_ai_daily_cap: { Args: { cap: number }; Returns: undefined }
      admin_set_best_pick: {
        Args: { email: string; note: string }
        Returns: undefined
      }
      admin_set_email_format: {
        Args: { email: string; format: string }
        Returns: undefined
      }
      admin_set_email_removed: {
        Args: { email: string; removed: boolean }
        Returns: undefined
      }
      admin_set_store_billing: {
        Args: {
          billing: string
          note: string
          store: string
          trial_days: number
        }
        Returns: undefined
      }
      admin_set_store_plan: {
        Args: {
          billing: string
          note: string
          plan: string
          shown_cycle: string
          store: string
          trial_days: number
        }
        Returns: undefined
      }
      admin_set_user_status: {
        Args: {
          person: string
          status: Database['public']['Enums']['profile_status']
        }
        Returns: undefined
      }
      admin_start_support: {
        Args: { hours: number; reason: string; store: string }
        Returns: string
      }
      admin_store: { Args: { store: string }; Returns: Json }
      admin_stores: { Args: never; Returns: Json }
      admin_support_visits: { Args: { store: string }; Returns: Json }
      admin_team: { Args: never; Returns: Json }
      admin_unset_best_pick: { Args: { email: string }; Returns: undefined }
      admin_update_store: {
        Args: {
          name: string
          status: Database['public']['Enums']['tenant_status']
          store: string
          timezone: string
        }
        Returns: undefined
      }
      admin_use_prompt: {
        Args: { agent_name: string; shown: string; version: string }
        Returns: undefined
      }
      admin_users: {
        Args: { max_rows?: number; search?: string }
        Returns: Json
      }
      admit_email_file_upload: {
        Args: { input: Json; request_key: string; t: string }
        Returns: {
          import_id: string
          needs_upload: boolean
          state: string
          storage_path: string
        }[]
      }
      advance_inbox_cursor: {
        Args: {
          job: string
          last_seen: number
          lease: string
          uid_validity: number
        }
        Returns: undefined
      }
      advance_optimizer_clock: {
        Args: { observed_at: string; sweep: string; t: string }
        Returns: number
      }
      advance_results_clock: {
        Args: { observed_at: string; t: string }
        Returns: number
      }
      apply_brand_suggestion: {
        Args: {
          expected_revision: number
          section: string
          suggestion: Json
          t: string
        }
        Returns: number
      }
      approve_brand: {
        Args: { expected_revision: number; t: string }
        Returns: undefined
      }
      approve_brand_kit: {
        Args: { expected_revision: number; t: string }
        Returns: undefined
      }
      approve_calendar: {
        Args: { expected_revision: number; t: string; target_id: string }
        Returns: undefined
      }
      approve_copy: {
        Args: { campaign: string; expected_revision: number; t: string }
        Returns: undefined
      }
      approve_copy_batch: {
        Args: { batch: string; t: string }
        Returns: number
      }
      approve_optimizer: {
        Args: { expected_revision: number; sweep: string; t: string }
        Returns: undefined
      }
      approve_plan: { Args: { plan: string; t: string }; Returns: undefined }
      ask_fixture_gros: {
        Args: {
          campaign: string
          chat: string
          intent?: string
          question: string
          t: string
          value?: string
        }
        Returns: string
      }
      assign_campaign: {
        Args: {
          campaign: string
          designer: string
          expected_copy: number
          t: string
        }
        Returns: string
      }
      assign_fixture_package: {
        Args: { package: string; t: string }
        Returns: string
      }
      assignable_designers: {
        Args: { t: string }
        Returns: {
          id: string
          name: string
        }[]
      }
      assignment_brief: { Args: { assignment: string }; Returns: Json }
      begin_asset_import: {
        Args: { key: string; source: string; t: string }
        Returns: string
      }
      begin_confirmation_click: {
        Args: { host: string; job: string; lease: string }
        Returns: boolean
      }
      begin_email_dispatch: {
        Args: {
          estimate: number
          job: string
          lease: string
          model: string
          prompt_version: string
          provider: string
        }
        Returns: string
      }
      begin_gros_turn: {
        Args: {
          campaign?: string
          chat?: string
          question: string
          request: string
          t: string
        }
        Returns: Json
      }
      begin_gros_turn_with_files: {
        Args: {
          campaign?: string
          chat?: string
          files: string[]
          question: string
          request: string
          t: string
        }
        Returns: Json
      }
      begin_klaviyo_key_check: { Args: { t: string }; Returns: undefined }
      begin_klaviyo_mcp_oauth: {
        Args: { actor: string; payload: Json; state_hash: string; t: string }
        Returns: undefined
      }
      brand_book_writes_waiting: { Args: never; Returns: number }
      change_fixture_profile_evidence: {
        Args: {
          bounce: boolean
          consent: string
          expected_revision: number
          profile: string
          recent_order: boolean
          spam: boolean
          t: string
        }
        Returns: undefined
      }
      change_platform_admin: {
        Args: {
          active: boolean
          profile: string
          role: Database['public']['Enums']['platform_admin_role']
        }
        Returns: undefined
      }
      change_team_member: {
        Args: {
          expected_at: string
          membership: string
          role: Database['public']['Enums']['tenant_role']
          status: Database['public']['Enums']['membership_status']
          t: string
        }
        Returns: undefined
      }
      check_pending_subscriptions: { Args: never; Returns: number }
      claim_brand_book_write: {
        Args: { t?: string }
        Returns: {
          attempt: number
          available_at: string
          campaign_id: string | null
          checkpoint: Json
          created_at: string
          created_by: string
          error_code: string | null
          failure_class: string | null
          id: string
          idempotency_key: string
          input: Json
          kind: string
          lease_token: string | null
          lease_until: string | null
          max_attempts: number
          status: string
          tenant_id: string
          updated_at: string
        }[]
        SetofOptions: {
          from: '*'
          to: 'job_runs'
          isOneToOne: false
          isSetofReturn: true
        }
      }
      claim_customer_insights_read: { Args: { t: string }; Returns: string }
      claim_email_build: {
        Args: { target?: string }
        Returns: {
          email: Json
          id: string
          lease_token: string
          planned: Json
          progress: Json
          push_key: string
          run_id: string
          slot: number
          start_on: string
          state: string
          step: string
          tenant_id: string
          timezone: string
        }[]
      }
      claim_email_copy: {
        Args: never
        Returns: {
          attempt: number
          id: string
          lease_token: string
          subject_key: string
        }[]
      }
      claim_email_file_import: {
        Args: { import: string; t: string }
        Returns: {
          actor: string
          attempt: number
          byte_size: number
          file_kind: string
          file_name: string
          job_id: string
          lease_token: string
          sha256: string
          storage_path: string
          title: string
        }[]
      }
      claim_email_generation: {
        Args: { generation: string; t: string }
        Returns: {
          actor: string
          attempt: number
          brand_revision: number
          generation_id: string
          job_id: string
          lease_token: string
          options: Json
          result_id: string
          source_id: string
        }[]
      }
      claim_email_upload: {
        Args: never
        Returns: {
          attempt: number
          design: string
          html_etag: string
          id: string
          lease_token: string
          pictures: number
          subject_key: string
          tenant_id: string
        }[]
      }
      claim_gros_turn: { Args: { turn: string }; Returns: Json }
      claim_gros_turn_base: { Args: { turn: string }; Returns: Json }
      claim_gros_work: { Args: { work: string }; Returns: Json }
      claim_job: {
        Args: { t: string }
        Returns: {
          attempt: number
          available_at: string
          campaign_id: string | null
          checkpoint: Json
          created_at: string
          created_by: string
          error_code: string | null
          failure_class: string | null
          id: string
          idempotency_key: string
          input: Json
          kind: string
          lease_token: string | null
          lease_until: string | null
          max_attempts: number
          status: string
          tenant_id: string
          updated_at: string
        }[]
        SetofOptions: {
          from: '*'
          to: 'job_runs'
          isOneToOne: false
          isSetofReturn: true
        }
      }
      claim_klaviyo_result: {
        Args: { build: string; fresh?: number; t: string }
        Returns: {
          build_id: string
          campaign_id: string
          changed: boolean
          checked_at: string | null
          clicks: Json
          complete: boolean
          context: Json
          created_at: string
          design_changed: boolean
          design_evidence: Json | null
          final: boolean
          lease_token: string | null
          lease_until: string | null
          message_id: string | null
          next_check_at: string
          paused: string | null
          planned: Json
          pulls: number
          results: Json
          results_at: string | null
          run_id: string
          sample: boolean
          scheduled_for: string | null
          send_strategy: string | null
          sent_at: string | null
          slot: number
          status: string
          tenant_id: string
          updated_at: string
        }[]
        SetofOptions: {
          from: '*'
          to: 'klaviyo_email_results'
          isOneToOne: false
          isSetofReturn: true
        }
      }
      claim_klaviyo_results: {
        Args: { lim?: number }
        Returns: {
          build_id: string
          campaign_id: string
          changed: boolean
          checked_at: string | null
          clicks: Json
          complete: boolean
          context: Json
          created_at: string
          design_changed: boolean
          design_evidence: Json | null
          final: boolean
          lease_token: string | null
          lease_until: string | null
          message_id: string | null
          next_check_at: string
          paused: string | null
          planned: Json
          pulls: number
          results: Json
          results_at: string | null
          run_id: string
          sample: boolean
          scheduled_for: string | null
          send_strategy: string | null
          sent_at: string | null
          slot: number
          status: string
          tenant_id: string
          updated_at: string
        }[]
        SetofOptions: {
          from: '*'
          to: 'klaviyo_email_results'
          isOneToOne: false
          isSetofReturn: true
        }
      }
      claim_library_blocks: {
        Args: never
        Returns: {
          attempt: number
          blueprint: Json
          id: string
          lease_token: string
          subject_key: string
          tenant_id: string
        }[]
      }
      claim_notification_emails: {
        Args: { lim?: number }
        Returns: {
          href: string
          kind: string
          message: string
          notification_id: string
          recipient_id: string
          tenant_id: string
        }[]
      }
      claim_platform_job: {
        Args: { kinds: string[]; subject?: string }
        Returns: {
          attempt: number
          context: Json
          id: string
          kind: string
          lease_token: string
          subject_key: string
        }[]
      }
      claim_site_reading: {
        Args: never
        Returns: {
          attempt: number
          available_at: string
          campaign_id: string | null
          checkpoint: Json
          created_at: string
          created_by: string
          error_code: string | null
          failure_class: string | null
          id: string
          idempotency_key: string
          input: Json
          kind: string
          lease_token: string | null
          lease_until: string | null
          max_attempts: number
          status: string
          tenant_id: string
          updated_at: string
        }[]
        SetofOptions: {
          from: '*'
          to: 'job_runs'
          isOneToOne: false
          isSetofReturn: true
        }
      }
      claim_source_reading: {
        Args: never
        Returns: {
          attempt: number
          available_at: string
          campaign_id: string | null
          checkpoint: Json
          created_at: string
          created_by: string
          error_code: string | null
          failure_class: string | null
          id: string
          idempotency_key: string
          input: Json
          kind: string
          lease_token: string | null
          lease_until: string | null
          max_attempts: number
          status: string
          tenant_id: string
          updated_at: string
        }[]
        SetofOptions: {
          from: '*'
          to: 'job_runs'
          isOneToOne: false
          isSetofReturn: true
        }
      }
      claim_strategy_run: {
        Args: { target?: string }
        Returns: {
          id: string
          lease_token: string
          offer_pick: Json
          pulse: Json
          start_on: string
          state: string
          tenant_id: string
        }[]
      }
      claim_studio_build: {
        Args: { target?: string }
        Returns: {
          email: Json
          id: string
          lease_token: string
          planned: Json
          progress: Json
          push_key: string
          run_id: string
          slot: number
          start_on: string
          state: string
          step: string
          tenant_id: string
          timezone: string
        }[]
      }
      clean_email_copy: { Args: { build: string }; Returns: undefined }
      clear_klaviyo_design_change: {
        Args: { build: string; reason: string }
        Returns: undefined
      }
      complete_asset_import: {
        Args: { import_id: string; t: string }
        Returns: undefined
      }
      confirm_fixture_sent: {
        Args: { delivery: string; observed_at: string; t: string }
        Returns: undefined
      }
      confirm_gros_work: {
        Args: { expected: number; t: string; work: string }
        Returns: undefined
      }
      connect_klaviyo_live: {
        Args: {
          account_country?: string
          account_currency?: string
          account_label: string
          account_timezone?: string
          account_website?: string
          api_key: string
          api_revision: string
          credential_hint: string
          klaviyo_account_id: string
          later_missing?: string[]
          t: string
        }
        Returns: number
      }
      connect_sample_provider: {
        Args: {
          account_country?: string
          account_currency?: string
          account_label: string
          account_timezone?: string
          account_website?: string
          credential_hint: string
          provider: string
          shop_domain?: string
          t: string
          template_count?: number
        }
        Returns: number
      }
      consume_klaviyo_mcp_oauth: {
        Args: { actor: string; state_hash: string; t: string }
        Returns: Json
      }
      correct_asset: {
        Args: {
          asset: string
          category: string
          expected_revision: number
          product?: string
          t: string
          variant?: string
        }
        Returns: undefined
      }
      correct_brand_book: {
        Args: {
          book_action: string
          book_original: string
          book_section: string
          book_value: string
          t: string
        }
        Returns: string
      }
      correct_brand_book_at: {
        Args: { corrections: Json; expected_version: number; t: string }
        Returns: number
      }
      create_conversation: {
        Args: { t: string; title: string; visibility?: string }
        Returns: string
      }
      create_delivery_package: {
        Args: {
          campaign: string
          expected_revision: number
          settings: Json
          t: string
        }
        Returns: string
      }
      create_email_build: {
        Args: {
          mode?: string
          reference?: string
          run: string
          slot: number
          t: string
          upload?: string
        }
        Returns: string
      }
      create_email_result: {
        Args: {
          import_id: string
          mode: string
          options?: Json
          request_key: string
          t: string
        }
        Returns: string
      }
      create_first_draft: {
        Args: {
          input: Json
          request_key: string
          source: string
          source_id?: string
          t: string
        }
        Returns: string
      }
      create_offer: {
        Args: {
          conditions: string
          depth_percent: number
          ends_at: string
          kind: string
          label: string
          starts_at: string
          t: string
        }
        Returns: string
      }
      create_product: {
        Args: {
          price_minor: number
          stock: number
          t: string
          title: string
          url: string
        }
        Returns: string
      }
      create_tenant_workspace: {
        Args: {
          workspace_name: string
          workspace_slug: string
          workspace_timezone?: string
        }
        Returns: string
      }
      decide_chat_proposal: {
        Args: {
          decision: string
          expected_hash: string
          proposal: string
          t: string
        }
        Returns: undefined
      }
      defer_platform_job: {
        Args: {
          delay_seconds: number
          job: string
          lease: string
          reason: string
        }
        Returns: undefined
      }
      define_fixture_package: {
        Args: { allocation: number; daily: number; name: string }
        Returns: string
      }
      delete_email_upload: {
        Args: { t: string; upload: string }
        Returns: string
      }
      delete_holiday: {
        Args: { expected_revision: number; holiday_id: string; t: string }
        Returns: undefined
      }
      design_escalation_operations: {
        Args: never
        Returns: {
          assignment_id: string
          campaign_id: string
          can_escalate: boolean
          design_revision: number
          due_at: string
          escalation_id: string
          issue_state: string
          reason: string
          sla_overdue: boolean
          tenant_id: string
          title: string
        }[]
      }
      design_operations: {
        Args: never
        Returns: {
          assignment_id: string
          campaign_id: string
          copy_revision: number
          design_state: string
          designer_id: string
          due_at: string
          tenant_id: string
          title: string
        }[]
      }
      discard_gros_file: { Args: { file: string; t: string }; Returns: string }
      disconnect_klaviyo_mcp: { Args: { t: string }; Returns: undefined }
      draft_from_structure: {
        Args: { input: Json; source: string; source_id: string; t: string }
        Returns: string
      }
      edit_gros_work: {
        Args: { expected: number; proposal: Json; t: string; work: string }
        Returns: undefined
      }
      email_upload_jobs_waiting: { Args: never; Returns: number }
      email_upload_room: { Args: { t: string }; Returns: string }
      email_uploads_to_clean: {
        Args: { n?: number }
        Returns: {
          folder: string
          id: string
        }[]
      }
      end_store_support: { Args: { store: string }; Returns: number }
      enqueue_cancel: {
        Args: { campaign: string; expected_revision: number; t: string }
        Returns: string
      }
      enqueue_copy: {
        Args: { campaign: string; expected_revision: number; t: string }
        Returns: string
      }
      enqueue_daily_result_digest: { Args: { t: string }; Returns: undefined }
      enqueue_delivery: {
        Args: { expected_revision: number; package: string; t: string }
        Returns: string
      }
      enqueue_health_check: { Args: { t: string }; Returns: undefined }
      enqueue_inbox_poll: { Args: { mailbox: string }; Returns: string }
      enqueue_l1_delivery: {
        Args: {
          expected_revision: number
          package: string
          policy_revision: number
          t: string
        }
        Returns: string
      }
      enqueue_learning: { Args: { t: string }; Returns: string }
      enqueue_onboarding_job: {
        Args: { input?: Json; kind: string; t: string }
        Returns: string
      }
      enqueue_plan: {
        Args: { audience: string; starts_at: string; t: string }
        Returns: string
      }
      enqueue_reference_job: {
        Args: { kind: string; subscription?: string; t: string }
        Returns: string
      }
      enqueue_render: {
        Args: {
          campaign: string
          expected_copy: number
          expected_design: number
          source?: string
          source_id?: string
          t: string
        }
        Returns: string
      }
      enqueue_review_reminders: { Args: { t: string }; Returns: string }
      escalate_design: {
        Args: {
          campaign: string
          category: string
          expected_design: number
          reason: string
          t: string
        }
        Returns: string
      }
      fail_customer_insights_read: {
        Args: { reason: string; t: string; token: string }
        Returns: undefined
      }
      fail_email_file_import: {
        Args: { failure: Json; job: string; lease: string }
        Returns: string
      }
      fail_email_generation: {
        Args: { failure: Json; job: string; lease: string }
        Returns: string
      }
      fail_email_render: {
        Args: { failure: string; job: string; lease: string }
        Returns: undefined
      }
      fail_email_step: {
        Args: {
          build: string
          code: string
          final?: boolean
          lease: string
          retry_after_seconds?: number
        }
        Returns: string
      }
      fail_job: {
        Args: { failure: string; job: string; lease: string }
        Returns: undefined
      }
      fail_platform_job: {
        Args: {
          error_code: string
          failure: string
          job: string
          lease: string
        }
        Returns: undefined
      }
      fail_section_render: {
        Args: { failure: string; job: string; lease: string }
        Returns: undefined
      }
      fail_strategy_step: {
        Args: { code: string; final?: boolean; lease: string; run: string }
        Returns: string
      }
      finalize_email_file_upload: {
        Args: { import: string; t: string }
        Returns: string
      }
      find_block_variants: {
        Args: { keys: string[] }
        Returns: {
          fingerprint: string
          variant_id: string
        }[]
      }
      finish_brand_book_write: {
        Args: {
          based_on: number
          content: Json
          job: string
          lease: string
          written_by: string
        }
        Returns: number
      }
      finish_capture_job: {
        Args: { job: string; lease: string; output: Json }
        Returns: undefined
      }
      finish_copy_job: {
        Args: { job: string; lease: string; output: Json }
        Returns: undefined
      }
      finish_delivery_job: {
        Args: { job: string; lease: string }
        Returns: undefined
      }
      finish_email_build: {
        Args: { build: string; lease: string; result: Json }
        Returns: undefined
      }
      finish_email_file_import: {
        Args: { job: string; lease: string; output: Json }
        Returns: string
      }
      finish_email_generation: {
        Args: { job: string; lease: string; output: Json; usage: Json }
        Returns: number
      }
      finish_email_push: {
        Args: {
          build: string
          campaign: string
          lease: string
          sample: boolean
        }
        Returns: undefined
      }
      finish_email_step: {
        Args: { build: string; done: string; lease: string; output: Json }
        Returns: string
      }
      finish_email_upload: {
        Args: { html_size: number; t: string; upload: string }
        Returns: string
      }
      finish_health_check: {
        Args: { job: string; lease: string }
        Returns: undefined
      }
      finish_learning_job: {
        Args: { job: string; lease: string }
        Returns: undefined
      }
      finish_onboarding_job: {
        Args: { job: string; lease: string; output: Json }
        Returns: undefined
      }
      finish_optimizer_job: {
        Args: { job: string; lease: string; output: Json }
        Returns: undefined
      }
      finish_plan_job: {
        Args: { job: string; lease: string; output: Json }
        Returns: string
      }
      finish_platform_job: {
        Args: { job: string; lease: string; outcome?: Json }
        Returns: undefined
      }
      finish_playbook_job: {
        Args: { job: string; lease: string; output: Json }
        Returns: undefined
      }
      finish_reminder_job: {
        Args: { job: string; lease: string }
        Returns: undefined
      }
      finish_render_job: {
        Args: { job: string; lease: string; output: Json }
        Returns: string
      }
      finish_result_digest: {
        Args: { job: string; lease: string }
        Returns: undefined
      }
      finish_result_job: {
        Args: { job: string; lease: string; output: Json }
        Returns: string
      }
      finish_strategy_plan: {
        Args: { lease: string; result: Json; run: string }
        Returns: undefined
      }
      finish_strategy_pulse: {
        Args: { lease: string; result: Json; run: string }
        Returns: undefined
      }
      fixture_copy_preference: {
        Args: { campaign: string; t: string }
        Returns: Json
      }
      fixture_delivery_command: {
        Args: { command: string; job: string; lease: string }
        Returns: Json
      }
      fixture_fault_probe: {
        Args: { job: string; lease: string; stage: string }
        Returns: string
      }
      fixture_optimizer_payload: {
        Args: { job: string; lease: string }
        Returns: Json
      }
      fixture_result_payload: {
        Args: {
          delivery: string
          job: string
          lease: string
          window_key: string
        }
        Returns: Json
      }
      fixture_usage_summary: {
        Args: { t: string }
        Returns: {
          day_micro: number
          feature: string
          held_micro: number
          used_micro: number
        }[]
      }
      flag_inbox_message: {
        Args: {
          confirm_url?: string
          job: string
          lease: string
          message_key: string
          signal?: string
          text_part?: string
        }
        Returns: Json
      }
      gros_file_access: { Args: { file: string; t: string }; Returns: Json }
      gros_file_for_turn: {
        Args: { chat: string; file: string; t: string }
        Returns: Json
      }
      gros_turn_files: { Args: { turn: string }; Returns: Json }
      gros_turn_status: { Args: { t: string; turn: string }; Returns: Json }
      gros_work_for_turn: {
        Args: { chat: string; t: string; work: string }
        Returns: Json
      }
      gros_work_list: { Args: { t: string }; Returns: Json }
      gros_work_status: { Args: { t: string; work: string }; Returns: Json }
      gros_work_version: {
        Args: { t: string; version: number; work: string }
        Returns: Json
      }
      hide_competitor: {
        Args: { capture: string; t: string }
        Returns: undefined
      }
      import_pasted_reference: {
        Args: { input: Json; request_key: string; t: string }
        Returns: string
      }
      install_optimizer_fixture: { Args: { t: string }; Returns: undefined }
      invite_platform_admin: {
        Args: {
          email: string
          role: Database['public']['Enums']['platform_admin_role']
        }
        Returns: string
      }
      invite_team: {
        Args: {
          email: string
          role: Database['public']['Enums']['tenant_role']
          t: string
        }
        Returns: string
      }
      klaviyo_api_key: { Args: { t: string }; Returns: string }
      klaviyo_mcp_connection_status: { Args: { t: string }; Returns: Json }
      klaviyo_mcp_status: { Args: { t: string }; Returns: boolean }
      klaviyo_results_waiting: { Args: never; Returns: number }
      known_library_blocks: {
        Args: { prints: string[]; t: string }
        Returns: string[]
      }
      library_block_counts: {
        Args: never
        Returns: {
          blocks: number
          kind: string
          quality: string
          reused: number
          source: string
          two_brands: number
          uses: number
        }[]
      }
      library_block_jobs_waiting: { Args: never; Returns: number }
      library_blocks_check: {
        Args: { blocks: string[]; t: string }
        Returns: {
          emails: Json
          geometry_message: string
          geometry_upload: string
          id: string
          tenant_id: string
        }[]
      }
      library_blocks_for: {
        Args: { t: string; with_hidden?: boolean }
        Returns: {
          brands: number
          email_types: string[]
          emails: Json
          facts: Json
          hidden: boolean
          id: string
          kind: string
          tenant_id: string
          uses: number
          width: number
        }[]
      }
      mark_email_example: {
        Args: { message_id: string; reason: string; t: string; verdict: string }
        Returns: string
      }
      mark_notifications_read: {
        Args: { ids?: string[]; t: string }
        Returns: number
      }
      my_pending_invites: {
        Args: never
        Returns: {
          id: string
          role: Database['public']['Enums']['tenant_role']
          tenant_name: string
        }[]
      }
      open_support_ticket: {
        Args: { body: string; kind: string; subject: string; t: string }
        Returns: string
      }
      operator_diagnostics: { Args: never; Returns: Json }
      park_email_copy: {
        Args: { job: string; lease: string }
        Returns: undefined
      }
      pause_source_reading: {
        Args: { job: string; lease: string; reason: string; seconds?: number }
        Returns: undefined
      }
      pick_strategy_offers: {
        Args: { pick: Json; run: string; t: string }
        Returns: undefined
      }
      pin_memory_rule: {
        Args: {
          expected_revision: number
          pinned: boolean
          rule: string
          t: string
        }
        Returns: number
      }
      platform_ai_usage_today: {
        Args: never
        Returns: {
          cap_micro: number
          reserved_micro: number
          spent_micro: number
        }[]
      }
      prepare_copy_review: {
        Args: { t: string; week: string }
        Returns: string
      }
      prepare_l2_silence: {
        Args: { campaign: string; expected_copy: number; t: string }
        Returns: string
      }
      preview_optimizer: {
        Args: { observed_at: string; t: string }
        Returns: string
      }
      purge_email_upload: { Args: { upload: string }; Returns: boolean }
      queue_brand_book_write_as_worker: {
        Args: { cause: string; ref: string; t: string }
        Returns: string
      }
      queue_ready_l1: { Args: { t: string }; Returns: number }
      queue_weekly_copy: { Args: { t: string; week: string }; Returns: number }
      read_klaviyo_mcp_connection: { Args: { t: string }; Returns: Json }
      reconcile_fixture_usage: {
        Args: { actual: number; reservation: string; t: string }
        Returns: undefined
      }
      record_ad_findings: {
        Args: {
          ads: Json
          findings: Json
          job: string
          lease: string
          live: boolean
          summary: Json
        }
        Returns: Json
      }
      record_agent_run: { Args: { run: Json }; Returns: string }
      record_asset_upload: {
        Args: {
          actor: string
          byte_size: number
          filename: string
          hash: string
          media_type: string
          path: string
          source: string
          t: string
        }
        Returns: string
      }
      record_block_variants: {
        Args: { job: string; lease: string; sections: Json }
        Returns: Json
      }
      record_catalog_reading: {
        Args: {
          findings: Json
          job: string
          lease: string
          live: boolean
          products: Json
          summary: Json
        }
        Returns: Json
      }
      record_confirmation_click: {
        Args: {
          final_host?: string
          host: string
          http_status?: number
          job: string
          lease: string
          outcome: string
        }
        Returns: Json
      }
      record_customer_insights: {
        Args: { insights: Json; t: string; token: string }
        Returns: undefined
      }
      record_design_upload: {
        Args: {
          actor: string
          assignment: string
          byte_size: number
          hash: string
          media_type: string
          path: string
        }
        Returns: undefined
      }
      record_email_copy: {
        Args: { failure?: string; job: string; lease: string; result?: Json }
        Returns: string
      }
      record_email_render: {
        Args: {
          bytes: number
          cut: boolean
          height: number
          job: string
          lease: string
          wide: boolean
        }
        Returns: undefined
      }
      record_email_upload: {
        Args: { blueprint?: Json; failure?: string; job: string; lease: string }
        Returns: string
      }
      record_fallback: {
        Args: {
          agent_key: string
          campaign: string
          dedupe: string
          facts: Json
          fallback_text: string
          reason_key: string
          reason_text: string
          tenant: string
          tries: number
        }
        Returns: string
      }
      record_import_item: {
        Args: {
          asset?: string
          error_code?: string
          filename: string
          import_id: string
          status: string
          t: string
        }
        Returns: undefined
      }
      record_inbox_blueprint: {
        Args: { blueprint?: Json; failure?: string; job: string; lease: string }
        Returns: string
      }
      record_inbox_images: {
        Args: { images: Json; job: string; lease: string }
        Returns: Json
      }
      record_inbox_labels: {
        Args: {
          facts: Json
          job: string
          labels: Json
          lease: string
          version: number
        }
        Returns: Json
      }
      record_inbox_message: {
        Args: { job: string; lease: string; msg: Json }
        Returns: Json
      }
      record_inbox_screenshot: {
        Args: {
          boxes?: Json
          height: number
          job: string
          lease: string
          width: number
        }
        Returns: undefined
      }
      record_inbox_sections: {
        Args: {
          job: string
          lease: string
          marked_path: string
          preheader?: string
          sections: Json
          text_ratio?: number
        }
        Returns: number
      }
      record_inbox_tags: {
        Args: {
          email: Json
          facts: Json
          job: string
          lease: string
          version: number
        }
        Returns: Json
      }
      record_klaviyo_history: {
        Args: {
          findings: Json
          job: string
          lease: string
          live: boolean
          snapshot: Json
          summary: Json
        }
        Returns: Json
      }
      record_library_blocks: {
        Args: { blocks: Json; job: string; lease: string }
        Returns: Json
      }
      record_never_words: {
        Args: { job: string; lease: string; words: Json }
        Returns: number
      }
      record_render_upload: {
        Args: {
          byte_size: number
          hash: string
          job: string
          lease: string
          path: string
          section: string
        }
        Returns: undefined
      }
      record_review_findings: {
        Args: {
          findings: Json
          job: string
          lease: string
          live: boolean
          pages: Json
          posts: Json
          summary: Json
        }
        Returns: Json
      }
      record_section_render: {
        Args: {
          bytes: number
          grid?: Json
          height: number
          job: string
          lease: string
          reference_grid?: Json
        }
        Returns: undefined
      }
      record_section_tags: {
        Args: {
          job: string
          lease: string
          sections: Json
          tag_version: string
        }
        Returns: number
      }
      record_send_times: {
        Args: { job: string; lease: string; times: Json; timezone: string }
        Returns: number
      }
      record_site_findings: {
        Args: {
          findings: Json
          job: string
          lease: string
          live: boolean
          pages: Json
        }
        Returns: Json
      }
      record_site_fonts: {
        Args: { fonts: Json; job: string; lease: string }
        Returns: boolean
      }
      record_site_logos: {
        Args: {
          job: string
          lease: string
          on_dark?: string
          on_light?: string
        }
        Returns: boolean
      }
      record_site_photos: {
        Args: { job: string; lease: string; photos: Json }
        Returns: boolean
      }
      record_site_tokens: {
        Args: { job: string; lease: string; tokens: Json }
        Returns: boolean
      }
      record_voice_samples: {
        Args: { job: string; lease: string; samples: Json }
        Returns: number
      }
      recover_expired_usage: { Args: { t: string }; Returns: number }
      refresh_catalog_stock: {
        Args: { product: string; stock: number; t: string }
        Returns: undefined
      }
      register_gros_file: {
        Args: {
          bytes: number
          extension: string
          file: string
          media_type: string
          name: string
          pages?: number
          t: string
        }
        Returns: Json
      }
      reject_campaign_version: {
        Args: {
          campaign: string
          expected_revision: number
          forbidden_phrase?: string
          kind: string
          reason: string
          scope: string
          t: string
        }
        Returns: undefined
      }
      release_email_copy: {
        Args: { job: string; lease: string }
        Returns: undefined
      }
      release_email_upload: {
        Args: { job: string; lease: string }
        Returns: undefined
      }
      release_inbox_blueprint: {
        Args: { job: string; lease: string }
        Returns: undefined
      }
      release_library_blocks: {
        Args: { code?: string; job: string; lease: string }
        Returns: undefined
      }
      remove_email_example: { Args: { example_id: string }; Returns: undefined }
      remove_guideline_file: { Args: { file: string }; Returns: string }
      renew_library_blocks: {
        Args: { job: string; lease: string }
        Returns: string
      }
      reply_support: {
        Args: {
          body: string
          expected_revision: number
          state: string
          t: string
          ticket: string
        }
        Returns: undefined
      }
      request_email_copy: {
        Args: {
          blocks?: string[]
          build: string
          input: Json
          lease: string
          message: string
          photos?: number
          upload?: string
        }
        Returns: Json
      }
      request_email_render: {
        Args: {
          build: string
          document: string
          email_view: string
          lease: string
          origins: string[]
          render_key: string
        }
        Returns: string
      }
      request_email_rewrite: {
        Args: {
          expected_revision: number
          options?: Json
          request_key: string
          result: string
          t: string
        }
        Returns: string
      }
      request_feature: {
        Args: { category: string; details: string; subject: string; t: string }
        Returns: string
      }
      request_inbox_blueprint: { Args: { email: string }; Returns: string }
      request_reschedule: {
        Args: {
          campaign: string
          expected_revision: number
          scheduled_at: string
          t: string
        }
        Returns: string
      }
      request_section_render: {
        Args: {
          build: string
          lease: string
          origins: string[]
          reference?: string
          section: Json
          section_key: string
        }
        Returns: string
      }
      resend_team_invite: {
        Args: { invite: string; t: string }
        Returns: undefined
      }
      reserve_ai_usage: {
        Args: {
          estimate: number
          feature: string
          operation: string
          t: string
        }
        Returns: string
      }
      reserve_fixture_usage: {
        Args: {
          estimate: number
          feature: string
          operation: string
          t: string
        }
        Returns: string
      }
      reserve_platform_ai_usage: {
        Args: { estimate: number; feature: string; operation: string }
        Returns: string
      }
      resolve_admin_context: {
        Args: never
        Returns: {
          admin_role: Database['public']['Enums']['platform_admin_role']
        }[]
      }
      resolve_client_context: {
        Args: { requested_tenant_id?: string }
        Returns: {
          tenant_id: string
          tenant_name: string
          tenant_role: Database['public']['Enums']['tenant_role']
          tenant_slug: string
          tenant_timezone: string
        }[]
      }
      resolve_design_escalation: {
        Args: { escalation: string; resolution: string; t: string }
        Returns: undefined
      }
      resolve_designer_context: {
        Args: never
        Returns: {
          designer_id: string
        }[]
      }
      resolve_fixture_outcome: {
        Args: { job: string; t: string }
        Returns: undefined
      }
      resolve_ops_task: {
        Args: { note?: string; outcome: string; task: string }
        Returns: undefined
      }
      restore_email_revision: {
        Args: {
          expected_revision: number
          from_revision: number
          result: string
          t: string
        }
        Returns: number
      }
      restore_email_version: {
        Args: { build: string; shown: number; t: string; version: number }
        Returns: number
      }
      retire_discount_code: { Args: { code_id: string }; Returns: undefined }
      retire_memory_rule: {
        Args: { expected_revision: number; rule: string; t: string }
        Returns: number
      }
      retry_brand_book_write: { Args: { t: string }; Returns: string }
      retry_email_file_import: {
        Args: { import: string; t: string }
        Returns: string
      }
      retry_fixture_job: {
        Args: { job: string; t: string }
        Returns: undefined
      }
      retry_list_hygiene: { Args: { t: string }; Returns: number }
      reverse_fixture_suppression: {
        Args: { expected_revision: number; profile: string; t: string }
        Returns: undefined
      }
      review_design: {
        Args: {
          decision: string
          expected_revision: number
          feedback: string
          section: string
          submission: string
          t: string
        }
        Returns: undefined
      }
      review_learned_rule: {
        Args: {
          decision: string
          expected_revision: number
          rule: string
          t: string
        }
        Returns: undefined
      }
      review_render: {
        Args: {
          decision: string
          expected_revision: number
          feedback: string
          render: string
          section: string
          t: string
        }
        Returns: undefined
      }
      revoke_platform_admin_invite: {
        Args: { invite: string }
        Returns: undefined
      }
      revoke_team_invite: {
        Args: { invite: string; t: string }
        Returns: undefined
      }
      save_brand: {
        Args: {
          brand_name: string
          domain: string
          expected_revision: number
          positioning: string
          prohibitions: string
          t: string
          voice: string
        }
        Returns: undefined
      }
      save_brand_book: {
        Args: { content: Json; t: string; written_by: string }
        Returns: number
      }
      save_brand_section: {
        Args: {
          content: Json
          expected_brand_revision?: number
          expected_revision: number
          facts?: Json
          locked?: string[]
          section: string
          t: string
        }
        Returns: Json
      }
      save_campaign: {
        Args: {
          expected_revision?: number
          input?: Json
          t: string
          target_id?: string
        }
        Returns: string
      }
      save_campaign_defaults: {
        Args: {
          dont_send_to: string[]
          expected_revision: number
          featured_product_id: string
          footer_source?: string
          include_footer: boolean
          primary_link: string
          send_to: string[]
          sender_name: string
          t: string
        }
        Returns: number
      }
      save_copy: {
        Args: {
          campaign: string
          expected_revision: number
          input: Json
          t: string
        }
        Returns: undefined
      }
      save_delivery_policy: {
        Args: {
          defaults: Json
          enabled: boolean
          expected_revision: number
          level: string
          t: string
        }
        Returns: undefined
      }
      save_email_revision: {
        Args: {
          expected_revision: number
          input: Json
          result: string
          t: string
        }
        Returns: number
      }
      save_email_round: {
        Args: { build: string; lease: string; step: string; work: Json }
        Returns: number
      }
      save_gros_read_reply: {
        Args: {
          answer: string
          chat?: string
          question: string
          request: string
          t: string
          title: string
        }
        Returns: string
      }
      save_gros_turn: {
        Args: {
          answer?: string
          checkpoint: Json
          failed?: boolean
          lease: string
          progress: string
          release?: boolean
          turn: string
        }
        Returns: undefined
      }
      save_gros_work_progress: {
        Args: {
          checkpoint: Json
          lease: string
          progress: string
          state: string
          work: string
        }
        Returns: undefined
      }
      save_gros_work_proposal: {
        Args: { lease: string; proposal: Json; turn: string }
        Returns: Json
      }
      save_holiday: {
        Args: {
          event_date: string
          expected_revision: number
          holiday_id: string
          kind: string
          name: string
          notes?: string
          repeats_annually: boolean
          t: string
        }
        Returns: Json
      }
      save_hygiene_segment: {
        Args: { build: string; lease: string; rule: string; step: Json }
        Returns: undefined
      }
      save_klaviyo_mcp_connection: {
        Args: {
          account: string
          actor: string
          expected?: number
          expires: string
          payload: Json
          t: string
        }
        Returns: undefined
      }
      save_klaviyo_push: {
        Args: { build: string; lease: string; step: Json }
        Returns: undefined
      }
      save_klaviyo_result: {
        Args: { build: string; lease: string; patch: Json }
        Returns: undefined
      }
      save_l2_simulation_policy: {
        Args: {
          enabled: boolean
          expected_revision: number
          required_sends?: number
          t: string
        }
        Returns: undefined
      }
      save_onboarding_step: {
        Args: { site_shown?: string; step: string; t: string }
        Returns: undefined
      }
      save_own_template: {
        Args: { delivery: string; t: string }
        Returns: string
      }
      search_block_variants: {
        Args: { filters?: Json; max_results?: number }
        Returns: {
          evidence: number
          family: string
          id: string
          key: string
          layout: string
          matches: number
          purpose: string
          source: string
          spec: Json
          styles: string[]
        }[]
      }
      set_brand_timezone: {
        Args: { expected: string; t: string; timezone: string }
        Returns: boolean
      }
      set_conversation_visibility: {
        Args: { chat: string; t: string; visibility: string }
        Returns: undefined
      }
      set_design_preferences: {
        Args: {
          expected_revision: number
          photos: string
          style: string
          t: string
          text_emails: string
        }
        Returns: number
      }
      set_fixture_connection: {
        Args: { folder?: string; provider: string; status: string; t: string }
        Returns: undefined
      }
      set_fixture_fault: {
        Args: { campaign: string; scenario: string; t: string }
        Returns: undefined
      }
      set_fixture_metrics: {
        Args: { delivery: string; scenario: string; t: string }
        Returns: undefined
      }
      set_holiday_country: {
        Args: { country: string; t: string }
        Returns: undefined
      }
      set_library_block_hidden: {
        Args: { block: string; hide: boolean; t: string }
        Returns: boolean
      }
      set_list_hygiene: {
        Args: {
          expected_revision: number
          hygiene_days: number
          hygiene_on: boolean
          t: string
        }
        Returns: number
      }
      set_margin_floor: {
        Args: {
          expected_revision: number
          gross_margin: number
          margin_floor: number
          t: string
        }
        Returns: number
      }
      set_max_discount: {
        Args: { expected_revision: number; percent: number; t: string }
        Returns: number
      }
      set_notification_email: {
        Args: { t: string; turn_on: boolean }
        Returns: boolean
      }
      set_planning_preferences: {
        Args: {
          discounted: number
          expected_revision: number
          gap: number
          t: string
          weekly: number
        }
        Returns: undefined
      }
      set_platform_ai_daily_cap: { Args: { cap: number }; Returns: undefined }
      set_revenue_goal: {
        Args: {
          expected_revision: number
          goal_amount: number
          goal_currency: string
          goal_month: string
          t: string
        }
        Returns: number
      }
      settle_ai_usage: {
        Args: { actual: number; reservation: string; t: string }
        Returns: undefined
      }
      settle_platform_ai_usage: {
        Args: { actual: number; reservation: string }
        Returns: undefined
      }
      settle_stale_ai_usage: {
        Args: { older_than?: string; t: string }
        Returns: number
      }
      settle_stale_platform_ai_usage: {
        Args: { older_than?: string }
        Returns: number
      }
      simulate_l2_schedule: {
        Args: {
          candidate: string
          expected_delivery: number
          package: string
          t: string
        }
        Returns: string
      }
      simulate_l2_silence: {
        Args: { candidate: string; observed_at: string; t: string }
        Returns: undefined
      }
      site_readings_waiting: { Args: never; Returns: number }
      source_readings_waiting: { Args: never; Returns: number }
      start_ads_reading: { Args: { t: string }; Returns: string }
      start_catalog_reading: { Args: { t: string }; Returns: string }
      start_history_reading: { Args: { t: string }; Returns: string }
      start_reviews_reading: { Args: { t: string }; Returns: string }
      start_site_reading: { Args: { t: string }; Returns: string }
      start_strategy_run: { Args: { t: string }; Returns: string }
      submit_design: {
        Args: {
          assignment: string
          expected_revision: number
          notes: string
          path: string
        }
        Returns: string
      }
      subscribe_competitor: {
        Args: {
          domain: string
          label?: string
          private_rules?: string
          t: string
        }
        Returns: string
      }
      suggestable_inbox_brands: {
        Args: { since: string; t: string }
        Returns: {
          brand_name: string
          domain: string
          id: string
          labels: Json
          last_received_at: string
          niche: string
          recent: number
          synthetic: boolean
        }[]
      }
      support_status: { Args: { store: string }; Returns: Json }
      team_members: {
        Args: { t: string }
        Returns: {
          email: string
          id: string
          is_me: boolean
          name: string
          profile_id: string
          role: Database['public']['Enums']['tenant_role']
          status: Database['public']['Enums']['membership_status']
          updated_at: string
        }[]
      }
      unhide_competitor: {
        Args: { capture: string; t: string }
        Returns: undefined
      }
      update_competitor_subscription: {
        Args: {
          active: boolean
          expected_revision: number
          private_rules: string
          subscription: string
          t: string
        }
        Returns: undefined
      }
      update_memory_rule: {
        Args: {
          expected_revision: number
          new_confidence: number
          new_status: string
          rule_id: string
        }
        Returns: number
      }
      update_team_access: {
        Args: {
          expected_at: string
          membership: string
          role: Database['public']['Enums']['tenant_role']
          status: Database['public']['Enums']['membership_status']
          t: string
        }
        Returns: undefined
      }
      use_klaviyo_timezone: {
        Args: { expected: string; expected_zone: string; t: string }
        Returns: undefined
      }
      wait_email_round: {
        Args: { build: string; lease: string; seconds: number; work: Json }
        Returns: number
      }
      withdraw_brand_book_correction: {
        Args: { correction: string; t: string }
        Returns: undefined
      }
      withdraw_brand_book_correction_at: {
        Args: { correction: string; expected_version: number; t: string }
        Returns: undefined
      }
    }
    Enums: {
      designer_status: 'invited' | 'active' | 'inactive'
      membership_status: 'invited' | 'active' | 'inactive'
      onboarding_state: 'pending' | 'in_progress' | 'complete'
      platform_admin_role: 'super_admin' | 'admin'
      profile_status: 'active' | 'inactive'
      tenant_role: 'owner' | 'admin' | 'staff'
      tenant_status: 'active' | 'paused'
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, 'public'>]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema['Tables'] & DefaultSchema['Views'])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])
    : never) = never
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema['Tables'] &
        DefaultSchema['Views'])
    ? (DefaultSchema['Tables'] &
        DefaultSchema['Views'])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema['Tables'] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
    : never) = never
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
    ? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema['Tables'] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
    : never) = never
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
    ? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema['Enums'] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums']
    : never) = never
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums'][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema['Enums']
    ? DefaultSchema['Enums'][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema['CompositeTypes']
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes']
    : never) = never
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes'][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema['CompositeTypes']
    ? DefaultSchema['CompositeTypes'][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {}
  },
  public: {
    Enums: {
      designer_status: ['invited', 'active', 'inactive'],
      membership_status: ['invited', 'active', 'inactive'],
      onboarding_state: ['pending', 'in_progress', 'complete'],
      platform_admin_role: ['super_admin', 'admin'],
      profile_status: ['active', 'inactive'],
      tenant_role: ['owner', 'admin', 'staff'],
      tenant_status: ['active', 'paused']
    }
  }
} as const
