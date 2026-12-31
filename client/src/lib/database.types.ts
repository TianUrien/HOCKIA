export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.1"
  }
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
      admin_audit_logs: {
        Row: {
          action: string
          admin_id: string | null
          created_at: string
          id: string
          ip_address: unknown
          metadata: Json | null
          new_data: Json | null
          old_data: Json | null
          target_id: string
          target_type: string
          user_agent: string | null
        }
        Insert: {
          action: string
          admin_id?: string | null
          created_at?: string
          id?: string
          ip_address?: unknown
          metadata?: Json | null
          new_data?: Json | null
          old_data?: Json | null
          target_id: string
          target_type: string
          user_agent?: string | null
        }
        Update: {
          action?: string
          admin_id?: string | null
          created_at?: string
          id?: string
          ip_address?: unknown
          metadata?: Json | null
          new_data?: Json | null
          old_data?: Json | null
          target_id?: string
          target_type?: string
          user_agent?: string | null
        }
        Relationships: []
      }
      admin_digest_queue: {
        Row: {
          created_at: string
          error: string | null
          id: string
          payload: Json
          recipient: string
          sent_at: string | null
        }
        Insert: {
          created_at?: string
          error?: string | null
          id?: string
          payload: Json
          recipient: string
          sent_at?: string | null
        }
        Update: {
          created_at?: string
          error?: string | null
          id?: string
          payload?: Json
          recipient?: string
          sent_at?: string | null
        }
        Relationships: []
      }
      age_gate_email_queue: {
        Row: {
          attempts: number
          created_at: string
          id: string
          kind: string
          last_error: string | null
          processed_at: string | null
          profile_id: string
          sweep_date: string
        }
        Insert: {
          attempts?: number
          created_at?: string
          id?: string
          kind: string
          last_error?: string | null
          processed_at?: string | null
          profile_id: string
          sweep_date?: string
        }
        Update: {
          attempts?: number
          created_at?: string
          id?: string
          kind?: string
          last_error?: string | null
          processed_at?: string | null
          profile_id?: string
          sweep_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "age_gate_email_queue_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "age_gate_email_queue_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "age_gate_email_queue_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_opinion_feedback: {
        Row: {
          created_at: string
          id: string
          opinion_id: string
          rating: string
          reason: string | null
          updated_at: string
          viewer_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          opinion_id: string
          rating: string
          reason?: string | null
          updated_at?: string
          viewer_id: string
        }
        Update: {
          created_at?: string
          id?: string
          opinion_id?: string
          rating?: string
          reason?: string | null
          updated_at?: string
          viewer_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_opinion_feedback_opinion_id_fkey"
            columns: ["opinion_id"]
            isOneToOne: false
            referencedRelation: "ai_opinions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_opinion_feedback_viewer_id_fkey"
            columns: ["viewer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_opinion_feedback_viewer_id_fkey"
            columns: ["viewer_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_opinion_feedback_viewer_id_fkey"
            columns: ["viewer_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_opinion_quota: {
        Row: {
          count: number
          day: string
          viewer_id: string
        }
        Insert: {
          count?: number
          day?: string
          viewer_id: string
        }
        Update: {
          count?: number
          day?: string
          viewer_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_opinion_quota_viewer_id_fkey"
            columns: ["viewer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_opinion_quota_viewer_id_fkey"
            columns: ["viewer_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_opinion_quota_viewer_id_fkey"
            columns: ["viewer_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_opinions: {
        Row: {
          citations: Json
          context_hash: string
          created_at: string
          expires_at: string
          id: string
          model: string
          player_id: string
          prompt_version: string
          verdict_short: string
          viewer_id: string
        }
        Insert: {
          citations?: Json
          context_hash: string
          created_at?: string
          expires_at?: string
          id?: string
          model: string
          player_id: string
          prompt_version: string
          verdict_short: string
          viewer_id: string
        }
        Update: {
          citations?: Json
          context_hash?: string
          created_at?: string
          expires_at?: string
          id?: string
          model?: string
          player_id?: string
          prompt_version?: string
          verdict_short?: string
          viewer_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_opinions_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_opinions_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_opinions_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_opinions_viewer_id_fkey"
            columns: ["viewer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_opinions_viewer_id_fkey"
            columns: ["viewer_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_opinions_viewer_id_fkey"
            columns: ["viewer_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_usage_log: {
        Row: {
          cost_usd: number
          created_at: string
          function: string
          id: string
          input_tokens: number | null
          model: string | null
          output_tokens: number | null
          provider: string | null
          user_id: string | null
        }
        Insert: {
          cost_usd?: number
          created_at?: string
          function: string
          id?: string
          input_tokens?: number | null
          model?: string | null
          output_tokens?: number | null
          provider?: string | null
          user_id?: string | null
        }
        Update: {
          cost_usd?: number
          created_at?: string
          function?: string
          id?: string
          input_tokens?: number | null
          model?: string | null
          output_tokens?: number | null
          provider?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      app_rating_prompt_state: {
        Row: {
          dismissed_count: number
          do_not_ask: boolean
          last_dismissed_at: string | null
          last_shown_at: string | null
          rated: boolean
          rated_at: string | null
          rating_id: string | null
          shown_count: number
          updated_at: string
          user_id: string
        }
        Insert: {
          dismissed_count?: number
          do_not_ask?: boolean
          last_dismissed_at?: string | null
          last_shown_at?: string | null
          rated?: boolean
          rated_at?: string | null
          rating_id?: string | null
          shown_count?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          dismissed_count?: number
          do_not_ask?: boolean
          last_dismissed_at?: string | null
          last_shown_at?: string | null
          rated?: boolean
          rated_at?: string | null
          rating_id?: string | null
          shown_count?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "app_rating_prompt_state_rating_id_fkey"
            columns: ["rating_id"]
            isOneToOne: false
            referencedRelation: "app_ratings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "app_rating_prompt_state_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "app_rating_prompt_state_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "app_rating_prompt_state_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      app_ratings: {
        Row: {
          app_version: string | null
          build_number: string | null
          country_id: number | null
          created_at: string
          environment: string | null
          feedback_text: string | null
          id: string
          platform: string | null
          prompt_trigger_reason: string | null
          rating_value: number
          submitted_at: string
          user_id: string
          user_role: string | null
        }
        Insert: {
          app_version?: string | null
          build_number?: string | null
          country_id?: number | null
          created_at?: string
          environment?: string | null
          feedback_text?: string | null
          id?: string
          platform?: string | null
          prompt_trigger_reason?: string | null
          rating_value: number
          submitted_at?: string
          user_id: string
          user_role?: string | null
        }
        Update: {
          app_version?: string | null
          build_number?: string | null
          country_id?: number | null
          created_at?: string
          environment?: string | null
          feedback_text?: string | null
          id?: string
          platform?: string | null
          prompt_trigger_reason?: string | null
          rating_value?: number
          submitted_at?: string
          user_id?: string
          user_role?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "app_ratings_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "app_ratings_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "app_ratings_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      app_settings: {
        Row: {
          key: string
          value: string
        }
        Insert: {
          key: string
          value: string
        }
        Update: {
          key?: string
          value?: string
        }
        Relationships: []
      }
      app_version_requirements: {
        Row: {
          latest_version: string
          min_version: string
          platform: string
          store_url: string
          updated_at: string
        }
        Insert: {
          latest_version: string
          min_version: string
          platform: string
          store_url: string
          updated_at?: string
        }
        Update: {
          latest_version?: string
          min_version?: string
          platform?: string
          store_url?: string
          updated_at?: string
        }
        Relationships: []
      }
      application_digest_queue: {
        Row: {
          application_ids: string[]
          attempts: number
          batch_ts: string
          created_at: string
          id: string
          last_error: string | null
          processed_at: string | null
          publisher_id: string
          week_start: string
        }
        Insert: {
          application_ids: string[]
          attempts?: number
          batch_ts?: string
          created_at?: string
          id?: string
          last_error?: string | null
          processed_at?: string | null
          publisher_id: string
          week_start: string
        }
        Update: {
          application_ids?: string[]
          attempts?: number
          batch_ts?: string
          created_at?: string
          id?: string
          last_error?: string | null
          processed_at?: string | null
          publisher_id?: string
          week_start?: string
        }
        Relationships: [
          {
            foreignKeyName: "application_digest_queue_publisher_id_fkey"
            columns: ["publisher_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "application_digest_queue_publisher_id_fkey"
            columns: ["publisher_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "application_digest_queue_publisher_id_fkey"
            columns: ["publisher_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      application_expiry_queue: {
        Row: {
          applicant_id: string
          application_ids: string[]
          attempts: number
          batch_ts: string
          created_at: string
          id: string
          last_error: string | null
          processed_at: string | null
          sweep_date: string
        }
        Insert: {
          applicant_id: string
          application_ids: string[]
          attempts?: number
          batch_ts?: string
          created_at?: string
          id?: string
          last_error?: string | null
          processed_at?: string | null
          sweep_date: string
        }
        Update: {
          applicant_id?: string
          application_ids?: string[]
          attempts?: number
          batch_ts?: string
          created_at?: string
          id?: string
          last_error?: string | null
          processed_at?: string | null
          sweep_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "application_expiry_queue_applicant_id_fkey"
            columns: ["applicant_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "application_expiry_queue_applicant_id_fkey"
            columns: ["applicant_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "application_expiry_queue_applicant_id_fkey"
            columns: ["applicant_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      application_response_settings: {
        Row: {
          batched_application_emails_since: string | null
          batched_application_pushes_since: string | null
          club_reminders_enabled: boolean
          digest_enabled: boolean
          expiry_days: number
          freshness_enabled: boolean
          hygiene_enabled: boolean
          id: boolean
          launch_date: string | null
          status_emails_enabled: boolean
          sweep_enabled: boolean
          updated_at: string
        }
        Insert: {
          batched_application_emails_since?: string | null
          batched_application_pushes_since?: string | null
          club_reminders_enabled?: boolean
          digest_enabled?: boolean
          expiry_days?: number
          freshness_enabled?: boolean
          hygiene_enabled?: boolean
          id?: boolean
          launch_date?: string | null
          status_emails_enabled?: boolean
          sweep_enabled?: boolean
          updated_at?: string
        }
        Update: {
          batched_application_emails_since?: string | null
          batched_application_pushes_since?: string | null
          club_reminders_enabled?: boolean
          digest_enabled?: boolean
          expiry_days?: number
          freshness_enabled?: boolean
          hygiene_enabled?: boolean
          id?: boolean
          launch_date?: string | null
          status_emails_enabled?: boolean
          sweep_enabled?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      application_status_email_queue: {
        Row: {
          attempts: number
          batch_ts: string
          created_at: string
          id: string
          last_error: string | null
          notification_ids: string[]
          processed_at: string | null
          recipient_id: string
        }
        Insert: {
          attempts?: number
          batch_ts?: string
          created_at?: string
          id?: string
          last_error?: string | null
          notification_ids: string[]
          processed_at?: string | null
          recipient_id: string
        }
        Update: {
          attempts?: number
          batch_ts?: string
          created_at?: string
          id?: string
          last_error?: string | null
          notification_ids?: string[]
          processed_at?: string | null
          recipient_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "application_status_email_queue_recipient_id_fkey"
            columns: ["recipient_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "application_status_email_queue_recipient_id_fkey"
            columns: ["recipient_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "application_status_email_queue_recipient_id_fkey"
            columns: ["recipient_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      application_status_history: {
        Row: {
          application_id: string
          changed_by: string | null
          changed_via: string | null
          created_at: string
          id: string
          new_status: Database["public"]["Enums"]["application_status"]
          old_status: Database["public"]["Enums"]["application_status"] | null
          reason: string | null
        }
        Insert: {
          application_id: string
          changed_by?: string | null
          changed_via?: string | null
          created_at?: string
          id?: string
          new_status: Database["public"]["Enums"]["application_status"]
          old_status?: Database["public"]["Enums"]["application_status"] | null
          reason?: string | null
        }
        Update: {
          application_id?: string
          changed_by?: string | null
          changed_via?: string | null
          created_at?: string
          id?: string
          new_status?: Database["public"]["Enums"]["application_status"]
          old_status?: Database["public"]["Enums"]["application_status"] | null
          reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "application_status_history_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "opportunity_applications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "application_status_history_changed_by_fkey"
            columns: ["changed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "application_status_history_changed_by_fkey"
            columns: ["changed_by"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "application_status_history_changed_by_fkey"
            columns: ["changed_by"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      application_views: {
        Row: {
          application_id: string
          first_viewed_at: string
          id: string
          last_viewed_at: string
          view_count: number
          viewer_id: string
        }
        Insert: {
          application_id: string
          first_viewed_at?: string
          id?: string
          last_viewed_at?: string
          view_count?: number
          viewer_id: string
        }
        Update: {
          application_id?: string
          first_viewed_at?: string
          id?: string
          last_viewed_at?: string
          view_count?: number
          viewer_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "application_views_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "opportunity_applications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "application_views_viewer_id_fkey"
            columns: ["viewer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "application_views_viewer_id_fkey"
            columns: ["viewer_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "application_views_viewer_id_fkey"
            columns: ["viewer_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      archived_messages: {
        Row: {
          archived_at: string
          content: string
          conversation_id: string
          id: string
          idempotency_key: string | null
          read_at: string | null
          sender_id: string
          sent_at: string
        }
        Insert: {
          archived_at?: string
          content: string
          conversation_id: string
          id: string
          idempotency_key?: string | null
          read_at?: string | null
          sender_id: string
          sent_at: string
        }
        Update: {
          archived_at?: string
          content?: string
          conversation_id?: string
          id?: string
          idempotency_key?: string | null
          read_at?: string | null
          sender_id?: string
          sent_at?: string
        }
        Relationships: []
      }
      brand_ambassadors: {
        Row: {
          brand_id: string
          created_at: string
          id: string
          player_id: string
          responded_at: string | null
          status: string
        }
        Insert: {
          brand_id: string
          created_at?: string
          id?: string
          player_id: string
          responded_at?: string | null
          status?: string
        }
        Update: {
          brand_id?: string
          created_at?: string
          id?: string
          player_id?: string
          responded_at?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "brand_ambassadors_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "brand_ambassadors_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "brand_ambassadors_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "brand_ambassadors_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      brand_followers: {
        Row: {
          brand_id: string
          created_at: string
          follower_id: string
          id: string
        }
        Insert: {
          brand_id: string
          created_at?: string
          follower_id: string
          id?: string
        }
        Update: {
          brand_id?: string
          created_at?: string
          follower_id?: string
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "brand_followers_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "brand_followers_follower_id_fkey"
            columns: ["follower_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "brand_followers_follower_id_fkey"
            columns: ["follower_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "brand_followers_follower_id_fkey"
            columns: ["follower_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      brand_offers: {
        Row: {
          area: string | null
          body: string | null
          brand_id: string
          country_ids: number[]
          created_at: string
          ended_at: string | null
          everywhere: boolean
          ends_at: string | null
          id: string
          image_url: string | null
          link_url: string | null
          live_at: string | null
          objective: string
          pending: Json | null
          pending_status: string | null
          perk: string | null
          promo_code: string | null
          regions: string[]
          review_note: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          roles: string[]
          starts_at: string | null
          status: string
          submitted_at: string | null
          title: string | null
          updated_at: string
        }
        Insert: {
          area?: string | null
          body?: string | null
          brand_id: string
          country_ids?: number[]
          created_at?: string
          ended_at?: string | null
          everywhere?: boolean
          ends_at?: string | null
          id?: string
          image_url?: string | null
          link_url?: string | null
          live_at?: string | null
          objective?: string
          pending?: Json | null
          pending_status?: string | null
          perk?: string | null
          promo_code?: string | null
          regions?: string[]
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          roles?: string[]
          starts_at?: string | null
          status?: string
          submitted_at?: string | null
          title?: string | null
          updated_at?: string
        }
        Update: {
          area?: string | null
          body?: string | null
          brand_id?: string
          country_ids?: number[]
          created_at?: string
          ended_at?: string | null
          everywhere?: boolean
          ends_at?: string | null
          id?: string
          image_url?: string | null
          link_url?: string | null
          live_at?: string | null
          objective?: string
          pending?: Json | null
          pending_status?: string | null
          perk?: string | null
          promo_code?: string | null
          regions?: string[]
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          roles?: string[]
          starts_at?: string | null
          status?: string
          submitted_at?: string | null
          title?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "brand_offers_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "brand_offers_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "brand_offers_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "brand_offers_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      brand_posts: {
        Row: {
          brand_id: string
          content: string
          created_at: string
          deleted_at: string | null
          id: string
          image_url: string | null
          updated_at: string
        }
        Insert: {
          brand_id: string
          content: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          image_url?: string | null
          updated_at?: string
        }
        Update: {
          brand_id?: string
          content?: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          image_url?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "brand_posts_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
        ]
      }
      brand_products: {
        Row: {
          brand_id: string
          created_at: string | null
          deleted_at: string | null
          description: string | null
          external_url: string | null
          id: string
          images: Json | null
          name: string
          sort_order: number | null
          updated_at: string | null
        }
        Insert: {
          brand_id: string
          created_at?: string | null
          deleted_at?: string | null
          description?: string | null
          external_url?: string | null
          id?: string
          images?: Json | null
          name: string
          sort_order?: number | null
          updated_at?: string | null
        }
        Update: {
          brand_id?: string
          created_at?: string | null
          deleted_at?: string | null
          description?: string | null
          external_url?: string | null
          id?: string
          images?: Json | null
          name?: string
          sort_order?: number | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "brand_products_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
        ]
      }
      brands: {
        Row: {
          ambassador_count: number
          bio: string | null
          category: string
          country_id: number | null
          cover_url: string | null
          created_at: string | null
          deleted_at: string | null
          follower_count: number
          id: string
          instagram_url: string | null
          logo_url: string | null
          name: string
          open_to_partners: boolean
          profile_id: string
          search_vector: unknown
          slug: string
          updated_at: string | null
          website_url: string | null
        }
        Insert: {
          ambassador_count?: number
          bio?: string | null
          category?: string
          country_id?: number | null
          cover_url?: string | null
          created_at?: string | null
          deleted_at?: string | null
          follower_count?: number
          id?: string
          instagram_url?: string | null
          logo_url?: string | null
          name: string
          open_to_partners?: boolean
          profile_id: string
          search_vector?: unknown
          slug: string
          updated_at?: string | null
          website_url?: string | null
        }
        Update: {
          ambassador_count?: number
          bio?: string | null
          category?: string
          country_id?: number | null
          cover_url?: string | null
          created_at?: string | null
          deleted_at?: string | null
          follower_count?: number
          id?: string
          instagram_url?: string | null
          logo_url?: string | null
          name?: string
          open_to_partners?: boolean
          profile_id?: string
          search_vector?: unknown
          slug?: string
          updated_at?: string | null
          website_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "brands_country_id_fkey"
            columns: ["country_id"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "brands_country_id_fkey"
            columns: ["country_id"]
            isOneToOne: false
            referencedRelation: "world_countries_with_directory"
            referencedColumns: ["country_id"]
          },
          {
            foreignKeyName: "brands_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "brands_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: true
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "brands_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: true
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      career_history: {
        Row: {
          badge_label: string | null
          caps: number | null
          represented_country_id: number | null
          represented_level: string | null
          club_name: string
          created_at: string
          description: string | null
          display_order: number
          division_league: string
          end_date: string | null
          entry_type: Database["public"]["Enums"]["journey_entry_type"]
          highlights: string[]
          id: string
          image_url: string | null
          location_city: string | null
          location_country: string | null
          position_role: string
          start_date: string | null
          updated_at: string
          user_id: string
          world_club_id: string | null
          years: string
          signed_via_hockia: boolean
          signed_at: string | null
          application_id: string | null
          is_hidden: boolean
        }
        Insert: {
          badge_label?: string | null
          caps?: number | null
          represented_country_id?: number | null
          represented_level?: string | null
          club_name: string
          created_at?: string
          description?: string | null
          display_order?: number
          division_league: string
          end_date?: string | null
          entry_type?: Database["public"]["Enums"]["journey_entry_type"]
          highlights?: string[]
          id?: string
          image_url?: string | null
          location_city?: string | null
          location_country?: string | null
          position_role: string
          start_date?: string | null
          updated_at?: string
          user_id: string
          world_club_id?: string | null
          years: string
          signed_via_hockia?: boolean
          signed_at?: string | null
          application_id?: string | null
          is_hidden?: boolean
        }
        Update: {
          badge_label?: string | null
          caps?: number | null
          represented_country_id?: number | null
          represented_level?: string | null
          club_name?: string
          created_at?: string
          description?: string | null
          display_order?: number
          division_league?: string
          end_date?: string | null
          entry_type?: Database["public"]["Enums"]["journey_entry_type"]
          highlights?: string[]
          id?: string
          image_url?: string | null
          location_city?: string | null
          location_country?: string | null
          position_role?: string
          start_date?: string | null
          updated_at?: string
          user_id?: string
          world_club_id?: string | null
          years?: string
          signed_via_hockia?: boolean
          signed_at?: string | null
          application_id?: string | null
          is_hidden?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "career_history_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "career_history_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "career_history_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "career_history_world_club_id_fkey"
            columns: ["world_club_id"]
            isOneToOne: false
            referencedRelation: "world_clubs"
            referencedColumns: ["id"]
          },
        ]
      }
      club_fit_cache: {
        Row: {
          components: Json
          computed_at: string
          context_hash: string
          owner_id: string
          player_id: string
          score: number
          state: string
        }
        Insert: {
          components: Json
          computed_at?: string
          context_hash: string
          owner_id: string
          player_id: string
          score: number
          state: string
        }
        Update: {
          components?: Json
          computed_at?: string
          context_hash?: string
          owner_id?: string
          player_id?: string
          score?: number
          state?: string
        }
        Relationships: [
          {
            foreignKeyName: "club_fit_cache_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "club_fit_cache_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "club_fit_cache_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "club_fit_cache_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "club_fit_cache_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "club_fit_cache_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      club_invite_links: {
        Row: {
          club_profile_id: string
          created_at: string
          created_by: string | null
          expires_at: string | null
          id: string
          join_count: number
          revoked_at: string | null
          token: string
        }
        Insert: {
          club_profile_id: string
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          id?: string
          join_count?: number
          revoked_at?: string | null
          token: string
        }
        Update: {
          club_profile_id?: string
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          id?: string
          join_count?: number
          revoked_at?: string | null
          token?: string
        }
        Relationships: [
          {
            foreignKeyName: "club_invite_links_club_profile_id_fkey"
            columns: ["club_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "club_invite_links_club_profile_id_fkey"
            columns: ["club_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "club_invite_links_club_profile_id_fkey"
            columns: ["club_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "club_invite_links_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "club_invite_links_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "club_invite_links_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      club_crest_colors: {
        Row: {
          color: string
          crest_url: string
          palette: Json | null
          profile_id: string
          updated_at: string
        }
        Insert: {
          color: string
          crest_url: string
          palette?: Json | null
          profile_id: string
          updated_at?: string
        }
        Update: {
          color?: string
          crest_url?: string
          palette?: Json | null
          profile_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "club_crest_colors_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      club_media: {
        Row: {
          alt_text: string | null
          caption: string | null
          club_id: string
          created_at: string
          file_name: string
          file_size: number
          file_url: string
          id: string
          is_featured: boolean
          order_index: number
          updated_at: string
        }
        Insert: {
          alt_text?: string | null
          caption?: string | null
          club_id: string
          created_at?: string
          file_name: string
          file_size: number
          file_url: string
          id?: string
          is_featured?: boolean
          order_index?: number
          updated_at?: string
        }
        Update: {
          alt_text?: string | null
          caption?: string | null
          club_id?: string
          created_at?: string
          file_name?: string
          file_size?: number
          file_url?: string
          id?: string
          is_featured?: boolean
          order_index?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "club_media_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "club_media_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "club_media_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      club_members: {
        Row: {
          accepted_at: string | null
          club_profile_id: string
          created_at: string
          id: string
          invited_by: string | null
          invited_via: string
          member_profile_id: string
          member_role: string | null
          responded_at: string | null
          status: string
          updated_at: string
        }
        Insert: {
          accepted_at?: string | null
          club_profile_id: string
          created_at?: string
          id?: string
          invited_by?: string | null
          invited_via?: string
          member_profile_id: string
          member_role?: string | null
          responded_at?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          accepted_at?: string | null
          club_profile_id?: string
          created_at?: string
          id?: string
          invited_by?: string | null
          invited_via?: string
          member_profile_id?: string
          member_role?: string | null
          responded_at?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "club_members_club_profile_id_fkey"
            columns: ["club_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "club_members_club_profile_id_fkey"
            columns: ["club_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "club_members_club_profile_id_fkey"
            columns: ["club_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "club_members_invited_by_fkey"
            columns: ["invited_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "club_members_invited_by_fkey"
            columns: ["invited_by"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "club_members_invited_by_fkey"
            columns: ["invited_by"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "club_members_member_profile_id_fkey"
            columns: ["member_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "club_members_member_profile_id_fkey"
            columns: ["member_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "club_members_member_profile_id_fkey"
            columns: ["member_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      community_answers: {
        Row: {
          author_id: string
          body: string
          created_at: string
          deleted_at: string | null
          id: string
          is_test_content: boolean
          question_id: string
          updated_at: string
        }
        Insert: {
          author_id: string
          body: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          is_test_content?: boolean
          question_id: string
          updated_at?: string
        }
        Update: {
          author_id?: string
          body?: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          is_test_content?: boolean
          question_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "community_answers_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_answers_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_answers_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_answers_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "community_questions"
            referencedColumns: ["id"]
          },
        ]
      }
      community_questions: {
        Row: {
          answer_count: number
          author_id: string
          body: string | null
          category: Database["public"]["Enums"]["question_category"]
          created_at: string
          deleted_at: string | null
          id: string
          is_test_content: boolean
          title: string
          updated_at: string
        }
        Insert: {
          answer_count?: number
          author_id: string
          body?: string | null
          category?: Database["public"]["Enums"]["question_category"]
          created_at?: string
          deleted_at?: string | null
          id?: string
          is_test_content?: boolean
          title: string
          updated_at?: string
        }
        Update: {
          answer_count?: number
          author_id?: string
          body?: string | null
          category?: Database["public"]["Enums"]["question_category"]
          created_at?: string
          deleted_at?: string | null
          id?: string
          is_test_content?: boolean
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "community_questions_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_questions_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_questions_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      conversations: {
        Row: {
          created_at: string
          id: string
          last_message_at: string | null
          origin: string
          participant_one_id: string
          participant_two_id: string
          updated_at: string
          version: number
        }
        Insert: {
          created_at?: string
          id?: string
          last_message_at?: string | null
          origin?: string
          participant_one_id: string
          participant_two_id: string
          updated_at?: string
          version?: number
        }
        Update: {
          created_at?: string
          id?: string
          last_message_at?: string | null
          origin?: string
          participant_one_id?: string
          participant_two_id?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "conversations_participant_one_id_fkey"
            columns: ["participant_one_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_participant_one_id_fkey"
            columns: ["participant_one_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_participant_one_id_fkey"
            columns: ["participant_one_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_participant_two_id_fkey"
            columns: ["participant_two_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_participant_two_id_fkey"
            columns: ["participant_two_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_participant_two_id_fkey"
            columns: ["participant_two_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      countries: {
        Row: {
          code: string
          code_alpha3: string
          common_name: string | null
          created_at: string
          flag_emoji: string | null
          id: number
          name: string
          nationality_name: string
          region: string | null
        }
        Insert: {
          code: string
          code_alpha3: string
          common_name?: string | null
          created_at?: string
          flag_emoji?: string | null
          id?: number
          name: string
          nationality_name: string
          region?: string | null
        }
        Update: {
          code?: string
          code_alpha3?: string
          common_name?: string | null
          created_at?: string
          flag_emoji?: string | null
          id?: number
          name?: string
          nationality_name?: string
          region?: string | null
        }
        Relationships: []
      }
      country_text_aliases: {
        Row: {
          alias_text: string
          confidence: string
          country_id: number
          created_at: string
          id: number
        }
        Insert: {
          alias_text: string
          confidence?: string
          country_id: number
          created_at?: string
          id?: number
        }
        Update: {
          alias_text?: string
          confidence?: string
          country_id?: number
          created_at?: string
          id?: number
        }
        Relationships: [
          {
            foreignKeyName: "country_text_aliases_country_id_fkey"
            columns: ["country_id"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "country_text_aliases_country_id_fkey"
            columns: ["country_id"]
            isOneToOne: false
            referencedRelation: "world_countries_with_directory"
            referencedColumns: ["country_id"]
          },
        ]
      }
      discovery_events: {
        Row: {
          cached_tokens: number | null
          completion_tokens: number | null
          created_at: string
          error_message: string | null
          fallback_used: boolean
          has_qualitative: boolean | null
          id: string
          intent: string
          llm_provider: string | null
          parsed_filters: Json | null
          prompt_tokens: number | null
          prompt_version: string | null
          query_text: string
          response_time_ms: number | null
          result_count: number
          retry_count: number
          role: string | null
          text_cleared_at: string | null
          user_id: string | null
        }
        Insert: {
          cached_tokens?: number | null
          completion_tokens?: number | null
          created_at?: string
          error_message?: string | null
          fallback_used?: boolean
          has_qualitative?: boolean | null
          id?: string
          intent: string
          llm_provider?: string | null
          parsed_filters?: Json | null
          prompt_tokens?: number | null
          prompt_version?: string | null
          query_text: string
          response_time_ms?: number | null
          result_count?: number
          retry_count?: number
          role?: string | null
          text_cleared_at?: string | null
          user_id?: string | null
        }
        Update: {
          cached_tokens?: number | null
          completion_tokens?: number | null
          created_at?: string
          error_message?: string | null
          fallback_used?: boolean
          has_qualitative?: boolean | null
          id?: string
          intent?: string
          llm_provider?: string | null
          parsed_filters?: Json | null
          prompt_tokens?: number | null
          prompt_version?: string | null
          query_text?: string
          response_time_ms?: number | null
          result_count?: number
          retry_count?: number
          role?: string | null
          text_cleared_at?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "discovery_events_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "discovery_events_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "discovery_events_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      email_action_tokens: {
        Row: {
          action: string
          application_id: string | null
          created_at: string
          expires_at: string
          id: string
          opportunity_id: string | null
          publisher_id: string
          token_hash: string
          used_at: string | null
        }
        Insert: {
          action: string
          application_id?: string | null
          created_at?: string
          expires_at: string
          id?: string
          opportunity_id?: string | null
          publisher_id: string
          token_hash: string
          used_at?: string | null
        }
        Update: {
          action?: string
          application_id?: string | null
          created_at?: string
          expires_at?: string
          id?: string
          opportunity_id?: string | null
          publisher_id?: string
          token_hash?: string
          used_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "email_action_tokens_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "opportunity_applications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_action_tokens_opportunity_id_fkey"
            columns: ["opportunity_id"]
            isOneToOne: false
            referencedRelation: "opportunities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_action_tokens_opportunity_id_fkey"
            columns: ["opportunity_id"]
            isOneToOne: false
            referencedRelation: "public_opportunities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_action_tokens_publisher_id_fkey"
            columns: ["publisher_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_action_tokens_publisher_id_fkey"
            columns: ["publisher_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_action_tokens_publisher_id_fkey"
            columns: ["publisher_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      email_campaigns: {
        Row: {
          ab_variants: Json | null
          audience_filter: Json | null
          audience_source: string
          category: string
          created_at: string
          created_by: string | null
          id: string
          name: string
          scheduled_at: string | null
          sent_at: string | null
          status: string
          target_country: string | null
          target_role: string | null
          template_id: string | null
          template_key: string | null
          total_recipients: number
          updated_at: string
        }
        Insert: {
          ab_variants?: Json | null
          audience_filter?: Json | null
          audience_source?: string
          category?: string
          created_at?: string
          created_by?: string | null
          id?: string
          name: string
          scheduled_at?: string | null
          sent_at?: string | null
          status?: string
          target_country?: string | null
          target_role?: string | null
          template_id?: string | null
          template_key?: string | null
          total_recipients?: number
          updated_at?: string
        }
        Update: {
          ab_variants?: Json | null
          audience_filter?: Json | null
          audience_source?: string
          category?: string
          created_at?: string
          created_by?: string | null
          id?: string
          name?: string
          scheduled_at?: string | null
          sent_at?: string | null
          status?: string
          target_country?: string | null
          target_role?: string | null
          template_id?: string | null
          template_key?: string | null
          total_recipients?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "email_campaigns_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "email_template_stats"
            referencedColumns: ["template_id"]
          },
          {
            foreignKeyName: "email_campaigns_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "email_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      email_events: {
        Row: {
          created_at: string
          event_type: string
          id: string
          metadata: Json | null
          occurred_at: string
          raw_payload: Json
          resend_email_id: string
          send_id: string | null
          url: string | null
        }
        Insert: {
          created_at?: string
          event_type: string
          id?: string
          metadata?: Json | null
          occurred_at: string
          raw_payload?: Json
          resend_email_id: string
          send_id?: string | null
          url?: string | null
        }
        Update: {
          created_at?: string
          event_type?: string
          id?: string
          metadata?: Json | null
          occurred_at?: string
          raw_payload?: Json
          resend_email_id?: string
          send_id?: string | null
          url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "email_events_send_id_fkey"
            columns: ["send_id"]
            isOneToOne: false
            referencedRelation: "email_sends"
            referencedColumns: ["id"]
          },
        ]
      }
      email_sends: {
        Row: {
          bounced_at: string | null
          campaign_id: string | null
          clicked_at: string | null
          created_at: string
          delivered_at: string | null
          id: string
          metadata: Json | null
          opened_at: string | null
          recipient_country: string | null
          recipient_email: string
          recipient_id: string | null
          recipient_role: string | null
          resend_email_id: string | null
          sent_at: string
          status: string
          subject: string
          template_key: string
          variant: string | null
        }
        Insert: {
          bounced_at?: string | null
          campaign_id?: string | null
          clicked_at?: string | null
          created_at?: string
          delivered_at?: string | null
          id?: string
          metadata?: Json | null
          opened_at?: string | null
          recipient_country?: string | null
          recipient_email: string
          recipient_id?: string | null
          recipient_role?: string | null
          resend_email_id?: string | null
          sent_at?: string
          status?: string
          subject: string
          template_key: string
          variant?: string | null
        }
        Update: {
          bounced_at?: string | null
          campaign_id?: string | null
          clicked_at?: string | null
          created_at?: string
          delivered_at?: string | null
          id?: string
          metadata?: Json | null
          opened_at?: string | null
          recipient_country?: string | null
          recipient_email?: string
          recipient_id?: string | null
          recipient_role?: string | null
          resend_email_id?: string | null
          sent_at?: string
          status?: string
          subject?: string
          template_key?: string
          variant?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "email_sends_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "email_campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_sends_recipient_id_fkey"
            columns: ["recipient_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_sends_recipient_id_fkey"
            columns: ["recipient_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_sends_recipient_id_fkey"
            columns: ["recipient_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      email_template_versions: {
        Row: {
          change_note: string | null
          content_json: Json
          created_at: string
          created_by: string | null
          id: string
          subject_template: string
          template_id: string
          text_template: string | null
          variables: Json
          version_number: number
        }
        Insert: {
          change_note?: string | null
          content_json?: Json
          created_at?: string
          created_by?: string | null
          id?: string
          subject_template: string
          template_id: string
          text_template?: string | null
          variables?: Json
          version_number: number
        }
        Update: {
          change_note?: string | null
          content_json?: Json
          created_at?: string
          created_by?: string | null
          id?: string
          subject_template?: string
          template_id?: string
          text_template?: string | null
          variables?: Json
          version_number?: number
        }
        Relationships: [
          {
            foreignKeyName: "email_template_versions_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "email_template_stats"
            referencedColumns: ["template_id"]
          },
          {
            foreignKeyName: "email_template_versions_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "email_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      email_templates: {
        Row: {
          category: string
          content_json: Json
          created_at: string
          current_version: number
          description: string | null
          id: string
          is_active: boolean
          name: string
          subject_template: string
          template_key: string
          text_template: string | null
          updated_at: string
          variables: Json
        }
        Insert: {
          category?: string
          content_json?: Json
          created_at?: string
          current_version?: number
          description?: string | null
          id?: string
          is_active?: boolean
          name: string
          subject_template: string
          template_key: string
          text_template?: string | null
          updated_at?: string
          variables?: Json
        }
        Update: {
          category?: string
          content_json?: Json
          created_at?: string
          current_version?: number
          description?: string | null
          id?: string
          is_active?: boolean
          name?: string
          subject_template?: string
          template_key?: string
          text_template?: string | null
          updated_at?: string
          variables?: Json
        }
        Relationships: []
      }
      error_logs: {
        Row: {
          correlation_id: string | null
          created_at: string
          error_code: string | null
          error_message: string
          error_type: string
          function_name: string | null
          id: string
          metadata: Json | null
          request_body: Json | null
          request_method: string | null
          request_path: string | null
          severity: string
          source: string
          stack_trace: string | null
          user_id: string | null
        }
        Insert: {
          correlation_id?: string | null
          created_at?: string
          error_code?: string | null
          error_message: string
          error_type: string
          function_name?: string | null
          id?: string
          metadata?: Json | null
          request_body?: Json | null
          request_method?: string | null
          request_path?: string | null
          severity?: string
          source: string
          stack_trace?: string | null
          user_id?: string | null
        }
        Update: {
          correlation_id?: string | null
          created_at?: string
          error_code?: string | null
          error_message?: string
          error_type?: string
          function_name?: string | null
          id?: string
          metadata?: Json | null
          request_body?: Json | null
          request_method?: string | null
          request_path?: string | null
          severity?: string
          source?: string
          stack_trace?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "error_logs_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "error_logs_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "error_logs_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      events: {
        Row: {
          anonymous_id: string | null
          browser: string | null
          country: string | null
          created_at: string
          device: string | null
          entity_id: string | null
          entity_type: string | null
          error_code: string | null
          error_message: string | null
          event_name: string
          id: string
          ip_hash: string | null
          properties: Json | null
          referrer_source: string | null
          resolved_user_id: string | null
          role: string | null
          session_id: string | null
          user_agent: string | null
          user_id: string | null
          utm: Json | null
        }
        Insert: {
          anonymous_id?: string | null
          browser?: string | null
          country?: string | null
          created_at?: string
          device?: string | null
          entity_id?: string | null
          entity_type?: string | null
          error_code?: string | null
          error_message?: string | null
          event_name: string
          id?: string
          ip_hash?: string | null
          properties?: Json | null
          referrer_source?: string | null
          resolved_user_id?: string | null
          role?: string | null
          session_id?: string | null
          user_agent?: string | null
          user_id?: string | null
          utm?: Json | null
        }
        Update: {
          anonymous_id?: string | null
          browser?: string | null
          country?: string | null
          created_at?: string
          device?: string | null
          entity_id?: string | null
          entity_type?: string | null
          error_code?: string | null
          error_message?: string | null
          event_name?: string
          id?: string
          ip_hash?: string | null
          properties?: Json | null
          referrer_source?: string | null
          resolved_user_id?: string | null
          role?: string | null
          session_id?: string | null
          user_agent?: string | null
          user_id?: string | null
          utm?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "events_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "events_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "events_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      feed_congrats: {
        Row: {
          created_at: string
          id: string
          target_id: string
          target_type: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          target_id: string
          target_type: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          target_id?: string
          target_type?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "feed_congrats_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "feed_congrats_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "feed_congrats_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      feed_item_comments: {
        Row: {
          author_id: string
          content: string
          created_at: string
          deleted_at: string | null
          feed_item_id: string
          id: string
        }
        Insert: {
          author_id: string
          content: string
          created_at?: string
          deleted_at?: string | null
          feed_item_id: string
          id?: string
        }
        Update: {
          author_id?: string
          content?: string
          created_at?: string
          deleted_at?: string | null
          feed_item_id?: string
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "feed_item_comments_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "feed_item_comments_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "feed_item_comments_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "feed_item_comments_feed_item_id_fkey"
            columns: ["feed_item_id"]
            isOneToOne: false
            referencedRelation: "home_feed_items"
            referencedColumns: ["id"]
          },
        ]
      }
      gallery_photos: {
        Row: {
          alt_text: string | null
          caption: string | null
          created_at: string
          file_name: string | null
          file_size: number | null
          id: string
          order_index: number
          photo_url: string
          updated_at: string
          user_id: string
        }
        Insert: {
          alt_text?: string | null
          caption?: string | null
          created_at?: string
          file_name?: string | null
          file_size?: number | null
          id?: string
          order_index?: number
          photo_url: string
          updated_at?: string
          user_id: string
        }
        Update: {
          alt_text?: string | null
          caption?: string | null
          created_at?: string
          file_name?: string | null
          file_size?: number | null
          id?: string
          order_index?: number
          photo_url?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      hockia_ai_chats: {
        Row: {
          created_at: string
          id: string
          kind: string
          link: string | null
          messages: Json
          summary: string | null
          title: string
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          kind?: string
          link?: string | null
          messages?: Json
          summary?: string | null
          title: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          created_at?: string
          id?: string
          kind?: string
          link?: string | null
          messages?: Json
          summary?: string | null
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "hockia_ai_chats_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hockia_ai_chats_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hockia_ai_chats_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      hockia_ai_feedback: {
        Row: {
          answer: string | null
          answer_kind: string | null
          comment: string | null
          created_at: string
          id: string
          language: string | null
          message_id: string
          question: string | null
          rating: string
          reason: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          answer?: string | null
          answer_kind?: string | null
          comment?: string | null
          created_at?: string
          id?: string
          language?: string | null
          message_id: string
          question?: string | null
          rating: string
          reason?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          answer?: string | null
          answer_kind?: string | null
          comment?: string | null
          created_at?: string
          id?: string
          language?: string | null
          message_id?: string
          question?: string | null
          rating?: string
          reason?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "hockia_ai_feedback_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      home_feed_items: {
        Row: {
          author_country_id: number | null
          author_profile_id: string | null
          author_role: string | null
          comment_count: number
          comments_enabled: boolean
          created_at: string
          deleted_at: string | null
          id: string
          is_test_account: boolean
          item_type: string
          metadata: Json
          source_id: string
          source_type: string
        }
        Insert: {
          author_country_id?: number | null
          author_profile_id?: string | null
          author_role?: string | null
          comment_count?: number
          comments_enabled?: boolean
          created_at?: string
          deleted_at?: string | null
          id?: string
          is_test_account?: boolean
          item_type: string
          metadata?: Json
          source_id: string
          source_type: string
        }
        Update: {
          author_country_id?: number | null
          author_profile_id?: string | null
          author_role?: string | null
          comment_count?: number
          comments_enabled?: boolean
          created_at?: string
          deleted_at?: string | null
          id?: string
          is_test_account?: boolean
          item_type?: string
          metadata?: Json
          source_id?: string
          source_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "home_feed_items_author_country_id_fkey"
            columns: ["author_country_id"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "home_feed_items_author_country_id_fkey"
            columns: ["author_country_id"]
            isOneToOne: false
            referencedRelation: "world_countries_with_directory"
            referencedColumns: ["country_id"]
          },
          {
            foreignKeyName: "home_feed_items_author_profile_id_fkey"
            columns: ["author_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "home_feed_items_author_profile_id_fkey"
            columns: ["author_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "home_feed_items_author_profile_id_fkey"
            columns: ["author_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      home_module_impressions: {
        Row: {
          created_at: string
          hour_bucket: string | null
          id: string
          module_id: string
          position: number
          role: string | null
          user_id: string
        }
        Insert: {
          created_at?: string
          hour_bucket?: string | null
          id?: string
          module_id: string
          position?: number
          role?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          hour_bucket?: string | null
          id?: string
          module_id?: string
          position?: number
          role?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "home_module_impressions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "home_module_impressions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "home_module_impressions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      investor_share_tokens: {
        Row: {
          access_count: number
          created_at: string
          created_by: string
          expires_at: string | null
          id: string
          last_accessed_at: string | null
          name: string
          revoked_at: string | null
          token: string
        }
        Insert: {
          access_count?: number
          created_at?: string
          created_by: string
          expires_at?: string | null
          id?: string
          last_accessed_at?: string | null
          name?: string
          revoked_at?: string | null
          token: string
        }
        Update: {
          access_count?: number
          created_at?: string
          created_by?: string
          expires_at?: string | null
          id?: string
          last_accessed_at?: string | null
          name?: string
          revoked_at?: string | null
          token?: string
        }
        Relationships: [
          {
            foreignKeyName: "investor_share_tokens_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "investor_share_tokens_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "investor_share_tokens_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      juniors_waitlist: {
        Row: {
          created_at: string
          date_of_birth: string | null
          email: string
          id: string
          source: string
        }
        Insert: {
          created_at?: string
          date_of_birth?: string | null
          email: string
          id?: string
          source?: string
        }
        Update: {
          created_at?: string
          date_of_birth?: string | null
          email?: string
          id?: string
          source?: string
        }
        Relationships: []
      }
      message_digest_queue: {
        Row: {
          batch_ts: string
          created_at: string
          id: string
          notification_ids: string[]
          processed_at: string | null
          recipient_id: string
        }
        Insert: {
          batch_ts?: string
          created_at?: string
          id?: string
          notification_ids: string[]
          processed_at?: string | null
          recipient_id: string
        }
        Update: {
          batch_ts?: string
          created_at?: string
          id?: string
          notification_ids?: string[]
          processed_at?: string | null
          recipient_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "message_digest_queue_recipient_id_fkey"
            columns: ["recipient_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_digest_queue_recipient_id_fkey"
            columns: ["recipient_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_digest_queue_recipient_id_fkey"
            columns: ["recipient_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      messages: {
        Row: {
          content: string
          conversation_id: string
          deleted_at: string | null
          edited_at: string | null
          id: string
          idempotency_key: string | null
          metadata: Json | null
          read_at: string | null
          sender_id: string
          sent_at: string
        }
        Insert: {
          content: string
          conversation_id: string
          deleted_at?: string | null
          edited_at?: string | null
          id?: string
          idempotency_key?: string | null
          metadata?: Json | null
          read_at?: string | null
          sender_id: string
          sent_at?: string
        }
        Update: {
          content?: string
          conversation_id?: string
          deleted_at?: string | null
          edited_at?: string | null
          id?: string
          idempotency_key?: string | null
          metadata?: Json | null
          read_at?: string | null
          sender_id?: string
          sent_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      new_conversation_log: {
        Row: {
          conversation_id: string | null
          created_at: string
          first_message_at: string | null
          first_message_hash: string | null
          first_message_loose_key: string | null
          id: number
          other_user_id: string
          user_id: string
        }
        Insert: {
          conversation_id?: string | null
          created_at?: string
          first_message_at?: string | null
          first_message_hash?: string | null
          first_message_loose_key?: string | null
          id?: number
          other_user_id: string
          user_id: string
        }
        Update: {
          conversation_id?: string | null
          created_at?: string
          first_message_at?: string | null
          first_message_hash?: string | null
          first_message_loose_key?: string | null
          id?: number
          other_user_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "new_conversation_log_other_user_id_fkey"
            columns: ["other_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "new_conversation_log_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      onboarding_reminder_queue: {
        Row: {
          created_at: string
          id: string
          processed_at: string | null
          recipient_id: string
          reminder_number: number
        }
        Insert: {
          created_at?: string
          id?: string
          processed_at?: string | null
          recipient_id: string
          reminder_number: number
        }
        Update: {
          created_at?: string
          id?: string
          processed_at?: string | null
          recipient_id?: string
          reminder_number?: number
        }
        Relationships: [
          {
            foreignKeyName: "onboarding_reminder_queue_recipient_id_fkey"
            columns: ["recipient_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "onboarding_reminder_queue_recipient_id_fkey"
            columns: ["recipient_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "onboarding_reminder_queue_recipient_id_fkey"
            columns: ["recipient_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      opportunities: {
        Row: {
          application_deadline: string | null
          auto_closed_at: string | null
          availability_required: boolean
          benefits: string[]
          closed_at: string | null
          closed_reason: string | null
          club_id: string
          compensation: string | null
          compensation_required: boolean
          contact_email: string | null
          contact_phone: string | null
          cover_url: string | null
          created_at: string
          custom_benefits: string[]
          description: string | null
          duration_text: string | null
          eu_passport_required: boolean
          filled_via_hockia: boolean | null
          gender: Database["public"]["Enums"]["opportunity_gender"] | null
          id: string
          level_required: boolean
          level_sought: string | null
          location_city: string
          location_country: string
          location_required: boolean
          opportunity_type: Database["public"]["Enums"]["opportunity_type"]
          organization_name: string | null
          position: Database["public"]["Enums"]["opportunity_position"] | null
          position_required: boolean
          priority: Database["public"]["Enums"]["opportunity_priority"] | null
          published_at: string | null
          recruitment_problem: string | null
          requirements: string[]
          search_vector: unknown
          specialist_skills_wanted: string[]
          specialists_required: boolean
          start_date: string | null
          status: Database["public"]["Enums"]["opportunity_status"]
          still_open_confirmed_at: string | null
          taken_down_at: string | null
          taken_down_by: string | null
          title: string
          updated_at: string
          version: number
          world_club_id: string | null
          work_visa_ok: boolean
        }
        Insert: {
          application_deadline?: string | null
          auto_closed_at?: string | null
          availability_required?: boolean
          benefits?: string[]
          closed_at?: string | null
          closed_reason?: string | null
          club_id: string
          compensation?: string | null
          compensation_required?: boolean
          contact_email?: string | null
          contact_phone?: string | null
          cover_url?: string | null
          created_at?: string
          custom_benefits?: string[]
          description?: string | null
          duration_text?: string | null
          eu_passport_required?: boolean
          filled_via_hockia?: boolean | null
          gender?: Database["public"]["Enums"]["opportunity_gender"] | null
          id?: string
          level_required?: boolean
          level_sought?: string | null
          location_city: string
          location_country: string
          location_required?: boolean
          opportunity_type?: Database["public"]["Enums"]["opportunity_type"]
          organization_name?: string | null
          position?: Database["public"]["Enums"]["opportunity_position"] | null
          position_required?: boolean
          priority?: Database["public"]["Enums"]["opportunity_priority"] | null
          published_at?: string | null
          recruitment_problem?: string | null
          requirements?: string[]
          search_vector?: unknown
          specialist_skills_wanted?: string[]
          specialists_required?: boolean
          start_date?: string | null
          status?: Database["public"]["Enums"]["opportunity_status"]
          still_open_confirmed_at?: string | null
          taken_down_at?: string | null
          taken_down_by?: string | null
          title: string
          updated_at?: string
          version?: number
          world_club_id?: string | null
          work_visa_ok?: boolean
        }
        Update: {
          application_deadline?: string | null
          auto_closed_at?: string | null
          availability_required?: boolean
          benefits?: string[]
          closed_at?: string | null
          closed_reason?: string | null
          club_id?: string
          compensation?: string | null
          compensation_required?: boolean
          contact_email?: string | null
          contact_phone?: string | null
          cover_url?: string | null
          created_at?: string
          custom_benefits?: string[]
          description?: string | null
          duration_text?: string | null
          eu_passport_required?: boolean
          filled_via_hockia?: boolean | null
          gender?: Database["public"]["Enums"]["opportunity_gender"] | null
          id?: string
          level_required?: boolean
          level_sought?: string | null
          location_city?: string
          location_country?: string
          location_required?: boolean
          opportunity_type?: Database["public"]["Enums"]["opportunity_type"]
          organization_name?: string | null
          position?: Database["public"]["Enums"]["opportunity_position"] | null
          position_required?: boolean
          priority?: Database["public"]["Enums"]["opportunity_priority"] | null
          published_at?: string | null
          recruitment_problem?: string | null
          requirements?: string[]
          search_vector?: unknown
          specialist_skills_wanted?: string[]
          specialists_required?: boolean
          start_date?: string | null
          status?: Database["public"]["Enums"]["opportunity_status"]
          still_open_confirmed_at?: string | null
          taken_down_at?: string | null
          taken_down_by?: string | null
          title?: string
          updated_at?: string
          version?: number
          world_club_id?: string | null
          work_visa_ok?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "opportunities_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opportunities_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opportunities_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opportunities_world_club_id_fkey"
            columns: ["world_club_id"]
            isOneToOne: false
            referencedRelation: "world_clubs"
            referencedColumns: ["id"]
          },
        ]
      }
      opportunity_applications: {
        Row: {
          ai_feedback: Json | null
          applicant_id: string
          applied_at: string
          id: string
          metadata: Json
          opportunity_id: string
          status: Database["public"]["Enums"]["application_status"]
          updated_at: string
        }
        Insert: {
          ai_feedback?: Json | null
          applicant_id: string
          applied_at?: string
          id?: string
          metadata?: Json
          opportunity_id: string
          status?: Database["public"]["Enums"]["application_status"]
          updated_at?: string
        }
        Update: {
          ai_feedback?: Json | null
          applicant_id?: string
          applied_at?: string
          id?: string
          metadata?: Json
          opportunity_id?: string
          status?: Database["public"]["Enums"]["application_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "opportunity_applications_applicant_id_fkey"
            columns: ["applicant_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opportunity_applications_applicant_id_fkey"
            columns: ["applicant_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opportunity_applications_applicant_id_fkey"
            columns: ["applicant_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opportunity_applications_opportunity_id_fkey"
            columns: ["opportunity_id"]
            isOneToOne: false
            referencedRelation: "opportunities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opportunity_applications_opportunity_id_fkey"
            columns: ["opportunity_id"]
            isOneToOne: false
            referencedRelation: "public_opportunities"
            referencedColumns: ["id"]
          },
        ]
      }
      opportunity_freshness_prompts: {
        Row: {
          asked_at: string
          opportunity_id: string
          publisher_id: string
          reason: string
          reminded_at: string | null
        }
        Insert: {
          asked_at?: string
          opportunity_id: string
          publisher_id: string
          reason: string
          reminded_at?: string | null
        }
        Update: {
          asked_at?: string
          opportunity_id?: string
          publisher_id?: string
          reason?: string
          reminded_at?: string | null
        }
        Relationships: []
      }
      opportunity_first_publications: {
        Row: {
          email_claimed_at: string | null
          first_published_at: string
          opportunity_id: string
        }
        Insert: {
          email_claimed_at?: string | null
          first_published_at?: string
          opportunity_id: string
        }
        Update: {
          email_claimed_at?: string | null
          first_published_at?: string
          opportunity_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "opportunity_first_publications_opportunity_id_fkey"
            columns: ["opportunity_id"]
            isOneToOne: true
            referencedRelation: "opportunities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opportunity_first_publications_opportunity_id_fkey"
            columns: ["opportunity_id"]
            isOneToOne: true
            referencedRelation: "public_opportunities"
            referencedColumns: ["id"]
          },
        ]
      }
      opportunity_inbox_state: {
        Row: {
          last_seen_at: string
          updated_at: string
          user_id: string
        }
        Insert: {
          last_seen_at?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          last_seen_at?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "opportunity_inbox_state_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opportunity_inbox_state_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opportunity_inbox_state_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      opportunity_renewal_queue: {
        Row: {
          attempts: number
          created_at: string
          id: string
          last_error: string | null
          opportunity_id: string
          processed_at: string | null
          publisher_id: string
          sweep_date: string
        }
        Insert: {
          attempts?: number
          created_at?: string
          id?: string
          last_error?: string | null
          opportunity_id: string
          processed_at?: string | null
          publisher_id: string
          sweep_date?: string
        }
        Update: {
          attempts?: number
          created_at?: string
          id?: string
          last_error?: string | null
          opportunity_id?: string
          processed_at?: string | null
          publisher_id?: string
          sweep_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "opportunity_renewal_queue_opportunity_id_fkey"
            columns: ["opportunity_id"]
            isOneToOne: false
            referencedRelation: "opportunities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opportunity_renewal_queue_opportunity_id_fkey"
            columns: ["opportunity_id"]
            isOneToOne: false
            referencedRelation: "public_opportunities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opportunity_renewal_queue_publisher_id_fkey"
            columns: ["publisher_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opportunity_renewal_queue_publisher_id_fkey"
            columns: ["publisher_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opportunity_renewal_queue_publisher_id_fkey"
            columns: ["publisher_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      outreach_contacts: {
        Row: {
          club_name: string
          contact_name: string | null
          converted_at: string | null
          converted_profile_id: string | null
          country: string | null
          created_at: string
          email: string
          first_contacted_at: string | null
          id: string
          imported_by: string | null
          instagram: string | null
          last_contacted_at: string | null
          notes: string | null
          phone: string | null
          role_at_club: string | null
          source: string
          status: string
          updated_at: string
          world_club_id: string | null
        }
        Insert: {
          club_name: string
          contact_name?: string | null
          converted_at?: string | null
          converted_profile_id?: string | null
          country?: string | null
          created_at?: string
          email: string
          first_contacted_at?: string | null
          id?: string
          imported_by?: string | null
          instagram?: string | null
          last_contacted_at?: string | null
          notes?: string | null
          phone?: string | null
          role_at_club?: string | null
          source?: string
          status?: string
          updated_at?: string
          world_club_id?: string | null
        }
        Update: {
          club_name?: string
          contact_name?: string | null
          converted_at?: string | null
          converted_profile_id?: string | null
          country?: string | null
          created_at?: string
          email?: string
          first_contacted_at?: string | null
          id?: string
          imported_by?: string | null
          instagram?: string | null
          last_contacted_at?: string | null
          notes?: string | null
          phone?: string | null
          role_at_club?: string | null
          source?: string
          status?: string
          updated_at?: string
          world_club_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "outreach_contacts_converted_profile_id_fkey"
            columns: ["converted_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "outreach_contacts_converted_profile_id_fkey"
            columns: ["converted_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "outreach_contacts_converted_profile_id_fkey"
            columns: ["converted_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "outreach_contacts_world_club_id_fkey"
            columns: ["world_club_id"]
            isOneToOne: false
            referencedRelation: "world_clubs"
            referencedColumns: ["id"]
          },
        ]
      }
      player_full_game_videos: {
        Row: {
          competition: string | null
          created_at: string
          display_order: number
          id: string
          match_date: string | null
          match_title: string
          minutes_played: number | null
          notes: string | null
          opponent_team: string | null
          player_team: string | null
          position_played: string | null
          shirt_number: number | null
          updated_at: string
          user_id: string
          video_url: string
          visibility: string
        }
        Insert: {
          competition?: string | null
          created_at?: string
          display_order?: number
          id?: string
          match_date?: string | null
          match_title: string
          minutes_played?: number | null
          notes?: string | null
          opponent_team?: string | null
          player_team?: string | null
          position_played?: string | null
          shirt_number?: number | null
          updated_at?: string
          user_id: string
          video_url: string
          visibility?: string
        }
        Update: {
          competition?: string | null
          created_at?: string
          display_order?: number
          id?: string
          match_date?: string | null
          match_title?: string
          minutes_played?: number | null
          notes?: string | null
          opponent_team?: string | null
          player_team?: string | null
          position_played?: string | null
          shirt_number?: number | null
          updated_at?: string
          user_id?: string
          video_url?: string
          visibility?: string
        }
        Relationships: [
          {
            foreignKeyName: "player_full_game_videos_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "player_full_game_videos_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "player_full_game_videos_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      player_videos: {
        Row: {
          cf_uid: string | null
          created_at: string
          description: string | null
          display_order: number
          duration_seconds: number | null
          error_reason: string | null
          id: string
          kind: string
          playback_id: string | null
          provider: string
          status: string
          thumbnail_url: string | null
          title: string
          updated_at: string
          user_id: string
          visibility: string
        }
        Insert: {
          cf_uid?: string | null
          created_at?: string
          description?: string | null
          display_order?: number
          duration_seconds?: number | null
          error_reason?: string | null
          id?: string
          kind?: string
          playback_id?: string | null
          provider?: string
          status?: string
          thumbnail_url?: string | null
          title: string
          updated_at?: string
          user_id: string
          visibility?: string
        }
        Update: {
          cf_uid?: string | null
          created_at?: string
          description?: string | null
          display_order?: number
          duration_seconds?: number | null
          error_reason?: string | null
          id?: string
          kind?: string
          playback_id?: string | null
          provider?: string
          status?: string
          thumbnail_url?: string | null
          title?: string
          updated_at?: string
          user_id?: string
          visibility?: string
        }
        Relationships: [
          {
            foreignKeyName: "player_videos_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "player_videos_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "player_videos_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      player_work_permits: {
        Row: {
          country_id: number
          created_at: string
          expires_on: string | null
          id: string
          player_id: string
          type: string
          updated_at: string
          valid_from: string | null
        }
        Insert: {
          country_id: number
          created_at?: string
          expires_on?: string | null
          id?: string
          player_id: string
          type: string
          updated_at?: string
          valid_from?: string | null
        }
        Update: {
          country_id?: number
          created_at?: string
          expires_on?: string | null
          id?: string
          player_id?: string
          type?: string
          updated_at?: string
          valid_from?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "player_work_permits_country_id_fkey"
            columns: ["country_id"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "player_work_permits_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "player_work_permits_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "player_work_permits_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      post_comments: {
        Row: {
          author_id: string
          content: string
          created_at: string
          deleted_at: string | null
          id: string
          post_id: string
        }
        Insert: {
          author_id: string
          content: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          post_id: string
        }
        Update: {
          author_id?: string
          content?: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          post_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "post_comments_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "post_comments_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "post_comments_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "post_comments_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "user_posts"
            referencedColumns: ["id"]
          },
        ]
      }
      post_likes: {
        Row: {
          created_at: string
          id: string
          post_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          post_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          post_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "post_likes_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "user_posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "post_likes_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "post_likes_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "post_likes_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      product_health_snapshots: {
        Row: {
          computed_at: string
          diagnostics: Json
          overall_score: number
          snapshot_date: string
          sub_scores: Json
          tier: string
        }
        Insert: {
          computed_at: string
          diagnostics: Json
          overall_score: number
          snapshot_date: string
          sub_scores: Json
          tier: string
        }
        Update: {
          computed_at?: string
          diagnostics?: Json
          overall_score?: number
          snapshot_date?: string
          sub_scores?: Json
          tier?: string
        }
        Relationships: []
      }
      profile_comments: {
        Row: {
          author_profile_id: string
          content: string
          created_at: string
          id: string
          profile_id: string
          rating: Database["public"]["Enums"]["comment_rating"] | null
          status: Database["public"]["Enums"]["comment_status"]
          updated_at: string
        }
        Insert: {
          author_profile_id: string
          content: string
          created_at?: string
          id?: string
          profile_id: string
          rating?: Database["public"]["Enums"]["comment_rating"] | null
          status?: Database["public"]["Enums"]["comment_status"]
          updated_at?: string
        }
        Update: {
          author_profile_id?: string
          content?: string
          created_at?: string
          id?: string
          profile_id?: string
          rating?: Database["public"]["Enums"]["comment_rating"] | null
          status?: Database["public"]["Enums"]["comment_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "profile_comments_author_profile_id_fkey"
            columns: ["author_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_comments_author_profile_id_fkey"
            columns: ["author_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_comments_author_profile_id_fkey"
            columns: ["author_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_comments_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_comments_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_comments_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      profile_friendships: {
        Row: {
          accepted_at: string | null
          created_at: string
          id: string
          pair_key_lower: string | null
          pair_key_upper: string | null
          requester_id: string
          status: Database["public"]["Enums"]["friendship_status"]
          updated_at: string
          user_one: string
          user_two: string
        }
        Insert: {
          accepted_at?: string | null
          created_at?: string
          id?: string
          pair_key_lower?: string | null
          pair_key_upper?: string | null
          requester_id: string
          status?: Database["public"]["Enums"]["friendship_status"]
          updated_at?: string
          user_one: string
          user_two: string
        }
        Update: {
          accepted_at?: string | null
          created_at?: string
          id?: string
          pair_key_lower?: string | null
          pair_key_upper?: string | null
          requester_id?: string
          status?: Database["public"]["Enums"]["friendship_status"]
          updated_at?: string
          user_one?: string
          user_two?: string
        }
        Relationships: [
          {
            foreignKeyName: "profile_friendships_requester_id_fkey"
            columns: ["requester_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_friendships_requester_id_fkey"
            columns: ["requester_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_friendships_requester_id_fkey"
            columns: ["requester_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_friendships_user_one_fkey"
            columns: ["user_one"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_friendships_user_one_fkey"
            columns: ["user_one"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_friendships_user_one_fkey"
            columns: ["user_one"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_friendships_user_two_fkey"
            columns: ["user_two"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_friendships_user_two_fkey"
            columns: ["user_two"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_friendships_user_two_fkey"
            columns: ["user_two"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      profile_milestones: {
        Row: {
          achieved_at: string
          id: string
          milestone_type: string
          profile_id: string
        }
        Insert: {
          achieved_at?: string
          id?: string
          milestone_type: string
          profile_id: string
        }
        Update: {
          achieved_at?: string
          id?: string
          milestone_type?: string
          profile_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "profile_milestones_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_milestones_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_milestones_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      profile_notifications: {
        Row: {
          actor_profile_id: string | null
          cleared_at: string | null
          created_at: string
          emailed_at: string | null
          id: string
          kind: Database["public"]["Enums"]["profile_notification_kind"]
          metadata: Json
          read_at: string | null
          recipient_profile_id: string
          seen_at: string | null
          source_entity_id: string | null
          target_url: string | null
          updated_at: string
        }
        Insert: {
          actor_profile_id?: string | null
          cleared_at?: string | null
          created_at?: string
          emailed_at?: string | null
          id?: string
          kind: Database["public"]["Enums"]["profile_notification_kind"]
          metadata?: Json
          read_at?: string | null
          recipient_profile_id: string
          seen_at?: string | null
          source_entity_id?: string | null
          target_url?: string | null
          updated_at?: string
        }
        Update: {
          actor_profile_id?: string | null
          cleared_at?: string | null
          created_at?: string
          emailed_at?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["profile_notification_kind"]
          metadata?: Json
          read_at?: string | null
          recipient_profile_id?: string
          seen_at?: string | null
          source_entity_id?: string | null
          target_url?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "profile_notifications_actor_profile_id_fkey"
            columns: ["actor_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_notifications_actor_profile_id_fkey"
            columns: ["actor_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_notifications_actor_profile_id_fkey"
            columns: ["actor_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_notifications_recipient_profile_id_fkey"
            columns: ["recipient_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_notifications_recipient_profile_id_fkey"
            columns: ["recipient_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_notifications_recipient_profile_id_fkey"
            columns: ["recipient_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      profile_references: {
        Row: {
          accepted_at: string | null
          created_at: string
          endorsement_text: string | null
          id: string
          reference_id: string
          relationship_type: string
          request_note: string | null
          requester_id: string
          responded_at: string | null
          revoked_at: string | null
          revoked_by: string | null
          status: Database["public"]["Enums"]["profile_reference_status"]
          updated_at: string
        }
        Insert: {
          accepted_at?: string | null
          created_at?: string
          endorsement_text?: string | null
          id?: string
          reference_id: string
          relationship_type: string
          request_note?: string | null
          requester_id: string
          responded_at?: string | null
          revoked_at?: string | null
          revoked_by?: string | null
          status?: Database["public"]["Enums"]["profile_reference_status"]
          updated_at?: string
        }
        Update: {
          accepted_at?: string | null
          created_at?: string
          endorsement_text?: string | null
          id?: string
          reference_id?: string
          relationship_type?: string
          request_note?: string | null
          requester_id?: string
          responded_at?: string | null
          revoked_at?: string | null
          revoked_by?: string | null
          status?: Database["public"]["Enums"]["profile_reference_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "profile_references_reference_id_fkey"
            columns: ["reference_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_references_reference_id_fkey"
            columns: ["reference_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_references_reference_id_fkey"
            columns: ["reference_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_references_requester_id_fkey"
            columns: ["requester_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_references_requester_id_fkey"
            columns: ["requester_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_references_requester_id_fkey"
            columns: ["requester_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_references_revoked_by_fkey"
            columns: ["revoked_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_references_revoked_by_fkey"
            columns: ["revoked_by"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_references_revoked_by_fkey"
            columns: ["revoked_by"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      profile_search_appearances: {
        Row: {
          created_at: string
          filters: Json
          hour_bucket: string | null
          id: string
          profile_id: string
          viewer_id: string
        }
        Insert: {
          created_at?: string
          filters?: Json
          hour_bucket?: string | null
          id?: string
          profile_id: string
          viewer_id: string
        }
        Update: {
          created_at?: string
          filters?: Json
          hour_bucket?: string | null
          id?: string
          profile_id?: string
          viewer_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "profile_search_appearances_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_search_appearances_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_search_appearances_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_search_appearances_viewer_id_fkey"
            columns: ["viewer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_search_appearances_viewer_id_fkey"
            columns: ["viewer_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_search_appearances_viewer_id_fkey"
            columns: ["viewer_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      profile_view_email_queue: {
        Row: {
          anonymous_viewers: number
          created_at: string
          id: string
          processed_at: string | null
          recipient_id: string
          top_viewer_ids: string[]
          total_views: number
          unique_viewers: number
          viewers_by_role: Json | null
          views_prior_7d: number | null
        }
        Insert: {
          anonymous_viewers?: number
          created_at?: string
          id?: string
          processed_at?: string | null
          recipient_id: string
          top_viewer_ids?: string[]
          total_views?: number
          unique_viewers?: number
          viewers_by_role?: Json | null
          views_prior_7d?: number | null
        }
        Update: {
          anonymous_viewers?: number
          created_at?: string
          id?: string
          processed_at?: string | null
          recipient_id?: string
          top_viewer_ids?: string[]
          total_views?: number
          unique_viewers?: number
          viewers_by_role?: Json | null
          views_prior_7d?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "profile_view_email_queue_recipient_id_fkey"
            columns: ["recipient_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_view_email_queue_recipient_id_fkey"
            columns: ["recipient_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_view_email_queue_recipient_id_fkey"
            columns: ["recipient_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          accepted_friend_count: number
          accepted_reference_count: number
          acquisition_meta: Json | null
          acquisition_source: string | null
          availability_confirmed_at: string | null
          availability_duration: string | null
          available_for_appointments: boolean | null
          available_from: string | null
          avatar_full_url: string | null
          avatar_url: string | null
          base_city: string | null
          base_country_id: number | null
          base_location: string | null
          bio: string | null
          blocked_at: string | null
          blocked_by: string | null
          blocked_reason: string | null
          brand_representation: string | null
          browse_anonymously: boolean
          career_entry_count: number
          category_confirmation_needed: boolean
          club_bio: string | null
          club_history: string | null
          club_media_count: number
          coach_current_role: string | null
          coach_recruits_for_team: boolean
          coach_specialization: string | null
          coach_specialization_custom: string | null
          coach_other_specializations: string[]
          coaching_categories: string[] | null
          contact_email: string | null
          contact_email_masked: string | null
          contact_email_public: boolean
          created_at: string
          current_club: string | null
          current_world_club_id: string | null
          date_of_birth: string | null
          dob_required_since: string | null
          email: string
          federation: string | null
          frozen_minor_at: string | null
          full_game_video_count: number
          full_match_visibility: string
          full_name: string | null
          gallery_photo_count: number
          gender: string | null
          highlight_video_url: string | null
          highlight_visibility: string
          id: string
          is_blocked: boolean
          is_test_account: boolean
          is_verified: boolean
          languages: string[] | null
          last_active_at: string | null
          last_check_in_prompt_at: string | null
          last_meaningful_update_at: string | null
          last_message_email_at: string | null
          last_officiated_at: string | null
          last_platform: string | null
          last_profile_view_email_at: string | null
          last_profile_view_pulse_at: string | null
          league_division: string | null
          level_target: string | null
          mens_league_division: string | null
          mens_league_id: number | null
          nationality: string | null
          nationality_country_id: number | null
          nationality2_country_id: number | null
          notify_applications: boolean
          notify_friends: boolean
          notify_messages: boolean
          notify_opportunities: boolean
          notify_profile_views: boolean
          notify_push: boolean
          notify_references: boolean
          officiating_specialization: string | null
          onboarding_completed: boolean
          onboarding_completed_at: string | null
          onboarding_started_at: string | null
          open_to_coach: boolean
          open_to_opportunities: boolean
          open_to_play: boolean
          opportunity_preference: string | null
          org_attested_18plus_at: string | null
          playing_category: string | null
          position: string | null
          post_count: number
          profile_completeness_pct: number
          relocation_countries_excluded: number[]
          relocation_countries_open: number[]
          relocation_willingness: string | null
          role: string
          search_vector: unknown
          secondary_position: string | null
          show_last_active: boolean
          social_links: Json | null
          specialist_skills: string[]
          umpire_appointment_count: number
          umpire_level: string | null
          umpire_since: number | null
          umpiring_categories: string[] | null
          updated_at: string
          username: string | null
          verified_at: string | null
          verified_by: string | null
          version: number
          website: string | null
          womens_league_division: string | null
          womens_league_id: number | null
          world_region_id: number | null
          year_founded: number | null
        }
        Insert: {
          accepted_friend_count?: number
          accepted_reference_count?: number
          acquisition_meta?: Json | null
          acquisition_source?: string | null
          availability_confirmed_at?: string | null
          availability_duration?: string | null
          available_for_appointments?: boolean | null
          available_from?: string | null
          avatar_full_url?: string | null
          avatar_url?: string | null
          base_city?: string | null
          base_country_id?: number | null
          base_location?: string | null
          bio?: string | null
          blocked_at?: string | null
          blocked_by?: string | null
          blocked_reason?: string | null
          brand_representation?: string | null
          browse_anonymously?: boolean
          career_entry_count?: number
          category_confirmation_needed?: boolean
          club_bio?: string | null
          club_history?: string | null
          club_media_count?: number
          coach_current_role?: string | null
          coach_recruits_for_team?: boolean
          coach_specialization?: string | null
          coach_specialization_custom?: string | null
          coach_other_specializations?: string[]
          coaching_categories?: string[] | null
          contact_email?: string | null
          contact_email_masked?: string | null
          contact_email_public?: boolean
          created_at?: string
          current_club?: string | null
          current_world_club_id?: string | null
          date_of_birth?: string | null
          dob_required_since?: string | null
          email: string
          federation?: string | null
          frozen_minor_at?: string | null
          full_game_video_count?: number
          full_match_visibility?: string
          full_name?: string | null
          gallery_photo_count?: number
          gender?: string | null
          highlight_video_url?: string | null
          highlight_visibility?: string
          id: string
          is_blocked?: boolean
          is_test_account?: boolean
          is_verified?: boolean
          languages?: string[] | null
          last_active_at?: string | null
          last_check_in_prompt_at?: string | null
          last_meaningful_update_at?: string | null
          last_message_email_at?: string | null
          last_officiated_at?: string | null
          last_platform?: string | null
          last_profile_view_email_at?: string | null
          last_profile_view_pulse_at?: string | null
          league_division?: string | null
          level_target?: string | null
          mens_league_division?: string | null
          mens_league_id?: number | null
          nationality?: string | null
          nationality_country_id?: number | null
          nationality2_country_id?: number | null
          notify_applications?: boolean
          notify_friends?: boolean
          notify_messages?: boolean
          notify_opportunities?: boolean
          notify_profile_views?: boolean
          notify_push?: boolean
          notify_references?: boolean
          officiating_specialization?: string | null
          onboarding_completed?: boolean
          onboarding_completed_at?: string | null
          onboarding_started_at?: string | null
          open_to_coach?: boolean
          open_to_opportunities?: boolean
          open_to_play?: boolean
          opportunity_preference?: string | null
          org_attested_18plus_at?: string | null
          playing_category?: string | null
          position?: string | null
          post_count?: number
          profile_completeness_pct?: number
          relocation_countries_excluded?: number[]
          relocation_countries_open?: number[]
          relocation_willingness?: string | null
          role: string
          search_vector?: unknown
          secondary_position?: string | null
          show_last_active?: boolean
          social_links?: Json | null
          specialist_skills?: string[]
          umpire_appointment_count?: number
          umpire_level?: string | null
          umpire_since?: number | null
          umpiring_categories?: string[] | null
          updated_at?: string
          username?: string | null
          verified_at?: string | null
          verified_by?: string | null
          version?: number
          website?: string | null
          womens_league_division?: string | null
          womens_league_id?: number | null
          world_region_id?: number | null
          year_founded?: number | null
        }
        Update: {
          accepted_friend_count?: number
          accepted_reference_count?: number
          acquisition_meta?: Json | null
          acquisition_source?: string | null
          availability_confirmed_at?: string | null
          availability_duration?: string | null
          available_for_appointments?: boolean | null
          available_from?: string | null
          avatar_full_url?: string | null
          avatar_url?: string | null
          base_city?: string | null
          base_country_id?: number | null
          base_location?: string | null
          bio?: string | null
          blocked_at?: string | null
          blocked_by?: string | null
          blocked_reason?: string | null
          brand_representation?: string | null
          browse_anonymously?: boolean
          career_entry_count?: number
          category_confirmation_needed?: boolean
          club_bio?: string | null
          club_history?: string | null
          club_media_count?: number
          coach_current_role?: string | null
          coach_recruits_for_team?: boolean
          coach_specialization?: string | null
          coach_specialization_custom?: string | null
          coach_other_specializations?: string[]
          coaching_categories?: string[] | null
          contact_email?: string | null
          contact_email_masked?: string | null
          contact_email_public?: boolean
          created_at?: string
          current_club?: string | null
          current_world_club_id?: string | null
          date_of_birth?: string | null
          dob_required_since?: string | null
          email?: string
          federation?: string | null
          frozen_minor_at?: string | null
          full_game_video_count?: number
          full_match_visibility?: string
          full_name?: string | null
          gallery_photo_count?: number
          gender?: string | null
          highlight_video_url?: string | null
          highlight_visibility?: string
          id?: string
          is_blocked?: boolean
          is_test_account?: boolean
          is_verified?: boolean
          languages?: string[] | null
          last_active_at?: string | null
          last_check_in_prompt_at?: string | null
          last_meaningful_update_at?: string | null
          last_message_email_at?: string | null
          last_officiated_at?: string | null
          last_platform?: string | null
          last_profile_view_email_at?: string | null
          last_profile_view_pulse_at?: string | null
          league_division?: string | null
          level_target?: string | null
          mens_league_division?: string | null
          mens_league_id?: number | null
          nationality?: string | null
          nationality_country_id?: number | null
          nationality2_country_id?: number | null
          notify_applications?: boolean
          notify_friends?: boolean
          notify_messages?: boolean
          notify_opportunities?: boolean
          notify_profile_views?: boolean
          notify_push?: boolean
          notify_references?: boolean
          officiating_specialization?: string | null
          onboarding_completed?: boolean
          onboarding_completed_at?: string | null
          onboarding_started_at?: string | null
          open_to_coach?: boolean
          open_to_opportunities?: boolean
          open_to_play?: boolean
          opportunity_preference?: string | null
          org_attested_18plus_at?: string | null
          playing_category?: string | null
          position?: string | null
          post_count?: number
          profile_completeness_pct?: number
          relocation_countries_excluded?: number[]
          relocation_countries_open?: number[]
          relocation_willingness?: string | null
          role?: string
          search_vector?: unknown
          secondary_position?: string | null
          show_last_active?: boolean
          social_links?: Json | null
          specialist_skills?: string[]
          umpire_appointment_count?: number
          umpire_level?: string | null
          umpire_since?: number | null
          umpiring_categories?: string[] | null
          updated_at?: string
          username?: string | null
          verified_at?: string | null
          verified_by?: string | null
          version?: number
          website?: string | null
          womens_league_division?: string | null
          womens_league_id?: number | null
          world_region_id?: number | null
          year_founded?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "profiles_base_country_id_fkey"
            columns: ["base_country_id"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_base_country_id_fkey"
            columns: ["base_country_id"]
            isOneToOne: false
            referencedRelation: "world_countries_with_directory"
            referencedColumns: ["country_id"]
          },
          {
            foreignKeyName: "profiles_current_world_club_id_fkey"
            columns: ["current_world_club_id"]
            isOneToOne: false
            referencedRelation: "world_clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_mens_league_id_fkey"
            columns: ["mens_league_id"]
            isOneToOne: false
            referencedRelation: "world_leagues"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_nationality_country_id_fkey"
            columns: ["nationality_country_id"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_nationality_country_id_fkey"
            columns: ["nationality_country_id"]
            isOneToOne: false
            referencedRelation: "world_countries_with_directory"
            referencedColumns: ["country_id"]
          },
          {
            foreignKeyName: "profiles_nationality2_country_id_fkey"
            columns: ["nationality2_country_id"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_nationality2_country_id_fkey"
            columns: ["nationality2_country_id"]
            isOneToOne: false
            referencedRelation: "world_countries_with_directory"
            referencedColumns: ["country_id"]
          },
          {
            foreignKeyName: "profiles_verified_by_fkey"
            columns: ["verified_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_verified_by_fkey"
            columns: ["verified_by"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_verified_by_fkey"
            columns: ["verified_by"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_womens_league_id_fkey"
            columns: ["womens_league_id"]
            isOneToOne: false
            referencedRelation: "world_leagues"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_world_region_id_fkey"
            columns: ["world_region_id"]
            isOneToOne: false
            referencedRelation: "world_province_stats"
            referencedColumns: ["province_id"]
          },
          {
            foreignKeyName: "profiles_world_region_id_fkey"
            columns: ["world_region_id"]
            isOneToOne: false
            referencedRelation: "world_provinces"
            referencedColumns: ["id"]
          },
        ]
      }
      publisher_responsiveness: {
        Row: {
          computed_at: string
          median_hours: number | null
          publisher_id: string
          sample_count: number
          tier: string | null
        }
        Insert: {
          computed_at?: string
          median_hours?: number | null
          publisher_id: string
          sample_count: number
          tier?: string | null
        }
        Update: {
          computed_at?: string
          median_hours?: number | null
          publisher_id?: string
          sample_count?: number
          tier?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "publisher_responsiveness_publisher_id_fkey"
            columns: ["publisher_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "publisher_responsiveness_publisher_id_fkey"
            columns: ["publisher_id"]
            isOneToOne: true
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "publisher_responsiveness_publisher_id_fkey"
            columns: ["publisher_id"]
            isOneToOne: true
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      push_subscriptions: {
        Row: {
          auth: string | null
          created_at: string
          endpoint: string | null
          fcm_token: string | null
          id: string
          last_used_at: string | null
          p256dh: string | null
          platform: string | null
          profile_id: string
          user_agent: string | null
        }
        Insert: {
          auth?: string | null
          created_at?: string
          endpoint?: string | null
          fcm_token?: string | null
          id?: string
          last_used_at?: string | null
          p256dh?: string | null
          platform?: string | null
          profile_id: string
          user_agent?: string | null
        }
        Update: {
          auth?: string | null
          created_at?: string
          endpoint?: string | null
          fcm_token?: string | null
          id?: string
          last_used_at?: string | null
          p256dh?: string | null
          platform?: string | null
          profile_id?: string
          user_agent?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "push_subscriptions_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "push_subscriptions_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "push_subscriptions_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      pwa_installs: {
        Row: {
          id: string
          installed_at: string
          platform: string
          profile_id: string
          user_agent: string | null
        }
        Insert: {
          id?: string
          installed_at?: string
          platform: string
          profile_id: string
          user_agent?: string | null
        }
        Update: {
          id?: string
          installed_at?: string
          platform?: string
          profile_id?: string
          user_agent?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pwa_installs_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pwa_installs_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pwa_installs_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      rate_limits: {
        Row: {
          action_type: string
          created_at: string
          id: string
          identifier: string
        }
        Insert: {
          action_type: string
          created_at?: string
          id?: string
          identifier: string
        }
        Update: {
          action_type?: string
          created_at?: string
          id?: string
          identifier?: string
        }
        Relationships: []
      }
      recruiting_context: {
        Row: {
          availability_required: boolean
          compensation_required: boolean
          competition_id: number | null
          created_at: string
          eu_required: boolean
          id: string
          is_active: boolean
          label: string | null
          level_required: boolean
          location_required: boolean
          opportunity_id: string | null
          owner_id: string
          position_required: boolean
          region: string | null
          specialists_required: boolean
          target_category: string | null
          target_compensation: string | null
          target_level: string | null
          target_location_country: string | null
          target_position: string | null
          target_problem: string | null
          target_role: string | null
          target_specialists: string[]
          target_start_date: string | null
          type: string
          updated_at: string
        }
        Insert: {
          availability_required?: boolean
          compensation_required?: boolean
          competition_id?: number | null
          created_at?: string
          eu_required?: boolean
          id?: string
          is_active?: boolean
          label?: string | null
          level_required?: boolean
          location_required?: boolean
          opportunity_id?: string | null
          owner_id: string
          position_required?: boolean
          region?: string | null
          specialists_required?: boolean
          target_category?: string | null
          target_compensation?: string | null
          target_level?: string | null
          target_location_country?: string | null
          target_position?: string | null
          target_problem?: string | null
          target_role?: string | null
          target_specialists?: string[]
          target_start_date?: string | null
          type: string
          updated_at?: string
        }
        Update: {
          availability_required?: boolean
          compensation_required?: boolean
          competition_id?: number | null
          created_at?: string
          eu_required?: boolean
          id?: string
          is_active?: boolean
          label?: string | null
          level_required?: boolean
          location_required?: boolean
          opportunity_id?: string | null
          owner_id?: string
          position_required?: boolean
          region?: string | null
          specialists_required?: boolean
          target_category?: string | null
          target_compensation?: string | null
          target_level?: string | null
          target_location_country?: string | null
          target_position?: string | null
          target_problem?: string | null
          target_role?: string | null
          target_specialists?: string[]
          target_start_date?: string | null
          type?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "recruiting_context_competition_id_fkey"
            columns: ["competition_id"]
            isOneToOne: false
            referencedRelation: "world_leagues"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recruiting_context_opportunity_id_fkey"
            columns: ["opportunity_id"]
            isOneToOne: false
            referencedRelation: "opportunities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recruiting_context_opportunity_id_fkey"
            columns: ["opportunity_id"]
            isOneToOne: false
            referencedRelation: "public_opportunities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recruiting_context_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recruiting_context_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recruiting_context_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      reference_reminder_queue: {
        Row: {
          created_at: string
          id: string
          processed_at: string | null
          recipient_id: string
          suggested_friend_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          processed_at?: string | null
          recipient_id: string
          suggested_friend_id: string
        }
        Update: {
          created_at?: string
          id?: string
          processed_at?: string | null
          recipient_id?: string
          suggested_friend_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reference_reminder_queue_recipient_id_fkey"
            columns: ["recipient_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reference_reminder_queue_recipient_id_fkey"
            columns: ["recipient_id"]
            isOneToOne: true
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reference_reminder_queue_recipient_id_fkey"
            columns: ["recipient_id"]
            isOneToOne: true
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reference_reminder_queue_suggested_friend_id_fkey"
            columns: ["suggested_friend_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reference_reminder_queue_suggested_friend_id_fkey"
            columns: ["suggested_friend_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reference_reminder_queue_suggested_friend_id_fkey"
            columns: ["suggested_friend_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      removed_account_notice_recipients: {
        Row: {
          created_at: string
          notification_id: string | null
          profile_id: string
          recipient_id: string
        }
        Insert: {
          created_at?: string
          notification_id?: string | null
          profile_id: string
          recipient_id: string
        }
        Update: {
          created_at?: string
          notification_id?: string | null
          profile_id?: string
          recipient_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "removed_account_notice_recipients_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "removed_account_notices"
            referencedColumns: ["profile_id"]
          },
          {
            foreignKeyName: "removed_account_notice_recipients_recipient_id_fkey"
            columns: ["recipient_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      removed_account_notices: {
        Row: {
          created_at: string
          created_by: string | null
          last_sent_at: string | null
          notified_count: number
          profile_id: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          last_sent_at?: string | null
          notified_count?: number
          profile_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          last_sent_at?: string | null
          notified_count?: number
          profile_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "removed_account_notices_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      role_outcome_answers: {
        Row: {
          answered_at: string
          asked_via: string
          dismiss_count: number
          hired_application_id: string | null
          opportunity_id: string
          outcome: string
          recruiter_id: string
        }
        Insert: {
          answered_at?: string
          asked_via: string
          dismiss_count?: number
          hired_application_id?: string | null
          opportunity_id: string
          outcome: string
          recruiter_id: string
        }
        Update: {
          answered_at?: string
          asked_via?: string
          dismiss_count?: number
          hired_application_id?: string | null
          opportunity_id?: string
          outcome?: string
          recruiter_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "role_outcome_answers_hired_application_id_fkey"
            columns: ["hired_application_id"]
            isOneToOne: false
            referencedRelation: "opportunity_applications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "role_outcome_answers_opportunity_id_fkey"
            columns: ["opportunity_id"]
            isOneToOne: true
            referencedRelation: "opportunities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "role_outcome_answers_recruiter_id_fkey"
            columns: ["recruiter_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      saved_profiles: {
        Row: {
          created_at: string
          id: string
          note: string | null
          owner_id: string
          saved_profile_id: string
          shortlist_id: string
          status: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          note?: string | null
          owner_id: string
          saved_profile_id: string
          shortlist_id: string
          status?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          note?: string | null
          owner_id?: string
          saved_profile_id?: string
          shortlist_id?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "saved_profiles_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "saved_profiles_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "saved_profiles_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "saved_profiles_saved_profile_id_fkey"
            columns: ["saved_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "saved_profiles_saved_profile_id_fkey"
            columns: ["saved_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "saved_profiles_saved_profile_id_fkey"
            columns: ["saved_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "saved_profiles_shortlist_id_fkey"
            columns: ["shortlist_id"]
            isOneToOne: false
            referencedRelation: "shortlists"
            referencedColumns: ["id"]
          },
        ]
      }
      shortlists: {
        Row: {
          created_at: string
          id: string
          is_default: boolean
          name: string
          owner_id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          is_default?: boolean
          name?: string
          owner_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          is_default?: boolean
          name?: string
          owner_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "shortlists_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shortlists_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shortlists_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      signup_attribution: {
        Row: {
          anonymous_id: string | null
          first_referrer: string | null
          first_seen_at: string | null
          first_source: string | null
          landing_path: string | null
          signup_at: string
          user_id: string
          utm: Json | null
        }
        Insert: {
          anonymous_id?: string | null
          first_referrer?: string | null
          first_seen_at?: string | null
          first_source?: string | null
          landing_path?: string | null
          signup_at?: string
          user_id: string
          utm?: Json | null
        }
        Update: {
          anonymous_id?: string | null
          first_referrer?: string | null
          first_seen_at?: string | null
          first_source?: string | null
          landing_path?: string | null
          signup_at?: string
          user_id?: string
          utm?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "signup_attribution_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "signup_attribution_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "signup_attribution_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      spam_signals: {
        Row: {
          first_seen_at: string
          id: string
          identical_count: number | null
          kind: string
          last_seen_at: string
          people_count: number
          refusal_count: number
          sample_text: string | null
          signal_key: string
          user_id: string
        }
        Insert: {
          first_seen_at?: string
          id?: string
          identical_count?: number | null
          kind: string
          last_seen_at?: string
          people_count?: number
          refusal_count?: number
          sample_text?: string | null
          signal_key: string
          user_id: string
        }
        Update: {
          first_seen_at?: string
          id?: string
          identical_count?: number | null
          kind?: string
          last_seen_at?: string
          people_count?: number
          refusal_count?: number
          sample_text?: string | null
          signal_key?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "spam_signals_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      storage_cleanup_queue: {
        Row: {
          attempts: number
          bucket_id: string
          id: string
          last_error: string | null
          object_path: string
          processed_at: string | null
          queued_at: string
          reason: string
          updated_at: string
        }
        Insert: {
          attempts?: number
          bucket_id: string
          id?: string
          last_error?: string | null
          object_path: string
          processed_at?: string | null
          queued_at?: string
          reason: string
          updated_at?: string
        }
        Update: {
          attempts?: number
          bucket_id?: string
          id?: string
          last_error?: string | null
          object_path?: string
          processed_at?: string | null
          queued_at?: string
          reason?: string
          updated_at?: string
        }
        Relationships: []
      }
      terms_acceptance: {
        Row: {
          accepted_at: string
          id: string
          user_id: string
          version: string
        }
        Insert: {
          accepted_at?: string
          id?: string
          user_id: string
          version?: string
        }
        Update: {
          accepted_at?: string
          id?: string
          user_id?: string
          version?: string
        }
        Relationships: []
      }
      umpire_appointments: {
        Row: {
          created_at: string
          description: string | null
          display_order: number
          end_date: string | null
          entry_type: Database["public"]["Enums"]["umpire_journey_entry_type"]
          event_name: string
          id: string
          image_url: string | null
          location_city: string | null
          location_country: string | null
          match_format: string | null
          match_level: string | null
          organizer: string | null
          start_date: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          description?: string | null
          display_order?: number
          end_date?: string | null
          entry_type?: Database["public"]["Enums"]["umpire_journey_entry_type"]
          event_name: string
          id?: string
          image_url?: string | null
          location_city?: string | null
          location_country?: string | null
          match_format?: string | null
          match_level?: string | null
          organizer?: string | null
          start_date?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          description?: string | null
          display_order?: number
          end_date?: string | null
          entry_type?: Database["public"]["Enums"]["umpire_journey_entry_type"]
          event_name?: string
          id?: string
          image_url?: string | null
          location_city?: string | null
          location_country?: string | null
          match_format?: string | null
          match_level?: string | null
          organizer?: string | null
          start_date?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "umpire_appointments_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "umpire_appointments_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "umpire_appointments_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      user_blocks: {
        Row: {
          blocked_id: string
          blocker_id: string
          created_at: string
          id: string
        }
        Insert: {
          blocked_id: string
          blocker_id: string
          created_at?: string
          id?: string
        }
        Update: {
          blocked_id?: string
          blocker_id?: string
          created_at?: string
          id?: string
        }
        Relationships: []
      }
      user_devices: {
        Row: {
          created_at: string
          id: string
          is_pwa: boolean
          last_seen_at: string
          platform: string
          profile_id: string
          user_agent: string | null
        }
        Insert: {
          created_at?: string
          id?: string
          is_pwa?: boolean
          last_seen_at?: string
          platform: string
          profile_id: string
          user_agent?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          is_pwa?: boolean
          last_seen_at?: string
          platform?: string
          profile_id?: string
          user_agent?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "user_devices_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_devices_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_devices_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      user_engagement_daily: {
        Row: {
          created_at: string
          date: string
          first_heartbeat_at: string | null
          heartbeat_count: number
          last_heartbeat_at: string | null
          session_count: number
          total_seconds: number
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          date: string
          first_heartbeat_at?: string | null
          heartbeat_count?: number
          last_heartbeat_at?: string | null
          session_count?: number
          total_seconds?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          date?: string
          first_heartbeat_at?: string | null
          heartbeat_count?: number
          last_heartbeat_at?: string | null
          session_count?: number
          total_seconds?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_engagement_daily_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_engagement_daily_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_engagement_daily_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      user_engagement_heartbeats: {
        Row: {
          created_at: string
          id: string
          session_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          session_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          session_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_engagement_heartbeats_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_engagement_heartbeats_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_engagement_heartbeats_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      user_feedback: {
        Row: {
          admin_notes: string | null
          app_version: string | null
          assigned_to: string | null
          body: string
          category: string
          created_at: string
          environment: string | null
          id: string
          is_urgent: boolean
          priority: string | null
          resolved_at: string | null
          route: string | null
          route_raw: string | null
          sentry_replay_url: string | null
          status: string
          updated_at: string
          user_agent: string | null
          user_id: string
          user_role: string
          viewport: string | null
        }
        Insert: {
          admin_notes?: string | null
          app_version?: string | null
          assigned_to?: string | null
          body: string
          category: string
          created_at?: string
          environment?: string | null
          id?: string
          is_urgent?: boolean
          priority?: string | null
          resolved_at?: string | null
          route?: string | null
          route_raw?: string | null
          sentry_replay_url?: string | null
          status?: string
          updated_at?: string
          user_agent?: string | null
          user_id: string
          user_role: string
          viewport?: string | null
        }
        Update: {
          admin_notes?: string | null
          app_version?: string | null
          assigned_to?: string | null
          body?: string
          category?: string
          created_at?: string
          environment?: string | null
          id?: string
          is_urgent?: boolean
          priority?: string | null
          resolved_at?: string | null
          route?: string | null
          route_raw?: string | null
          sentry_replay_url?: string | null
          status?: string
          updated_at?: string
          user_agent?: string | null
          user_id?: string
          user_role?: string
          viewport?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "user_feedback_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_feedback_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_feedback_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_feedback_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_feedback_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_feedback_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      user_posts: {
        Row: {
          author_id: string
          comment_count: number
          comments_enabled: boolean
          content: string
          created_at: string
          deleted_at: string | null
          id: string
          images: Json | null
          like_count: number
          metadata: Json | null
          post_type: string
          search_vector: unknown
          updated_at: string
        }
        Insert: {
          author_id: string
          comment_count?: number
          comments_enabled?: boolean
          content: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          images?: Json | null
          like_count?: number
          metadata?: Json | null
          post_type?: string
          search_vector?: unknown
          updated_at?: string
        }
        Update: {
          author_id?: string
          comment_count?: number
          comments_enabled?: boolean
          content?: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          images?: Json | null
          like_count?: number
          metadata?: Json | null
          post_type?: string
          search_vector?: unknown
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_posts_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_posts_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_posts_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      user_pulse_items: {
        Row: {
          action_completed_at: string | null
          clicked_at: string | null
          created_at: string
          dismissed_at: string | null
          id: string
          item_type: string
          metadata: Json
          priority: number
          seen_at: string | null
          user_id: string
        }
        Insert: {
          action_completed_at?: string | null
          clicked_at?: string | null
          created_at?: string
          dismissed_at?: string | null
          id?: string
          item_type: string
          metadata?: Json
          priority?: number
          seen_at?: string | null
          user_id: string
        }
        Update: {
          action_completed_at?: string | null
          clicked_at?: string | null
          created_at?: string
          dismissed_at?: string | null
          id?: string
          item_type?: string
          metadata?: Json
          priority?: number
          seen_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_pulse_items_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_pulse_items_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_pulse_items_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      user_reports: {
        Row: {
          category: string
          content_id: string | null
          content_type: string | null
          created_at: string
          id: string
          reason: string
          reporter_id: string
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          target_id: string
        }
        Insert: {
          category?: string
          content_id?: string | null
          content_type?: string | null
          created_at?: string
          id?: string
          reason: string
          reporter_id: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          target_id: string
        }
        Update: {
          category?: string
          content_id?: string | null
          content_type?: string | null
          created_at?: string
          id?: string
          reason?: string
          reporter_id?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          target_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_reports_target_id_fkey"
            columns: ["target_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_reports_target_id_fkey"
            columns: ["target_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_reports_target_id_fkey"
            columns: ["target_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      user_unread_counters: {
        Row: {
          unread_count: number
          updated_at: string
          user_id: string
        }
        Insert: {
          unread_count?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          unread_count?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_unread_counters_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_unread_counters_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_unread_counters_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      user_unread_senders: {
        Row: {
          sender_id: string
          unread_message_count: number
          updated_at: string
          user_id: string
        }
        Insert: {
          sender_id: string
          unread_message_count?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          sender_id?: string
          unread_message_count?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_unread_senders_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_unread_senders_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_unread_senders_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_unread_senders_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_unread_senders_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_unread_senders_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      world_club_claims: {
        Row: {
          action: string
          created_at: string
          id: string
          profile_id: string | null
          review_note: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          world_club_id: string
        }
        Insert: {
          action: string
          created_at?: string
          id?: string
          profile_id?: string | null
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          world_club_id: string
        }
        Update: {
          action?: string
          created_at?: string
          id?: string
          profile_id?: string | null
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          world_club_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "world_club_claims_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "world_club_claims_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "world_club_claims_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "world_club_claims_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "world_club_claims_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "world_club_claims_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "world_club_claims_world_club_id_fkey"
            columns: ["world_club_id"]
            isOneToOne: false
            referencedRelation: "world_clubs"
            referencedColumns: ["id"]
          },
        ]
      }
      world_club_crest_colors: {
        Row: {
          color: string
          crest_url: string
          palette: Json | null
          updated_at: string
          world_club_id: string
        }
        Insert: {
          color: string
          crest_url: string
          palette?: Json | null
          updated_at?: string
          world_club_id: string
        }
        Update: {
          color?: string
          crest_url?: string
          palette?: Json | null
          updated_at?: string
          world_club_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "world_club_crest_colors_world_club_id_fkey"
            columns: ["world_club_id"]
            isOneToOne: true
            referencedRelation: "world_clubs"
            referencedColumns: ["id"]
          },
        ]
      }
      world_club_redirects: {
        Row: { club_id: string; old_id: string }
        Insert: { club_id: string; old_id: string }
        Update: { club_id?: string; old_id?: string }
        Relationships: []
      }
      world_clubs: {
        Row: {
          avatar_url: string | null
          claimed_at: string | null
          claimed_profile_id: string | null
          club_id: string
          club_name: string
          club_name_normalized: string
          country_id: number
          created_at: string
          created_by: string | null
          created_from: string
          id: string
          is_claimed: boolean
          men_league_id: number | null
          province_id: number | null
          updated_at: string
          verified_at: string | null
          verified_by: string | null
          women_league_id: number | null
        }
        Insert: {
          avatar_url?: string | null
          claimed_at?: string | null
          claimed_profile_id?: string | null
          club_id: string
          club_name: string
          club_name_normalized: string
          country_id: number
          created_at?: string
          created_by?: string | null
          created_from?: string
          id?: string
          is_claimed?: boolean
          men_league_id?: number | null
          province_id?: number | null
          updated_at?: string
          verified_at?: string | null
          verified_by?: string | null
          women_league_id?: number | null
        }
        Update: {
          avatar_url?: string | null
          claimed_at?: string | null
          claimed_profile_id?: string | null
          club_id?: string
          club_name?: string
          club_name_normalized?: string
          country_id?: number
          created_at?: string
          created_by?: string | null
          created_from?: string
          id?: string
          is_claimed?: boolean
          men_league_id?: number | null
          province_id?: number | null
          updated_at?: string
          verified_at?: string | null
          verified_by?: string | null
          women_league_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "world_clubs_claimed_profile_id_fkey"
            columns: ["claimed_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "world_clubs_claimed_profile_id_fkey"
            columns: ["claimed_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "world_clubs_claimed_profile_id_fkey"
            columns: ["claimed_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "world_clubs_country_id_fkey"
            columns: ["country_id"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "world_clubs_country_id_fkey"
            columns: ["country_id"]
            isOneToOne: false
            referencedRelation: "world_countries_with_directory"
            referencedColumns: ["country_id"]
          },
          {
            foreignKeyName: "world_clubs_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "world_clubs_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "world_clubs_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "world_clubs_men_league_id_fkey"
            columns: ["men_league_id"]
            isOneToOne: false
            referencedRelation: "world_leagues"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "world_clubs_province_id_fkey"
            columns: ["province_id"]
            isOneToOne: false
            referencedRelation: "world_province_stats"
            referencedColumns: ["province_id"]
          },
          {
            foreignKeyName: "world_clubs_province_id_fkey"
            columns: ["province_id"]
            isOneToOne: false
            referencedRelation: "world_provinces"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "world_clubs_verified_by_fkey"
            columns: ["verified_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "world_clubs_verified_by_fkey"
            columns: ["verified_by"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "world_clubs_verified_by_fkey"
            columns: ["verified_by"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "world_clubs_women_league_id_fkey"
            columns: ["women_league_id"]
            isOneToOne: false
            referencedRelation: "world_leagues"
            referencedColumns: ["id"]
          },
        ]
      }
      world_leagues: {
        Row: {
          country_id: number | null
          created_at: string
          display_order: number | null
          id: number
          level_band_global: number | null
          logical_id: string | null
          name: string
          parent_pyramid_id: number | null
          province_id: number | null
          slug: string | null
          tier: number | null
          updated_at: string
        }
        Insert: {
          country_id?: number | null
          created_at?: string
          display_order?: number | null
          id?: number
          level_band_global?: number | null
          logical_id?: string | null
          name: string
          parent_pyramid_id?: number | null
          province_id?: number | null
          slug?: string | null
          tier?: number | null
          updated_at?: string
        }
        Update: {
          country_id?: number | null
          created_at?: string
          display_order?: number | null
          id?: number
          level_band_global?: number | null
          logical_id?: string | null
          name?: string
          parent_pyramid_id?: number | null
          province_id?: number | null
          slug?: string | null
          tier?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "world_leagues_country_id_fkey"
            columns: ["country_id"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "world_leagues_country_id_fkey"
            columns: ["country_id"]
            isOneToOne: false
            referencedRelation: "world_countries_with_directory"
            referencedColumns: ["country_id"]
          },
          {
            foreignKeyName: "world_leagues_parent_pyramid_id_fkey"
            columns: ["parent_pyramid_id"]
            isOneToOne: false
            referencedRelation: "world_leagues"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "world_leagues_province_id_fkey"
            columns: ["province_id"]
            isOneToOne: false
            referencedRelation: "world_province_stats"
            referencedColumns: ["province_id"]
          },
          {
            foreignKeyName: "world_leagues_province_id_fkey"
            columns: ["province_id"]
            isOneToOne: false
            referencedRelation: "world_provinces"
            referencedColumns: ["id"]
          },
        ]
      }
      world_provinces: {
        Row: {
          country_id: number
          created_at: string
          description: string | null
          display_order: number | null
          id: number
          logical_id: string | null
          name: string
          slug: string
          updated_at: string
        }
        Insert: {
          country_id: number
          created_at?: string
          description?: string | null
          display_order?: number | null
          id?: number
          logical_id?: string | null
          name: string
          slug: string
          updated_at?: string
        }
        Update: {
          country_id?: number
          created_at?: string
          description?: string | null
          display_order?: number | null
          id?: number
          logical_id?: string | null
          name?: string
          slug?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "world_provinces_country_id_fkey"
            columns: ["country_id"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "world_provinces_country_id_fkey"
            columns: ["country_id"]
            isOneToOne: false
            referencedRelation: "world_countries_with_directory"
            referencedColumns: ["country_id"]
          },
        ]
      }
    }
    Views: {
      analytics_events: {
        Row: {
          anonymous_id: string | null
          browser: string | null
          country: string | null
          created_at: string | null
          device: string | null
          entity_id: string | null
          entity_type: string | null
          error_code: string | null
          error_message: string | null
          event_name: string | null
          id: string | null
          ip_hash: string | null
          properties: Json | null
          referrer_source: string | null
          resolved_user_id: string | null
          role: string | null
          session_id: string | null
          user_agent: string | null
          user_id: string | null
          utm: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "events_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "events_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "events_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      country_migration_stats: {
        Row: {
          nationality_pending_review: number | null
          profiles_with_nationality_id: number | null
          profiles_with_nationality_text: number | null
          total_completed_profiles: number | null
        }
        Relationships: []
      }
      email_template_stats: {
        Row: {
          category: string | null
          click_rate: number | null
          delivery_rate: number | null
          is_active: boolean | null
          name: string | null
          open_rate: number | null
          template_id: string | null
          template_key: string | null
          total_bounced: number | null
          total_clicked: number | null
          total_complained: number | null
          total_delivered: number | null
          total_opened: number | null
          total_sent: number | null
          total_unsubscribed: number | null
        }
        Relationships: []
      }
      profile_friend_edges: {
        Row: {
          accepted_at: string | null
          created_at: string | null
          friend_id: string | null
          id: string | null
          pair_key_lower: string | null
          pair_key_upper: string | null
          profile_id: string | null
          requester_id: string | null
          status: Database["public"]["Enums"]["friendship_status"] | null
          updated_at: string | null
          user_one: string | null
          user_two: string | null
        }
        Relationships: []
      }
      profiles_pending_country_review: {
        Row: {
          email: string | null
          full_name: string | null
          id: string | null
          nationality_country_id: number | null
          nationality_country_name: string | null
          nationality_needs_review: boolean | null
          nationality_text: string | null
          role: string | null
        }
        Relationships: [
          {
            foreignKeyName: "profiles_nationality_country_id_fkey"
            columns: ["nationality_country_id"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_nationality_country_id_fkey"
            columns: ["nationality_country_id"]
            isOneToOne: false
            referencedRelation: "world_countries_with_directory"
            referencedColumns: ["country_id"]
          },
        ]
      }
      profiles_self: {
        Row: {
          accepted_friend_count: number | null
          accepted_reference_count: number | null
          availability_confirmed_at: string | null
          availability_duration: string | null
          available_for_appointments: boolean | null
          available_from: string | null
          avatar_url: string | null
          base_city: string | null
          base_country_id: number | null
          base_location: string | null
          bio: string | null
          blocked_at: string | null
          blocked_by: string | null
          blocked_reason: string | null
          brand_representation: string | null
          browse_anonymously: boolean | null
          career_entry_count: number | null
          category_confirmation_needed: boolean | null
          club_bio: string | null
          club_history: string | null
          club_media_count: number | null
          coach_current_role: string | null
          coach_recruits_for_team: boolean | null
          coach_specialization: string | null
          coach_specialization_custom: string | null
          coach_other_specializations: string[] | null
          coaching_categories: string[] | null
          contact_email: string | null
          contact_email_masked: string | null
          contact_email_public: boolean | null
          created_at: string | null
          current_club: string | null
          current_world_club_id: string | null
          date_of_birth: string | null
          dob_required_since: string | null
          email: string | null
          federation: string | null
          frozen_minor_at: string | null
          full_game_video_count: number | null
          full_match_visibility: string | null
          full_name: string | null
          gallery_photo_count: number | null
          gender: string | null
          highlight_video_url: string | null
          highlight_visibility: string | null
          id: string | null
          is_blocked: boolean | null
          is_test_account: boolean | null
          is_verified: boolean | null
          languages: string[] | null
          last_active_at: string | null
          last_check_in_prompt_at: string | null
          last_meaningful_update_at: string | null
          last_message_email_at: string | null
          last_officiated_at: string | null
          last_platform: string | null
          last_profile_view_email_at: string | null
          last_profile_view_pulse_at: string | null
          league_division: string | null
          level_target: string | null
          mens_league_division: string | null
          mens_league_id: number | null
          nationality: string | null
          nationality_country_id: number | null
          nationality2_country_id: number | null
          notify_applications: boolean | null
          notify_friends: boolean | null
          notify_messages: boolean | null
          notify_opportunities: boolean | null
          notify_profile_views: boolean | null
          notify_push: boolean | null
          notify_references: boolean | null
          officiating_specialization: string | null
          onboarding_completed: boolean | null
          onboarding_completed_at: string | null
          onboarding_started_at: string | null
          open_to_coach: boolean | null
          open_to_opportunities: boolean | null
          open_to_play: boolean | null
          opportunity_preference: string | null
          org_attested_18plus_at: string | null
          playing_category: string | null
          position: string | null
          post_count: number | null
          profile_completeness_pct: number | null
          relocation_countries_excluded: number[] | null
          relocation_countries_open: number[] | null
          relocation_willingness: string | null
          role: string | null
          search_vector: unknown
          secondary_position: string | null
          show_last_active: boolean | null
          social_links: Json | null
          specialist_skills: string[] | null
          umpire_appointment_count: number | null
          umpire_level: string | null
          umpire_since: number | null
          umpiring_categories: string[] | null
          updated_at: string | null
          username: string | null
          verified_at: string | null
          verified_by: string | null
          version: number | null
          website: string | null
          womens_league_division: string | null
          womens_league_id: number | null
          world_region_id: number | null
          year_founded: number | null
        }
        Insert: {
          accepted_friend_count?: number | null
          accepted_reference_count?: number | null
          availability_confirmed_at?: string | null
          availability_duration?: string | null
          available_for_appointments?: boolean | null
          available_from?: string | null
          avatar_url?: string | null
          base_city?: string | null
          base_country_id?: number | null
          base_location?: string | null
          bio?: string | null
          blocked_at?: string | null
          blocked_by?: string | null
          blocked_reason?: string | null
          brand_representation?: string | null
          browse_anonymously?: boolean | null
          career_entry_count?: number | null
          category_confirmation_needed?: boolean | null
          club_bio?: string | null
          club_history?: string | null
          club_media_count?: number | null
          coach_current_role?: string | null
          coach_recruits_for_team?: boolean | null
          coach_specialization?: string | null
          coach_specialization_custom?: string | null
          coach_other_specializations?: string[] | null
          coaching_categories?: string[] | null
          contact_email?: string | null
          contact_email_masked?: string | null
          contact_email_public?: boolean | null
          created_at?: string | null
          current_club?: string | null
          current_world_club_id?: string | null
          date_of_birth?: string | null
          dob_required_since?: string | null
          email?: string | null
          federation?: string | null
          frozen_minor_at?: string | null
          full_game_video_count?: number | null
          full_match_visibility?: string | null
          full_name?: string | null
          gallery_photo_count?: number | null
          gender?: string | null
          highlight_video_url?: string | null
          highlight_visibility?: string | null
          id?: string | null
          is_blocked?: boolean | null
          is_test_account?: boolean | null
          is_verified?: boolean | null
          languages?: string[] | null
          last_active_at?: string | null
          last_check_in_prompt_at?: string | null
          last_meaningful_update_at?: string | null
          last_message_email_at?: string | null
          last_officiated_at?: string | null
          last_platform?: string | null
          last_profile_view_email_at?: string | null
          last_profile_view_pulse_at?: string | null
          league_division?: string | null
          level_target?: string | null
          mens_league_division?: string | null
          mens_league_id?: number | null
          nationality?: string | null
          nationality_country_id?: number | null
          nationality2_country_id?: number | null
          notify_applications?: boolean | null
          notify_friends?: boolean | null
          notify_messages?: boolean | null
          notify_opportunities?: boolean | null
          notify_profile_views?: boolean | null
          notify_push?: boolean | null
          notify_references?: boolean | null
          officiating_specialization?: string | null
          onboarding_completed?: boolean | null
          onboarding_completed_at?: string | null
          onboarding_started_at?: string | null
          open_to_coach?: boolean | null
          open_to_opportunities?: boolean | null
          open_to_play?: boolean | null
          opportunity_preference?: string | null
          org_attested_18plus_at?: string | null
          playing_category?: string | null
          position?: string | null
          post_count?: number | null
          profile_completeness_pct?: number | null
          relocation_countries_excluded?: number[] | null
          relocation_countries_open?: number[] | null
          relocation_willingness?: string | null
          role?: string | null
          search_vector?: unknown
          secondary_position?: string | null
          show_last_active?: boolean | null
          social_links?: Json | null
          specialist_skills?: string[] | null
          umpire_appointment_count?: number | null
          umpire_level?: string | null
          umpire_since?: number | null
          umpiring_categories?: string[] | null
          updated_at?: string | null
          username?: string | null
          verified_at?: string | null
          verified_by?: string | null
          version?: number | null
          website?: string | null
          womens_league_division?: string | null
          womens_league_id?: number | null
          world_region_id?: number | null
          year_founded?: number | null
        }
        Update: {
          accepted_friend_count?: number | null
          accepted_reference_count?: number | null
          availability_confirmed_at?: string | null
          availability_duration?: string | null
          available_for_appointments?: boolean | null
          available_from?: string | null
          avatar_url?: string | null
          base_city?: string | null
          base_country_id?: number | null
          base_location?: string | null
          bio?: string | null
          blocked_at?: string | null
          blocked_by?: string | null
          blocked_reason?: string | null
          brand_representation?: string | null
          browse_anonymously?: boolean | null
          career_entry_count?: number | null
          category_confirmation_needed?: boolean | null
          club_bio?: string | null
          club_history?: string | null
          club_media_count?: number | null
          coach_current_role?: string | null
          coach_recruits_for_team?: boolean | null
          coach_specialization?: string | null
          coach_specialization_custom?: string | null
          coach_other_specializations?: string[] | null
          coaching_categories?: string[] | null
          contact_email?: string | null
          contact_email_masked?: string | null
          contact_email_public?: boolean | null
          created_at?: string | null
          current_club?: string | null
          current_world_club_id?: string | null
          date_of_birth?: string | null
          dob_required_since?: string | null
          email?: string | null
          federation?: string | null
          frozen_minor_at?: string | null
          full_game_video_count?: number | null
          full_match_visibility?: string | null
          full_name?: string | null
          gallery_photo_count?: number | null
          gender?: string | null
          highlight_video_url?: string | null
          highlight_visibility?: string | null
          id?: string | null
          is_blocked?: boolean | null
          is_test_account?: boolean | null
          is_verified?: boolean | null
          languages?: string[] | null
          last_active_at?: string | null
          last_check_in_prompt_at?: string | null
          last_meaningful_update_at?: string | null
          last_message_email_at?: string | null
          last_officiated_at?: string | null
          last_platform?: string | null
          last_profile_view_email_at?: string | null
          last_profile_view_pulse_at?: string | null
          league_division?: string | null
          level_target?: string | null
          mens_league_division?: string | null
          mens_league_id?: number | null
          nationality?: string | null
          nationality_country_id?: number | null
          nationality2_country_id?: number | null
          notify_applications?: boolean | null
          notify_friends?: boolean | null
          notify_messages?: boolean | null
          notify_opportunities?: boolean | null
          notify_profile_views?: boolean | null
          notify_push?: boolean | null
          notify_references?: boolean | null
          officiating_specialization?: string | null
          onboarding_completed?: boolean | null
          onboarding_completed_at?: string | null
          onboarding_started_at?: string | null
          open_to_coach?: boolean | null
          open_to_opportunities?: boolean | null
          open_to_play?: boolean | null
          opportunity_preference?: string | null
          org_attested_18plus_at?: string | null
          playing_category?: string | null
          position?: string | null
          post_count?: number | null
          profile_completeness_pct?: number | null
          relocation_countries_excluded?: number[] | null
          relocation_countries_open?: number[] | null
          relocation_willingness?: string | null
          role?: string | null
          search_vector?: unknown
          secondary_position?: string | null
          show_last_active?: boolean | null
          social_links?: Json | null
          specialist_skills?: string[] | null
          umpire_appointment_count?: number | null
          umpire_level?: string | null
          umpire_since?: number | null
          umpiring_categories?: string[] | null
          updated_at?: string | null
          username?: string | null
          verified_at?: string | null
          verified_by?: string | null
          version?: number | null
          website?: string | null
          womens_league_division?: string | null
          womens_league_id?: number | null
          world_region_id?: number | null
          year_founded?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "profiles_base_country_id_fkey"
            columns: ["base_country_id"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_base_country_id_fkey"
            columns: ["base_country_id"]
            isOneToOne: false
            referencedRelation: "world_countries_with_directory"
            referencedColumns: ["country_id"]
          },
          {
            foreignKeyName: "profiles_current_world_club_id_fkey"
            columns: ["current_world_club_id"]
            isOneToOne: false
            referencedRelation: "world_clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_mens_league_id_fkey"
            columns: ["mens_league_id"]
            isOneToOne: false
            referencedRelation: "world_leagues"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_nationality_country_id_fkey"
            columns: ["nationality_country_id"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_nationality_country_id_fkey"
            columns: ["nationality_country_id"]
            isOneToOne: false
            referencedRelation: "world_countries_with_directory"
            referencedColumns: ["country_id"]
          },
          {
            foreignKeyName: "profiles_nationality2_country_id_fkey"
            columns: ["nationality2_country_id"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_nationality2_country_id_fkey"
            columns: ["nationality2_country_id"]
            isOneToOne: false
            referencedRelation: "world_countries_with_directory"
            referencedColumns: ["country_id"]
          },
          {
            foreignKeyName: "profiles_verified_by_fkey"
            columns: ["verified_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_verified_by_fkey"
            columns: ["verified_by"]
            isOneToOne: false
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_verified_by_fkey"
            columns: ["verified_by"]
            isOneToOne: false
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_womens_league_id_fkey"
            columns: ["womens_league_id"]
            isOneToOne: false
            referencedRelation: "world_leagues"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_world_region_id_fkey"
            columns: ["world_region_id"]
            isOneToOne: false
            referencedRelation: "world_province_stats"
            referencedColumns: ["province_id"]
          },
          {
            foreignKeyName: "profiles_world_region_id_fkey"
            columns: ["world_region_id"]
            isOneToOne: false
            referencedRelation: "world_provinces"
            referencedColumns: ["id"]
          },
        ]
      }
      public_opportunities: {
        Row: {
          application_deadline: string | null
          benefits: string[] | null
          club_league: string | null
          club_location: string | null
          club_logo_url: string | null
          club_name: string | null
          created_at: string | null
          custom_benefits: string[] | null
          description: string | null
          duration_text: string | null
          eu_passport_required: boolean | null
          gender: Database["public"]["Enums"]["opportunity_gender"] | null
          id: string | null
          location_city: string | null
          location_country: string | null
          opportunity_type:
            | Database["public"]["Enums"]["opportunity_type"]
            | null
          organization_name: string | null
          position: Database["public"]["Enums"]["opportunity_position"] | null
          priority: Database["public"]["Enums"]["opportunity_priority"] | null
          published_at: string | null
          publisher_current_club: string | null
          publisher_role: string | null
          requirements: string[] | null
          start_date: string | null
          title: string | null
          world_club_avatar_url: string | null
          world_club_league: string | null
          world_club_name: string | null
        }
        Relationships: []
      }
      user_unread_counts: {
        Row: {
          unread_count: number | null
          updated_at: string | null
          user_id: string | null
        }
        Insert: {
          unread_count?: number | null
          updated_at?: string | null
          user_id?: string | null
        }
        Update: {
          unread_count?: number | null
          updated_at?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "user_unread_counters_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_unread_counters_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_unread_counters_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      user_unread_counts_secure: {
        Row: {
          unread_count: number | null
          updated_at: string | null
          user_id: string | null
        }
        Insert: {
          unread_count?: number | null
          updated_at?: string | null
          user_id?: string | null
        }
        Update: {
          unread_count?: number | null
          updated_at?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "user_unread_counters_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_unread_counters_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles_pending_country_review"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_unread_counters_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles_self"
            referencedColumns: ["id"]
          },
        ]
      }
      world_countries_with_directory: {
        Row: {
          country_code: string | null
          country_id: number | null
          country_name: string | null
          flag_emoji: string | null
          has_regions: boolean | null
          region: string | null
          total_clubs: number | null
          total_leagues: number | null
        }
        Relationships: []
      }
      world_province_stats: {
        Row: {
          claimed_clubs: number | null
          country_code: string | null
          country_id: number | null
          country_name: string | null
          description: string | null
          display_order: number | null
          province_id: number | null
          province_name: string | null
          slug: string | null
          total_clubs: number | null
          total_leagues: number | null
        }
        Relationships: [
          {
            foreignKeyName: "world_provinces_country_id_fkey"
            columns: ["country_id"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "world_provinces_country_id_fkey"
            columns: ["country_id"]
            isOneToOne: false
            referencedRelation: "world_countries_with_directory"
            referencedColumns: ["country_id"]
          },
        ]
      }
    }
    Functions: {
      admin_list_brand_offers: {
        Args: { p_tab?: string }
        Returns: {
          area: string
          body: string
          brand_id: string
          brand_live_count: number
          brand_logo_url: string
          brand_name: string
          brand_offer_count: number
          brand_profile_id: string
          country_ids: number[]
          ends_at: string
          id: string
          image_url: string
          link_url: string
          live_at: string
          pending: Json
          pending_status: string
          review_note: string
          roles: string[]
          starts_at: string
          status: string
          submitted_at: string
          title: string
        }[]
      }
      admin_take_down_brand_offer: {
        Args: { p_offer_id: string; p_reason: string }
        Returns: string
      }
      admin_review_brand_offer: {
        Args: { p_decision: string; p_note?: string; p_offer_id: string }
        Returns: string
      }
      brand_is_visible: { Args: { p_brand_id: string }; Returns: boolean }
      brand_offer_problem: { Args: { p: Json }; Returns: string }
      duplicate_brand_offer: { Args: { p_offer_id: string }; Returns: string }
      end_expired_brand_offers: { Args: never; Returns: number }
      dismiss_brand_offer: {
        Args: { p_offer_id: string; p_reason?: string }
        Returns: undefined
      }
      get_brand_offer_reach: {
        Args: {
          p_area?: string
          p_country_ids: number[]
          p_everywhere: boolean
          p_regions: string[]
          p_roles: string[]
        }
        Returns: Json
      }
      get_ambassador_candidates: {
        Args: { p_country_id?: number }
        Returns: {
          base_city: string
          base_country_id: number
          full_name: string
          avatar_url: string
          instagram_followers: number
          instagram_handle: string
          invited: boolean
          player_position: string
          playing_category: string
          profile_id: string
        }[]
      }
      get_brand_offer_detail: {
        Args: { p_offer_id: string }
        Returns: {
          area: string
          body: string
          brand_category: string
          brand_country_id: number
          brand_id: string
          brand_logo_url: string
          brand_name: string
          brand_open_to_partners: boolean
          brand_profile_id: string
          brand_slug: string
          country_ids: number[]
          ends_at: string
          everywhere: boolean
          id: string
          image_url: string
          link_url: string
          perk: string
          promo_code: string
          regions: string[]
          member_country_id: number
          roles: string[]
          title: string
          eligible: boolean
        }[]
      }
      get_brand_offers_for_me: {
        Args: { p_limit?: number; p_need?: string }
        Returns: {
          area: string
          body: string
          brand_category: string
          brand_country_id: number
          brand_id: string
          brand_logo_url: string
          brand_name: string
          brand_open_to_partners: boolean
          brand_profile_id: string
          brand_slug: string
          country_ids: number[]
          ends_at: string
          everywhere: boolean
          id: string
          image_url: string
          link_url: string
          perk: string
          regions: string[]
          member_country_id: number
          roles: string[]
          title: string
          last_shown_at: string
        }[]
      }
      hide_brand_offers: {
        Args: { p_brand_id: string }
        Returns: undefined
      }
      keep_reported_video: {
        Args: { p_video_id: string }
        Returns: boolean
      }
      note_owner_removed_held_video: {
        Args: { p_video_id: string }
        Returns: undefined
      }
      storage_cleanup_eligible: {
        Args: { p_grace?: unknown; p_limit?: number; p_max_attempts?: number }
        Returns: {
          attempts: number
          bucket_id: string
          id: string
          object_path: string
        }[]
      }
      undo_dismiss_brand_offer: {
        Args: { p_offer_id: string }
        Returns: undefined
      }
      get_home_gear_rail: {
        Args: { p_limit?: number }
        Returns: {
          brand_id: string
          brand_logo_url: string
          brand_name: string
          brand_profile_id: string
          brand_slug: string
          id: string
          image_url: string
          kind: string
          link_url: string
          perk: string
          member_country_id: number
          title: string
        }[]
      }
      get_my_goal: {
        Args: never
        Returns: {
          later_count: number
          options: string[]
          other_text: string
          set_at: string
          should_ask: boolean
        }[]
      }
      get_my_goal_actions: { Args: never; Returns: Json }
      goal_later: { Args: never; Returns: number }
      set_my_brand_partnership: {
        Args: { p_instagram_followers?: number; p_instagram_handle?: string; p_open: boolean; p_open_to_other_brands: boolean }
        Returns: Json
      }
      set_my_goal: {
        Args: { p_options: string[]; p_other_text?: string }
        Returns: undefined
      }
      get_my_brand_item_needs: { Args: never; Returns: { id: string; kind: string; need: string }[] }
      get_marketplace: {
        Args: { p_country_id?: number }
        Returns: {
          base_country_id: number
          body: string
          brand_category: string
          brand_id: string
          brand_logo_url: string
          brand_name: string
          brand_profile_id: string
          brand_slug: string
          country_id: number
          created_at: string
          id: string
          image_url: string
          kind: string
          link_url: string
          perk: string
          need: string
          objective: string
          title: string
        }[]
      }
      set_brand_offer_need: { Args: { p_offer_id: string; p_need: string }; Returns: undefined }
      set_brand_product_need: { Args: { p_product_id: string; p_need: string }; Returns: undefined }
      suggest_brand: {
        Args: { p_brand_name: string; p_country_id?: number; p_link?: string; p_note?: string }
        Returns: undefined
      }
      admin_list_brand_suggestions: {
        Args: { p_limit?: number }
        Returns: { brand_name: string; country_id: number; created_at: string; id: string; link: string; note: string; suggested_by: string }[]
      }
      get_my_brand_partnership: { Args: never; Returns: Json }
      get_my_brand_results: { Args: { p_days?: number }; Returns: Json }
      get_my_brand_offer_totals: {
        Args: { p_days?: number }
        Returns: {
          contacted: number
          opened: number
          shown: number
          store_visits: number
        }[]
      }
      get_my_brand_offers: {
        Args: never
        Returns: {
          area: string
          body: string
          contacted: number
          country_ids: number[]
          created_at: string
          ended_at: string
          ends_at: string
          everywhere: boolean
          id: string
          image_url: string
          link_url: string
          perk: string
          promo_code: string
          code_copies: number
          objective: string
          regions: string[]
          live_at: string
          not_useful: number
          store_visits: number
          opened: number
          pending: Json
          pending_status: string
          review_note: string
          roles: string[]
          shown: number
          starts_at: string
          status: string
          submitted_at: string
          title: string
          updated_at: string
        }[]
      }
      my_brand_id_or_raise: { Args: never; Returns: string }
      save_brand_offer: {
        Args: {
          p_area: string
          p_body: string
          p_country_ids: number[]
          p_ends_at: string
          p_everywhere?: boolean
          p_perk?: string
          p_promo_code?: string
          p_regions?: string[]
          p_image_url: string
          p_link_url: string
          p_objective?: string
          p_offer_id: string
          p_roles: string[]
          p_starts_at: string
          p_submit?: boolean
          p_title: string
        }
        Returns: string
      }
      set_brand_offer_state: {
        Args: { p_action: string; p_offer_id: string }
        Returns: string
      }
      _apply_join_current_club: {
        Args: { p_club_profile_id: string; p_member_id: string }
        Returns: undefined
      }
      _club_fit_context_hash: {
        Args: { p_opportunity_id: string; p_region: string; p_target: string }
        Returns: string
      }
      _club_level_band: {
        Args: { p_target: string; p_world_club_id: string }
        Returns: number
      }
      _enqueue_user_post_media: {
        Args: { p_images: Json; p_post_id: string; p_reason: string }
        Returns: undefined
      }
      _insert_pulse_item: {
        Args: {
          p_frequency_days?: number
          p_item_type: string
          p_metadata: Json
          p_priority: number
          p_supersede?: boolean
          p_user_id: string
        }
        Returns: boolean
      }
      _log_feed_gen_failure: {
        Args: {
          p_context?: Json
          p_fn: string
          p_message: string
          p_sqlstate: string
        }
        Returns: undefined
      }
      _maybe_insert_snapshot_gain_celebration: {
        Args: { p_metadata?: Json; p_signal: string; p_user_id: string }
        Returns: undefined
      }
      _new_conversation_daily_limit: {
        Args: { p_user_id: string }
        Returns: number
      }
      _normalise_first_message: {
        Args: { p_content: string }
        Returns: string
      }
      _phs_normalize: {
        Args: { p_floor?: number; p_target: number; p_value: number }
        Returns: number
      }
      _player_level_band: {
        Args: { p_playing_category: string; p_world_club_id: string }
        Returns: number
      }
      _recency_30d: { Args: { ts: string }; Returns: number }
      _target_accepts_category: {
        Args: { p_category: string; p_target: string }
        Returns: boolean
      }
      _upsert_club_fit_cache: {
        Args: {
          p_components: Json
          p_context_hash: string
          p_owner_id: string
          p_player_id: string
          p_score: number
          p_state: string
        }
        Returns: undefined
      }
      accept_terms: { Args: { p_version?: string }; Returns: undefined }
      acquire_profile_lock: { Args: { profile_id: string }; Returns: boolean }
      activate_opportunity_recruiting_context: {
        Args: {
          p_label: string
          p_opportunity_id: string
          p_region: string
          p_target_category: string
        }
        Returns: {
          availability_required: boolean
          compensation_required: boolean
          competition_id: number | null
          created_at: string
          eu_required: boolean
          id: string
          is_active: boolean
          label: string | null
          level_required: boolean
          location_required: boolean
          opportunity_id: string | null
          owner_id: string
          position_required: boolean
          region: string | null
          specialists_required: boolean
          target_category: string | null
          target_compensation: string | null
          target_level: string | null
          target_location_country: string | null
          target_position: string | null
          target_problem: string | null
          target_role: string | null
          target_specialists: string[]
          target_start_date: string | null
          type: string
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "recruiting_context"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      add_brand_ambassador: {
        Args: { p_brand_id: string; p_player_id: string }
        Returns: Json
      }
      admin_activate_email_template: {
        Args: { p_template_id: string; p_version_number: number }
        Returns: undefined
      }
      admin_add_outreach_contact: {
        Args: {
          p_club_name: string
          p_contact_name?: string
          p_country?: string
          p_email: string
          p_instagram?: string
          p_notes?: string
          p_role_at_club?: string
        }
        Returns: Json
      }
      admin_backfill_email_statuses: { Args: never; Returns: Json }
      admin_block_user: {
        Args: { p_profile_id: string; p_reason?: string }
        Returns: Json
      }
      admin_bulk_import_outreach_contacts: {
        Args: { p_contacts: Json }
        Returns: Json
      }
      admin_count_campaign_recipients: {
        Args: { p_audience_filter?: Json; p_audience_source?: string }
        Returns: number
      }
      admin_create_email_campaign:
        | {
            Args: {
              p_audience_filter?: Json
              p_category?: string
              p_name: string
              p_template_id: string
            }
            Returns: Json
          }
        | {
            Args: {
              p_audience_filter?: Json
              p_audience_source?: string
              p_category?: string
              p_name: string
              p_template_id: string
            }
            Returns: Json
          }
        | {
            Args: {
              p_ab_variants?: Json
              p_audience_filter?: Json
              p_audience_source?: string
              p_category?: string
              p_name: string
              p_template_id: string
            }
            Returns: Json
          }
      admin_create_investor_token: {
        Args: { p_expires_in_days?: number; p_name?: string }
        Returns: Json
      }
      admin_crest_backfill_candidates: {
        Args: { p_version: number }
        Returns: {
          crest_url: string
          id: string
          kind: string
          name: string
        }[]
      }
      admin_world_club_near_duplicates: {
        Args: { p_limit?: number; p_threshold?: number }
        Returns: {
          a_id: string
          a_is_claimed: boolean
          a_name: string
          b_id: string
          b_is_claimed: boolean
          b_name: string
          country_name: string
          similarity: number
        }[]
      }
      normalize_club_name_casing: { Args: { p_name: string }; Returns: string }
      admin_delete_email_campaign: {
        Args: { p_campaign_id: string }
        Returns: Json
      }
      admin_delete_orphan_profile: {
        Args: { p_profile_id: string }
        Returns: Json
      }
      admin_diagnose_email_metrics: { Args: never; Returns: Json }
      admin_duplicate_email_campaign: {
        Args: { p_campaign_id: string }
        Returns: Json
      }
      admin_duplicate_email_template: {
        Args: { p_template_id: string }
        Returns: Json
      }
      admin_get_activation_funnel: { Args: { p_days?: number }; Returns: Json }
      admin_get_ai_opinion_metrics: { Args: { p_days?: number }; Returns: Json }
      admin_get_app_ratings_list: {
        Args: {
          p_limit?: number
          p_offset?: number
          p_platform?: string
          p_role?: string
          p_stars?: number
        }
        Returns: Json
      }
      admin_get_app_ratings_metrics: {
        Args: { p_days?: number }
        Returns: Json
      }
      admin_get_audit_logs: {
        Args: {
          p_action?: string
          p_admin_id?: string
          p_limit?: number
          p_offset?: number
          p_target_type?: string
        }
        Returns: {
          action: string
          admin_email: string
          admin_id: string
          admin_name: string
          created_at: string
          id: string
          metadata: Json
          new_data: Json
          old_data: Json
          target_email: string
          target_id: string
          target_name: string
          target_type: string
          total_count: number
        }[]
      }
      admin_get_auth_orphans: {
        Args: never
        Returns: {
          created_at: string
          email: string
          email_confirmed_at: string
          intended_role: string
          last_sign_in_at: string
          user_id: string
        }[]
      }
      admin_get_brand_activity: {
        Args: { p_days?: number; p_limit?: number; p_offset?: number }
        Returns: {
          brand_id: string
          brand_name: string
          category: string
          created_at: string
          is_verified: boolean
          last_activity_at: string
          logo_url: string
          onboarding_completed: boolean
          post_count: number
          product_count: number
          slug: string
          total_count: number
        }[]
      }
      admin_get_brand_summary: { Args: never; Returns: Json }
      admin_get_broken_references: { Args: never; Returns: Json }
      admin_get_campaign_detail: {
        Args: { p_campaign_id: string }
        Returns: Json
      }
      admin_get_campaign_email_metrics: {
        Args: { p_campaign_id: string }
        Returns: {
          bounced: number
          clicked: number
          delivered: number
          opened: number
          total: number
        }[]
      }
      admin_get_campaign_variant_metrics: {
        Args: { p_campaign_id: string }
        Returns: {
          bounced: number
          clicked: number
          delivered: number
          opened: number
          total: number
          variant: string
        }[]
      }
      admin_get_churn_analysis: {
        Args: { p_days?: number; p_exclude_test?: boolean }
        Returns: Json
      }
      admin_get_club_activity: {
        Args: { p_days?: number; p_limit?: number; p_offset?: number }
        Returns: {
          avatar_url: string
          avg_apps_per_vacancy: number
          base_location: string
          club_id: string
          club_name: string
          last_posted_at: string
          onboarding_completed: boolean
          open_vacancy_count: number
          total_applications: number
          total_count: number
          vacancy_count: number
        }[]
      }
      admin_get_club_summary: { Args: never; Returns: Json }
      admin_get_command_center: { Args: { p_days?: number }; Returns: Json }
      admin_get_community_analytics: {
        Args: { p_days?: number; p_exclude_test?: boolean }
        Returns: Json
      }
      admin_get_conversations: {
        Args: {
          p_days?: number
          p_filters?: Json
          p_limit?: number
          p_offset?: number
        }
        Returns: {
          conversation_id: string
          first_message_at: string
          last_message_at: string
          message_count: number
          origin: string
          recipient_id: string
          recipient_name: string
          recipient_role: string
          replied: boolean
          sender_id: string
          sender_name: string
          sender_role: string
          status: string
          time_to_first_reply_minutes: number
          total_count: number
        }[]
      }
      admin_get_conversion_funnels: {
        Args: { p_days?: number; p_exclude_test?: boolean }
        Returns: Json
      }
      admin_get_country_analytics: { Args: { p_filters?: Json }; Returns: Json }
      admin_get_cross_feature_attribution: {
        Args: {
          p_days?: number
          p_exclude_test?: boolean
          p_window_hours?: number
        }
        Returns: Json
      }
      admin_get_dashboard_stats: { Args: never; Returns: Json }
      admin_get_device_users: {
        Args: {
          p_limit?: number
          p_offset?: number
          p_platform?: string
          p_search?: string
        }
        Returns: Json
      }
      admin_get_discovery_analytics: {
        Args: { p_days?: number; p_exclude_test?: boolean }
        Returns: Json
      }
      admin_get_email_campaigns: {
        Args: {
          p_category?: string
          p_limit?: number
          p_offset?: number
          p_status?: string
        }
        Returns: Json[]
      }
      admin_get_email_contacts: {
        Args: {
          p_country?: string
          p_limit?: number
          p_offset?: number
          p_role?: string
          p_search?: string
        }
        Returns: Json[]
      }
      admin_get_email_contacts_summary: { Args: never; Returns: Json }
      admin_get_email_engagement_explorer:
        | {
            Args: {
              p_campaign_id?: string
              p_country?: string
              p_limit?: number
              p_offset?: number
              p_role?: string
              p_status?: string
              p_template_key?: string
            }
            Returns: Json[]
          }
        | {
            Args: {
              p_campaign_id?: string
              p_country?: string
              p_limit?: number
              p_offset?: number
              p_role?: string
              p_since?: string
              p_status?: string
              p_template_key?: string
              p_until?: string
            }
            Returns: Json[]
          }
      admin_get_email_overview: { Args: { p_days?: number }; Returns: Json }
      admin_get_email_send_stats: {
        Args: {
          p_campaign_id?: string
          p_days?: number
          p_template_key?: string
        }
        Returns: Json
      }
      admin_get_email_template_detail: {
        Args: { p_template_id: string }
        Returns: Json
      }
      admin_get_email_templates: { Args: never; Returns: Json }
      admin_get_engagement_summary: { Args: never; Returns: Json }
      admin_get_engagement_trends: {
        Args: { p_days?: number }
        Returns: {
          active_users: number
          date: string
          total_minutes: number
          total_sessions: number
        }[]
      }
      admin_get_extended_dashboard_stats: { Args: never; Returns: Json }
      admin_get_feature_adoption: {
        Args: { p_days?: number }
        Returns: {
          active_users_in_role: number
          adoption_pct: number
          feature_key: string
          feature_label: string
          role: string
          user_count: number
        }[]
      }
      admin_get_feature_usage_metrics: {
        Args: { p_days?: number; p_exclude_test?: boolean }
        Returns: Json
      }
      admin_get_feed_analytics: {
        Args: { p_days?: number; p_exclude_test?: boolean }
        Returns: Json
      }
      admin_get_feedback_list: {
        Args: {
          p_category?: string
          p_limit?: number
          p_offset?: number
          p_status?: string
          p_urgent_only?: boolean
        }
        Returns: Json
      }
      admin_get_feedback_metrics: { Args: { p_days?: number }; Returns: Json }
      admin_get_friendship_metrics: {
        Args: { p_days?: number; p_exclude_test?: boolean; p_role?: string }
        Returns: Json
      }
      admin_get_investor_metrics: { Args: { p_days?: number }; Returns: Json }
      admin_get_investor_signup_trends: {
        Args: { p_days?: number }
        Returns: {
          clubs: number
          coaches: number
          cumulative_total: number
          date: string
          players: number
          total_signups: number
        }[]
      }
      admin_get_marketplace_health: {
        Args: { p_days?: number; p_exclude_test?: boolean }
        Returns: Json
      }
      admin_get_messaging_health: {
        Args: { p_days?: number; p_exclude_test?: boolean }
        Returns: Json
      }
      admin_get_messaging_metrics: {
        Args: { p_days?: number; p_exclude_test?: boolean; p_role?: string }
        Returns: Json
      }
      admin_get_messaging_role_pairs: {
        Args: { p_days?: number; p_exclude_test?: boolean }
        Returns: Json
      }
      admin_get_monthly_report: {
        Args: { p_month?: number; p_year?: number }
        Returns: Json
      }
      admin_get_notification_ctr: {
        Args: { p_days?: number }
        Returns: {
          click_count: number
          ctr_pct: number
          kind: string
          sent_count: number
        }[]
      }
      admin_get_notification_effectiveness: {
        Args: { p_days?: number; p_exclude_test?: boolean }
        Returns: Json
      }
      admin_get_onboarding_funnel_detail: {
        Args: { p_days?: number; p_exclude_test?: boolean; p_role?: string }
        Returns: Json
      }
      admin_get_opportunities: {
        Args: {
          p_club_id?: string
          p_country?: string
          p_days?: number
          p_gender?: string
          p_has_apps?: boolean
          p_limit?: number
          p_offset?: number
          p_opportunity_type?: Database["public"]["Enums"]["opportunity_type"]
          p_status?: Database["public"]["Enums"]["opportunity_status"]
        }
        Returns: {
          application_count: number
          application_deadline: string
          club_avatar_url: string
          club_id: string
          club_name: string
          created_at: string
          first_application_at: string
          gender: string
          id: string
          location_city: string
          location_country: string
          opportunity_type: Database["public"]["Enums"]["opportunity_type"]
          pending_count: number
          position: Database["public"]["Enums"]["opportunity_position"]
          published_at: string
          shortlisted_count: number
          status: Database["public"]["Enums"]["opportunity_status"]
          time_to_first_app_minutes: number
          title: string
          total_count: number
        }[]
      }
      admin_get_opportunity_applicants: {
        Args: {
          p_limit?: number
          p_offset?: number
          p_opportunity_id: string
          p_status?: Database["public"]["Enums"]["application_status"]
        }
        Returns: {
          application_id: string
          applied_at: string
          avatar_url: string
          highlight_video_url: string
          nationality: string
          onboarding_completed: boolean
          player_email: string
          player_id: string
          player_name: string
          position: string
          status: Database["public"]["Enums"]["application_status"]
          total_count: number
        }[]
      }
      admin_get_opportunity_detail: {
        Args: { p_opportunity_id: string }
        Returns: Json
      }
      admin_get_outreach_contacts: {
        Args: {
          p_country?: string
          p_limit?: number
          p_offset?: number
          p_search?: string
          p_status?: string
        }
        Returns: Json
      }
      admin_get_outreach_stats: { Args: never; Returns: Json }
      admin_get_player_funnel: { Args: { p_days?: number }; Returns: Json }
      admin_get_preference_summary: { Args: never; Returns: Json }
      admin_get_preference_users: {
        Args: {
          p_enabled?: boolean
          p_limit?: number
          p_offset?: number
          p_preference: string
          p_role?: string
          p_search?: string
        }
        Returns: Json
      }
      admin_get_product_health_score: { Args: never; Returns: Json }
      admin_get_product_health_trend: {
        Args: { p_days?: number }
        Returns: {
          overall_score: number
          snapshot_date: string
          sub_scores: Json
          tier: string
        }[]
      }
      admin_get_profile_completeness_distribution: {
        Args: { p_role?: string }
        Returns: {
          bucket: string
          count: number
          percentage: number
        }[]
      }
      admin_get_profile_details: {
        Args: { p_profile_id: string }
        Returns: Json
      }
      admin_get_profile_orphans: {
        Args: never
        Returns: {
          created_at: string
          email: string
          full_name: string
          profile_id: string
          role: string
        }[]
      }
      admin_get_recent_ai_opinion_feedback: {
        Args: { p_limit?: number; p_offset?: number; p_rating?: string }
        Returns: Json
      }
      admin_get_reference_metrics: {
        Args: { p_days?: number; p_exclude_test?: boolean; p_role?: string }
        Returns: Json
      }
      admin_get_registration_funnel: {
        Args: { p_days?: number; p_role?: string }
        Returns: Json
      }
      admin_get_reports: {
        Args: {
          p_category?: string
          p_limit?: number
          p_offset?: number
          p_status?: string
        }
        Returns: {
          category: string
          content_id: string
          content_type: string
          created_at: string
          id: string
          reason: string
          reporter_avatar: string
          reporter_id: string
          reporter_name: string
          reviewed_at: string
          reviewed_by: string
          reviewer_name: string
          status: string
          target_avatar: string
          target_id: string
          target_name: string
          target_role: string
          total_count: number
        }[]
      }
      admin_get_response_time_stats: {
        Args: never
        Returns: {
          median_hours: number
          publishers_with_badge: number
          responses_measured: number
          tier_fast: number
          tier_two_weeks: number
          tier_week: number
        }[]
      }
      admin_get_retention_by_role: {
        Args: { p_cohort_weeks?: number; p_exclude_test?: boolean }
        Returns: Json
      }
      admin_get_retention_cohorts: {
        Args: { p_months?: number }
        Returns: {
          cohort_size: number
          d15_pct: number
          d30_pct: number
          d7_pct: number
          d90_pct: number
          signup_month: string
        }[]
      }
      admin_get_role_missing_fields: {
        Args: { p_role: string }
        Returns: {
          field_name: string
          null_count: number
          null_pct: number
          total_role_users: number
        }[]
      }
      admin_get_signup_cohort_retention: {
        Args: { p_weeks?: number }
        Returns: {
          acquisition_source: string
          cohort_week: string
          signups: number
          week2_pct: number
          week2_returners: number
        }[]
      }
      admin_get_signup_trends: {
        Args: { p_days?: number }
        Returns: {
          brands: number
          clubs: number
          coaches: number
          date: string
          players: number
          total_signups: number
        }[]
      }
      admin_get_ban_evasion_suspects: { Args: never; Returns: Json }
      admin_get_member_blocks: {
        Args: { p_limit?: number; p_offset?: number }
        Returns: Json
      }
      admin_get_spam_signals: {
        Args: { p_days?: number; p_limit?: number; p_offset?: number }
        Returns: Json
      }
      admin_get_time_to_first_value: {
        Args: { p_days?: number }
        Returns: {
          activated_count: number
          cohort_size: number
          median_minutes_to_first_action: number
          role: string
        }[]
      }
      admin_get_top_countries: {
        Args: { p_limit?: number }
        Returns: {
          country: string
          user_count: number
        }[]
      }
      admin_get_user_email_history: {
        Args: { p_limit?: number; p_offset?: number; p_user_id: string }
        Returns: Json[]
      }
      admin_get_user_engagement: {
        Args: {
          p_days?: number
          p_limit?: number
          p_offset?: number
          p_sort_by?: string
          p_sort_dir?: string
        }
        Returns: {
          active_days: number
          avatar_url: string
          avg_session_minutes: number
          display_name: string
          email: string
          last_active_at: string
          role: string
          total_count: number
          total_sessions: number
          total_time_minutes: number
          user_id: string
        }[]
      }
      admin_get_user_engagement_detail: {
        Args: { p_days?: number; p_user_id: string }
        Returns: Json
      }
      admin_get_user_growth_chart: {
        Args: { p_days?: number }
        Returns: {
          cumulative_total: number
          day: string
          new_users: number
        }[]
      }
      admin_get_zero_activity_users: {
        Args: { p_days_threshold?: number }
        Returns: {
          total_signups: number
          zero_activity_count: number
        }[]
      }
      admin_list_investor_tokens: {
        Args: never
        Returns: {
          access_count: number
          created_at: string
          expires_at: string
          id: string
          is_active: boolean
          last_accessed_at: string
          name: string
          revoked_at: string
          token: string
        }[]
      }
      admin_log_action: {
        Args: {
          p_action: string
          p_metadata?: Json
          p_new_data?: Json
          p_old_data?: Json
          p_target_id: string
          p_target_type: string
        }
        Returns: string
      }
      admin_market_intelligence: {
        Args: { p_demand_days?: number }
        Returns: Json
      }
      admin_market_intelligence_impl: {
        Args: { p_demand_days?: number }
        Returns: Json
      }
      admin_preview_campaign_audience: {
        Args: { p_audience_filter?: Json; p_category?: string }
        Returns: Json
      }
      admin_preview_outreach_audience: {
        Args: { p_audience_filter?: Json }
        Returns: Json
      }
      admin_resolve_country_mapping: {
        Args: { p_country_id: number; p_field: string; p_profile_id: string }
        Returns: undefined
      }
      admin_resolve_report: {
        Args: {
          p_admin_note?: string
          p_new_status: string
          p_report_id: string
        }
        Returns: undefined
      }
      admin_revoke_investor_token: {
        Args: { p_token_id: string }
        Returns: boolean
      }
      admin_rollback_email_template: {
        Args: { p_template_id: string; p_version_number: number }
        Returns: undefined
      }
      admin_save_email_template_draft: {
        Args: {
          p_change_note?: string
          p_content_json: Json
          p_subject: string
          p_template_id: string
          p_text?: string
          p_variables?: Json
        }
        Returns: Json
      }
      admin_search_profiles: {
        Args: {
          p_is_blocked?: boolean
          p_is_test_account?: boolean
          p_limit?: number
          p_offset?: number
          p_onboarding_completed?: boolean
          p_query?: string
          p_role?: string
          p_zero_activity?: boolean
        }
        Returns: {
          avatar_url: string
          base_location: string
          created_at: string
          email: string
          full_name: string
          id: string
          is_blocked: boolean
          is_test_account: boolean
          is_verified: boolean
          nationality: string
          nationality2: string
          onboarding_completed: boolean
          role: string
          total_count: number
          updated_at: string
          username: string
        }[]
      }
      admin_send_removed_account_notice: {
        Args: { p_removed_profile_id: string }
        Returns: number
      }
      admin_set_crest_colors: {
        Args: {
          p_color: string
          p_crest_url: string
          p_palette: Json
          p_profile_id: string
        }
        Returns: undefined
      }
      admin_set_profile_verified: {
        Args: {
          p_notes?: string
          p_profile_id: string
          p_source_url?: string
          p_value: boolean
        }
        Returns: Json
      }
      admin_set_test_account: {
        Args: { p_is_test: boolean; p_profile_id: string }
        Returns: Json
      }
      admin_content_preview: {
        Args: { p_content_id: string; p_content_type: string }
        Returns: Json
      }
      admin_restore_content: { Args: { p_takedown_id: string }; Returns: Json }
      admin_set_world_club_crest_colors: {
        Args: {
          p_color: string
          p_crest_url: string
          p_palette: Json
          p_world_club_id: string
        }
        Returns: undefined
      }
      admin_takedown_content: {
        Args: {
          p_admin_note?: string
          p_content_id: string
          p_content_type: string
          p_notify_author?: boolean
          p_report_id?: string
        }
        Returns: Json
      }
      admin_toggle_email_template_active: {
        Args: { p_is_active: boolean; p_template_id: string }
        Returns: undefined
      }
      admin_unblock_user: { Args: { p_profile_id: string }; Returns: Json }
      admin_update_campaign_status:
        | {
            Args: {
              p_campaign_id: string
              p_sent_count?: number
              p_status: string
            }
            Returns: undefined
          }
        | {
            Args: {
              p_campaign_id: string
              p_sent_count?: number
              p_status: string
              p_total_recipients?: number
            }
            Returns: undefined
          }
      admin_update_email_campaign:
        | {
            Args: {
              p_audience_filter?: Json
              p_audience_source?: string
              p_campaign_id: string
              p_category?: string
              p_name?: string
              p_template_id?: string
            }
            Returns: Json
          }
        | {
            Args: {
              p_ab_variants?: Json
              p_audience_filter?: Json
              p_audience_source?: string
              p_campaign_id: string
              p_category?: string
              p_name?: string
              p_template_id?: string
            }
            Returns: Json
          }
      admin_update_email_template_name: {
        Args: { p_name: string; p_template_id: string }
        Returns: undefined
      }
      admin_update_feedback: {
        Args: {
          p_admin_notes?: string
          p_assigned_to?: string
          p_clear_assigned_to?: boolean
          p_clear_priority?: boolean
          p_id: string
          p_priority?: string
          p_status?: string
        }
        Returns: Json
      }
      admin_update_profile: {
        Args: { p_profile_id: string; p_reason?: string; p_updates: Json }
        Returns: Json
      }
      ai_questions_today: { Args: { p_user: string }; Returns: number }
      ai_spend_month_usd: { Args: never; Returns: number }
      applicant_can_view_opportunity: {
        Args: { p_club_id: string; p_opportunity_id: string }
        Returns: boolean
      }
      apply_email_action: { Args: { p_token_hash: string }; Returns: Json }
      apply_renewal_action: { Args: { p_token_hash: string }; Returns: Json }
      archive_old_messages: {
        Args: { p_batch?: number; p_retention_days?: number }
        Returns: number
      }
      attest_org_operator_adult: { Args: never; Returns: Json }
      block_user: { Args: { p_blocked_id: string }; Returns: undefined }
      can_toggle_open_to_play: { Args: { p_uid: string }; Returns: boolean }
      check_ai_spend_alert: { Args: never; Returns: Json }
      check_application_rate_limit: {
        Args: { p_user_id: string }
        Returns: Json
      }
      check_brand_follow_status: { Args: { p_brand_id: string }; Returns: Json }
      check_brand_slug_available: { Args: { p_slug: string }; Returns: boolean }
      check_login_rate_limit: { Args: { p_email: string }; Returns: Json }
      check_message_rate_limit: { Args: { p_user_id: string }; Returns: Json }
      check_password_reset_rate_limit: {
        Args: { p_email: string }
        Returns: Json
      }
      check_rate_limit: {
        Args: {
          p_action_type: string
          p_identifier: string
          p_max_requests?: number
          p_window_seconds?: number
        }
        Returns: Json
      }
      check_signup_rate_limit: { Args: { p_email: string }; Returns: Json }
      check_user_post_rate_limit: { Args: { p_user_id: string }; Returns: Json }
      claim_opportunity_announcement_email: {
        Args: { p_opportunity_id: string }
        Returns: boolean
      }
      claim_world_club: {
        Args: {
          p_men_league_id?: number
          p_profile_id: string
          p_women_league_id?: number
          p_world_club_id: string
        }
        Returns: Json
      }
      cleanup_rate_limits: {
        Args: { p_max_age_hours?: number }
        Returns: number
      }
      cleanup_stale_locks: { Args: never; Returns: undefined }
      clear_profile_notifications: {
        Args: {
          p_kind?: Database["public"]["Enums"]["profile_notification_kind"]
          p_notification_ids?: string[]
        }
        Returns: number
      }
      close_expired_opportunities: { Args: never; Returns: number }
      confirm_opportunity_still_open: {
        Args: { p_opportunity_id: string }
        Returns: string
      }
      club_has_applicant: {
        Args: { p_club_id: string; p_player_id: string }
        Returns: boolean
      }
      community_search_members: {
        Args: {
          p_availability_open?: boolean
          p_brand_category?: string
          p_categories?: string[]
          p_coach_specializations?: string[]
          p_eu_required?: boolean
          p_limit?: number
          p_location_country_ids?: number[]
          p_location_text?: string
          p_nationality_country_ids?: number[]
          p_officiating_specializations?: string[]
          p_offset?: number
          p_open_opportunity_type?: string
          p_positions?: string[]
          p_role?: string
          p_search_text?: string
        }
        Returns: Json
      }
      complete_user_profile: {
        Args: {
          p_base_location: string
          p_bio?: string
          p_club_bio?: string
          p_club_history?: string
          p_contact_email?: string
          p_current_club?: string
          p_date_of_birth?: string
          p_full_name: string
          p_gender?: string
          p_highlight_video_url?: string
          p_league_division?: string
          p_nationality: string
          p_position?: string
          p_role: string
          p_secondary_position?: string
          p_user_id: string
          p_website?: string
          p_year_founded?: number
        }
        Returns: {
          accepted_friend_count: number
          accepted_reference_count: number
          acquisition_meta: Json | null
          acquisition_source: string | null
          availability_confirmed_at: string | null
          availability_duration: string | null
          available_for_appointments: boolean | null
          available_from: string | null
          avatar_url: string | null
          base_city: string | null
          base_country_id: number | null
          base_location: string | null
          bio: string | null
          blocked_at: string | null
          blocked_by: string | null
          blocked_reason: string | null
          brand_representation: string | null
          browse_anonymously: boolean
          career_entry_count: number
          category_confirmation_needed: boolean
          club_bio: string | null
          club_history: string | null
          club_media_count: number
          coach_current_role: string | null
          coach_recruits_for_team: boolean
          coach_specialization: string | null
          coach_specialization_custom: string | null
          coaching_categories: string[] | null
          contact_email: string | null
          contact_email_masked: string | null
          contact_email_public: boolean
          created_at: string
          current_club: string | null
          current_world_club_id: string | null
          date_of_birth: string | null
          dob_required_since: string | null
          email: string
          federation: string | null
          frozen_minor_at: string | null
          full_game_video_count: number
          full_match_visibility: string
          full_name: string | null
          gallery_photo_count: number
          gender: string | null
          highlight_video_url: string | null
          highlight_visibility: string
          id: string
          is_blocked: boolean
          is_test_account: boolean
          is_verified: boolean
          languages: string[] | null
          last_active_at: string | null
          last_check_in_prompt_at: string | null
          last_meaningful_update_at: string | null
          last_message_email_at: string | null
          last_officiated_at: string | null
          last_platform: string | null
          last_profile_view_email_at: string | null
          last_profile_view_pulse_at: string | null
          league_division: string | null
          level_target: string | null
          mens_league_division: string | null
          mens_league_id: number | null
          nationality: string | null
          nationality_country_id: number | null
          nationality2_country_id: number | null
          notify_applications: boolean
          notify_friends: boolean
          notify_messages: boolean
          notify_opportunities: boolean
          notify_profile_views: boolean
          notify_push: boolean
          notify_references: boolean
          officiating_specialization: string | null
          onboarding_completed: boolean
          onboarding_completed_at: string | null
          onboarding_started_at: string | null
          open_to_coach: boolean
          open_to_opportunities: boolean
          open_to_play: boolean
          opportunity_preference: string | null
          org_attested_18plus_at: string | null
          playing_category: string | null
          position: string | null
          post_count: number
          profile_completeness_pct: number
          relocation_countries_excluded: number[]
          relocation_countries_open: number[]
          relocation_willingness: string | null
          role: string
          search_vector: unknown
          secondary_position: string | null
          show_last_active: boolean
          social_links: Json | null
          specialist_skills: string[]
          umpire_appointment_count: number
          umpire_level: string | null
          umpire_since: number | null
          umpiring_categories: string[] | null
          updated_at: string
          username: string | null
          verified_at: string | null
          verified_by: string | null
          version: number
          website: string | null
          womens_league_division: string | null
          womens_league_id: number | null
          world_region_id: number | null
          year_founded: number | null
        }
        SetofOptions: {
          from: "*"
          to: "profiles"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      club_reminder_candidates: {
        Args: { p_mode: string; p_now?: string }
        Returns: {
          answered_last_24h: boolean
          applicant_avatar_url: string
          applicant_country: string
          applicant_frozen_minor_at: string
          applicant_full_name: string
          applicant_id: string
          applicant_is_blocked: boolean
          applicant_known_minor: boolean
          applicant_position: string
          applicant_role: string
          application_id: string
          applied_at: string
          closes_at: string
          email_closing_soon_logged: boolean
          email_last_call_logged: boolean
          fit_state: string
          last_new_applications_email_at: string
          last_reminder_email_date: string
          last_reminder_push_date: string
          opportunity_id: string
          org_name: string
          publisher_country_code: string
          publisher_email: string
          publisher_full_name: string
          publisher_id: string
          publisher_notify_applications: boolean
          publisher_role: string
          push_closing_soon_logged: boolean
          push_last_call_logged: boolean
          role_position: string
          role_title: string
        }[]
      }
      club_reminder_claim: {
        Args: {
          p_batch_kind: string
          p_channel: string
          p_items: Json
          p_local_date: string
          p_notification?: Json
          p_publisher_id: string
        }
        Returns: string
      }
      club_reminder_finish: {
        Args: { p_batch_id: string; p_sent: boolean }
        Returns: undefined
      }
      club_reminder_skip: {
        Args: {
          p_application_ids: string[]
          p_local_date: string
          p_publisher_id: string
        }
        Returns: number
      }
      compute_club_fit: {
        Args: {
          p_opportunity_id: string
          p_owner_id: string
          p_player_id: string
          p_region: string
          p_target: string
        }
        Returns: {
          components: Json
          score: number
          state: string
        }[]
      }
      compute_club_fit_batch: {
        Args: {
          p_opportunity_id: string
          p_owner_id: string
          p_player_ids: string[]
          p_region: string
          p_target: string
        }
        Returns: {
          components: Json
          player_id: string
          score: number
          state: string
        }[]
      }
      compute_product_health_score: { Args: never; Returns: Json }
      compute_profile_completeness_pct: {
        Args: { p: Database["public"]["Tables"]["profiles"]["Row"] }
        Returns: number
      }
      confirm_availability: { Args: never; Returns: undefined }
      content_check: { Args: { p_text: string }; Returns: string }
      create_active_recruiting_context: {
        Args: {
          p_competition_id: number
          p_label: string
          p_opportunity_id: string
          p_region: string
          p_target_category: string
          p_type: string
        }
        Returns: {
          availability_required: boolean
          compensation_required: boolean
          competition_id: number | null
          created_at: string
          eu_required: boolean
          id: string
          is_active: boolean
          label: string | null
          level_required: boolean
          location_required: boolean
          opportunity_id: string | null
          owner_id: string
          position_required: boolean
          region: string | null
          specialists_required: boolean
          target_category: string | null
          target_compensation: string | null
          target_level: string | null
          target_location_country: string | null
          target_position: string | null
          target_problem: string | null
          target_role: string | null
          target_specialists: string[]
          target_start_date: string | null
          type: string
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "recruiting_context"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      create_and_claim_world_club: {
        Args: {
          p_club_name: string
          p_country_id: number
          p_men_league_id?: number
          p_profile_id?: string
          p_province_id?: number
          p_women_league_id?: number
        }
        Returns: Json
      }
      create_brand: {
        Args: {
          p_bio?: string
          p_category: string
          p_country_id: number
          p_instagram_url?: string
          p_logo_url?: string
          p_name: string
          p_profile_avatar_url?: string
          p_profile_full_name?: string
          p_slug: string
          p_website_url?: string
        }
        Returns: Json
      }
      create_brand_post: {
        Args: { p_brand_id: string; p_content: string; p_image_url?: string }
        Returns: Json
      }
      create_brand_product: {
        Args: {
          p_brand_id: string
          p_description?: string
          p_external_url?: string
          p_images?: Json
          p_name: string
        }
        Returns: Json
      }
      create_club_invite_link: { Args: never; Returns: Json }
      create_feed_item_comment: {
        Args: { p_content: string; p_feed_item_id: string }
        Returns: Json
      }
      create_post_comment: {
        Args: { p_content: string; p_post_id: string }
        Returns: Json
      }
      create_profile_for_new_user: {
        Args: { user_email: string; user_id: string; user_role?: string }
        Returns: {
          accepted_friend_count: number
          accepted_reference_count: number
          acquisition_meta: Json | null
          acquisition_source: string | null
          availability_confirmed_at: string | null
          availability_duration: string | null
          available_for_appointments: boolean | null
          available_from: string | null
          avatar_url: string | null
          base_city: string | null
          base_country_id: number | null
          base_location: string | null
          bio: string | null
          blocked_at: string | null
          blocked_by: string | null
          blocked_reason: string | null
          brand_representation: string | null
          browse_anonymously: boolean
          career_entry_count: number
          category_confirmation_needed: boolean
          club_bio: string | null
          club_history: string | null
          club_media_count: number
          coach_current_role: string | null
          coach_recruits_for_team: boolean
          coach_specialization: string | null
          coach_specialization_custom: string | null
          coaching_categories: string[] | null
          contact_email: string | null
          contact_email_masked: string | null
          contact_email_public: boolean
          created_at: string
          current_club: string | null
          current_world_club_id: string | null
          date_of_birth: string | null
          dob_required_since: string | null
          email: string
          federation: string | null
          frozen_minor_at: string | null
          full_game_video_count: number
          full_match_visibility: string
          full_name: string | null
          gallery_photo_count: number
          gender: string | null
          highlight_video_url: string | null
          highlight_visibility: string
          id: string
          is_blocked: boolean
          is_test_account: boolean
          is_verified: boolean
          languages: string[] | null
          last_active_at: string | null
          last_check_in_prompt_at: string | null
          last_meaningful_update_at: string | null
          last_message_email_at: string | null
          last_officiated_at: string | null
          last_platform: string | null
          last_profile_view_email_at: string | null
          last_profile_view_pulse_at: string | null
          league_division: string | null
          level_target: string | null
          mens_league_division: string | null
          mens_league_id: number | null
          nationality: string | null
          nationality_country_id: number | null
          nationality2_country_id: number | null
          notify_applications: boolean
          notify_friends: boolean
          notify_messages: boolean
          notify_opportunities: boolean
          notify_profile_views: boolean
          notify_push: boolean
          notify_references: boolean
          officiating_specialization: string | null
          onboarding_completed: boolean
          onboarding_completed_at: string | null
          onboarding_started_at: string | null
          open_to_coach: boolean
          open_to_opportunities: boolean
          open_to_play: boolean
          opportunity_preference: string | null
          org_attested_18plus_at: string | null
          playing_category: string | null
          position: string | null
          post_count: number
          profile_completeness_pct: number
          relocation_countries_excluded: number[]
          relocation_countries_open: number[]
          relocation_willingness: string | null
          role: string
          search_vector: unknown
          secondary_position: string | null
          show_last_active: boolean
          social_links: Json | null
          specialist_skills: string[]
          umpire_appointment_count: number
          umpire_level: string | null
          umpire_since: number | null
          umpiring_categories: string[] | null
          updated_at: string
          username: string | null
          verified_at: string | null
          verified_by: string | null
          version: number
          website: string | null
          womens_league_division: string | null
          womens_league_id: number | null
          world_region_id: number | null
          year_founded: number | null
        }
        SetofOptions: {
          from: "*"
          to: "profiles"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      create_signing_post: {
        Args: {
          p_content?: string
          p_images?: Json
          p_person_profile_id: string
          p_role_label?: string
          p_season?: string
        }
        Returns: Json
      }
      create_transfer_post: {
        Args: {
          p_club_avatar_url?: string
          p_club_country_id?: number
          p_club_name: string
          p_content?: string
          p_images?: Json
          p_world_club_id?: string
        }
        Returns: Json
      }
      create_user_post: {
        Args: { p_content: string; p_images?: Json; p_post_type?: string }
        Returns: Json
      }
      create_world_club_from_career: {
        Args: {
          p_club_name: string
          p_country_id: number
          p_province_id?: number
        }
        Returns: Json
      }
      current_profile_role: { Args: never; Returns: string }
      declare_date_of_birth: { Args: { p_dob: string }; Returns: Json }
      delete_brand_post: { Args: { p_post_id: string }; Returns: Json }
      delete_brand_product: { Args: { p_product_id: string }; Returns: Json }
      delete_feed_item_comment: {
        Args: { p_comment_id: string }
        Returns: Json
      }
      delete_message: {
        Args: { p_message_id: string }
        Returns: {
          content: string
          conversation_id: string
          deleted_at: string | null
          edited_at: string | null
          id: string
          idempotency_key: string | null
          metadata: Json | null
          read_at: string | null
          sender_id: string
          sent_at: string
        }
        SetofOptions: {
          from: "*"
          to: "messages"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      delete_post_comment: { Args: { p_comment_id: string }; Returns: Json }
      delete_rows_where_clause: {
        Args: {
          p_batch?: number
          p_table: unknown
          p_user_id: string
          p_where_sql: string
        }
        Returns: number
      }
      delete_user_post: { Args: { p_post_id: string }; Returns: Json }
      discover_profiles: {
        Args: {
          p_availability?: string
          p_available_by?: string
          p_base_country_ids?: number[]
          p_base_location?: string
          p_coach_specializations?: string[]
          p_country_ids?: number[]
          p_eu_passport?: boolean
          p_exclude_paid_seekers?: boolean
          p_gender?: string
          p_league_ids?: number[]
          p_level_target?: string
          p_limit?: number
          p_max_age?: number
          p_min_age?: number
          p_min_career_entries?: number
          p_min_references?: number
          p_nationality_country_ids?: number[]
          p_offset?: number
          p_opportunity_preference?: string
          p_positions?: string[]
          p_relocation_to_country_ids?: number[]
          p_relocation_willingness?: string
          p_required_location_country_id?: number
          p_required_positions?: string[]
          p_restrict_profile_ids?: string[]
          p_roles?: string[]
          p_search_text?: string
          p_sort_by?: string
          p_specialist_skills?: string[]
          p_target_category?: string
        }
        Returns: Json
      }
      discovery_zero_result_category: {
        Args: {
          p_error_message: string
          p_intent: string
          p_parsed_filters: Json
        }
        Returns: string
      }
      edit_endorsement: {
        Args: { p_endorsement: string; p_reference_id: string }
        Returns: {
          accepted_at: string | null
          created_at: string
          endorsement_text: string | null
          id: string
          reference_id: string
          relationship_type: string
          request_note: string | null
          requester_id: string
          responded_at: string | null
          revoked_at: string | null
          revoked_by: string | null
          status: Database["public"]["Enums"]["profile_reference_status"]
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "profile_references"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      edit_message: {
        Args: { p_content: string; p_message_id: string }
        Returns: {
          content: string
          conversation_id: string
          deleted_at: string | null
          edited_at: string | null
          id: string
          idempotency_key: string | null
          metadata: Json | null
          read_at: string | null
          sender_id: string
          sent_at: string
        }
        SetofOptions: {
          from: "*"
          to: "messages"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      engagement_heartbeat_interval_seconds: { Args: never; Returns: number }
      enqueue_admin_market_digest: { Args: never; Returns: undefined }
      enqueue_application_digests: { Args: never; Returns: undefined }
      enqueue_application_status_emails: { Args: never; Returns: undefined }
      enqueue_availability_check_ins: { Args: never; Returns: number }
      enqueue_dob_reminders: { Args: never; Returns: number }
      enqueue_dob_requests: { Args: never; Returns: number }
      enqueue_message_digests: { Args: never; Returns: undefined }
      enqueue_notification: {
        Args: {
          p_actor_profile_id: string
          p_kind: Database["public"]["Enums"]["profile_notification_kind"]
          p_metadata?: Json
          p_recipient_profile_id: string
          p_source_entity_id?: string
          p_target_url?: string
        }
        Returns: string
      }
      enqueue_onboarding_reminders: { Args: never; Returns: undefined }
      enqueue_orphaned_storage_objects: {
        Args: { p_limit?: number; p_min_age?: string }
        Returns: number
      }
      enqueue_profile_view_emails: { Args: never; Returns: undefined }
      enqueue_profile_view_pulse_items: { Args: never; Returns: number }
      enqueue_reference_reminders: { Args: never; Returns: undefined }
      enqueue_storage_objects_for_prefix: {
        Args: { p_bucket: string; p_prefix: string; p_reason?: string }
        Returns: number
      }
      escape_ilike: { Args: { input: string }; Returns: string }
      eu_country_ids: { Args: never; Returns: number[] }
      expand_country_equivalents: {
        Args: { p_ids: number[] }
        Returns: number[]
      }
      expire_overdue_applications: { Args: never; Returns: undefined }
      expire_stale_open_to_play_cards: { Args: never; Returns: number }
      extract_storage_path: {
        Args: { p_bucket: string; p_url: string }
        Returns: string
      }
      facebook_login_enabled: { Args: never; Returns: boolean }
      hockia_help_profile_id: { Args: never; Returns: string }
      feed_item_engageable: { Args: { p_item_type: string }; Returns: boolean }
      fetch_club_opportunities_with_counts: {
        Args: {
          p_club_id: string
          p_include_closed?: boolean
          p_limit?: number
        }
        Returns: {
          applicant_count: number
          application_deadline: string
          availability_required: boolean
          benefits: string[]
          closed_at: string
          club_id: string
          compensation: string
          compensation_required: boolean
          contact_email: string
          contact_phone: string
          created_at: string
          custom_benefits: string[]
          description: string
          duration_text: string
          eu_passport_required: boolean
          gender: Database["public"]["Enums"]["opportunity_gender"]
          id: string
          level_required: boolean
          level_sought: string
          location_city: string
          location_country: string
          location_required: boolean
          opportunity_type: Database["public"]["Enums"]["opportunity_type"]
          organization_name: string
          pending_count: number
          position: Database["public"]["Enums"]["opportunity_position"]
          position_required: boolean
          priority: Database["public"]["Enums"]["opportunity_priority"]
          published_at: string
          recruitment_problem: string
          requirements: string[]
          specialist_skills_wanted: string[]
          specialists_required: boolean
          start_date: string
          status: Database["public"]["Enums"]["opportunity_status"]
          title: string
          updated_at: string
          version: number
        }[]
      }
      fetch_club_vacancies_with_counts: {
        Args: {
          p_club_id: string
          p_include_closed?: boolean
          p_limit?: number
        }
        Returns: {
          applicant_count: number
          application_deadline: string
          benefits: string[]
          closed_at: string
          club_id: string
          contact_email: string
          contact_phone: string
          created_at: string
          custom_benefits: string[]
          description: string
          duration_text: string
          gender: Database["public"]["Enums"]["opportunity_gender"]
          id: string
          location_city: string
          location_country: string
          opportunity_type: Database["public"]["Enums"]["opportunity_type"]
          position: Database["public"]["Enums"]["opportunity_position"]
          priority: Database["public"]["Enums"]["opportunity_priority"]
          published_at: string
          requirements: string[]
          start_date: string
          status: Database["public"]["Enums"]["opportunity_status"]
          title: string
          updated_at: string
          version: number
        }[]
      }
      find_zombie_accounts: {
        Args: never
        Returns: {
          created_at: string
          email: string
          email_confirmed_at: string
          intended_role: string
          profile_complete: boolean
          profile_exists: boolean
          user_id: string
        }[]
      }
      follow_brand: { Args: { p_brand_id: string }; Returns: Json }
      freeze_known_minors: { Args: never; Returns: number }
      freeze_minor_account: { Args: { p_profile_id: string }; Returns: Json }
      generate_brand_slug: { Args: { p_name: string }; Returns: string }
      get_brand_ambassadors: {
        Args: {
          p_brand_id: string
          p_limit?: number
          p_offset?: number
          p_status?: string
        }
        Returns: Json
      }
      get_brand_ambassadors_public: {
        Args: { p_brand_id: string; p_limit?: number }
        Returns: Json
      }
      get_brand_by_slug: { Args: { p_slug: string }; Returns: Json }
      get_brand_feed: {
        Args: { p_limit?: number; p_offset?: number }
        Returns: Json
      }
      get_brand_followers: {
        Args: { p_brand_id: string; p_limit?: number; p_offset?: number }
        Returns: Json
      }
      get_brand_posts: { Args: { p_brand_id: string }; Returns: Json }
      get_brand_products: { Args: { p_brand_id: string }; Returns: Json }
      get_brands: {
        Args: {
          p_category?: string
          p_limit?: number
          p_offset?: number
          p_open_to_partners?: boolean
          p_search?: string
        }
        Returns: Json
      }
      get_club_fit: {
        Args: { p_context_id: string; p_player_id: string }
        Returns: {
          cache_hit: boolean
          components: Json
          computed_at: string
          score: number
          state: string
        }[]
      }
      get_club_fit_batch: {
        Args: { p_context_id: string; p_player_ids: string[] }
        Returns: {
          cache_hit: boolean
          components: Json
          computed_at: string
          player_id: string
          score: number
          state: string
        }[]
      }
      get_club_invitations: {
        Args: { p_club_profile_id: string }
        Returns: Json
      }
      get_club_invite_preview: { Args: { p_token: string }; Returns: Json }
      get_club_members: {
        Args: { p_limit?: number; p_offset?: number; p_profile_id: string }
        Returns: {
          avatar_url: string
          base_location: string
          club_member_id: string
          created_at: string
          current_club: string
          current_world_club_id: string
          full_name: string
          id: string
          is_roster_member: boolean
          is_test_account: boolean
          nationality: string
          nationality_country_id: number
          nationality2_country_id: number
          open_to_coach: boolean
          open_to_play: boolean
          position: string
          role: string
          secondary_position: string
          total_count: number
        }[]
      }
      get_home_feed: {
        Args: {
          p_country_ids?: number[]
          p_item_type?: string
          p_limit?: number
          p_offset?: number
          p_roles?: string[]
        }
        Returns: Json
      }
      get_home_feed_new_count: { Args: { p_since: string }; Returns: number }
      get_home_feed_v2: {
        Args: { p_limit?: number; p_offset?: number; p_open_to_play?: boolean }
        Returns: Json
      }
      get_landing_stats: {
        Args: never
        Returns: {
          clubs_mapped: number
          members: number
          nationalities: number
          open_roles: number
        }[]
      }
      get_leagues_for_location: {
        Args: { p_country_id: number; p_region_id?: number }
        Returns: {
          id: number
          logical_id: string
          name: string
          tier: number
        }[]
      }
      get_market_moves: { Args: { p_limit?: number }; Returns: Json }
      get_feed_item_comments: {
        Args: { p_feed_item_id: string; p_limit?: number; p_offset?: number }
        Returns: Json
      }
      get_friends_in_common: {
        Args: { p_member_ids: string[] }
        Returns: {
          avatar_url: string
          friend_id: string
          full_name: string
          member_id: string
          role: string
          total: number
        }[]
      }
      get_member_photos: {
        Args: { p_per_member?: number; p_profile_ids: string[] }
        Returns: {
          ord: number
          profile_id: string
          url: string
        }[]
      }
      get_message_recipient: {
        Args: { p_conversation_id: string; p_sender_id: string }
        Returns: string
      }
      get_my_ambassador_invitations: { Args: never; Returns: Json }
      get_my_brand: { Args: never; Returns: Json }
      get_my_brand_analytics: { Args: { p_days?: number }; Returns: Json }
      get_my_product_tap_stats: { Args: { p_days?: number }; Returns: Json }
      get_my_profile_completeness: { Args: never; Returns: Json }
      get_my_profile_view_stats: { Args: { p_days?: number }; Returns: Json }
      get_my_profile_viewers: {
        Args: { p_days?: number; p_limit?: number }
        Returns: {
          avatar_url: string
          base_location: string
          brand_slug: string
          full_name: string
          role: string
          username: string
          view_count: number
          viewed_at: string
          viewer_id: string
        }[]
      }
      get_new_members: { Args: { p_limit?: number }; Returns: Json }
      get_my_pulse: {
        Args: { p_limit?: number }
        Returns: {
          action_completed_at: string | null
          clicked_at: string | null
          created_at: string
          dismissed_at: string | null
          id: string
          item_type: string
          metadata: Json
          priority: number
          seen_at: string | null
          user_id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "user_pulse_items"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      get_my_reference_requests: {
        Args: never
        Returns: {
          created_at: string
          id: string
          reference_id: string
          relationship_type: string
          request_note: string
          requester_id: string
          requester_profile: Json
          status: Database["public"]["Enums"]["profile_reference_status"]
        }[]
      }
      get_my_references: {
        Args: never
        Returns: {
          accepted_at: string
          created_at: string
          endorsement_text: string
          id: string
          reference_id: string
          reference_profile: Json
          relationship_type: string
          request_note: string
          requester_id: string
          responded_at: string
          status: Database["public"]["Enums"]["profile_reference_status"]
        }[]
      }
      get_my_roles_health: { Args: never; Returns: Json }
      get_my_streak: { Args: never; Returns: Json }
      get_my_week_viewers: {
        Args: { p_days?: number }
        Returns: {
          avatar_url: string
          country_id: number
          full_name: string
          is_hidden: boolean
          role: string
          username: string
          viewed_at: string
          viewer_id: string
        }[]
      }
      get_my_weekly_visibility: { Args: never; Returns: Json }
      get_notification_counts: {
        Args: never
        Returns: {
          total_count: number
          unread_count: number
        }[]
      }
      get_notifications: {
        Args: {
          p_filter?: string
          p_kind?: Database["public"]["Enums"]["profile_notification_kind"]
          p_limit?: number
          p_offset?: number
        }
        Returns: {
          actor: Json
          cleared_at: string
          created_at: string
          id: string
          kind: Database["public"]["Enums"]["profile_notification_kind"]
          metadata: Json
          read_at: string
          seen_at: string
          source_entity_id: string
          target_url: string
        }[]
      }
      get_opportunity_alerts: { Args: never; Returns: number }
      get_people_you_may_know: {
        Args: { p_limit?: number }
        Returns: {
          avatar_url: string
          base_location: string
          full_name: string
          id: string
          mutual_count: number
          position: string
          reason: string
          role: string
        }[]
      }
      get_post_comments: {
        Args: { p_limit?: number; p_offset?: number; p_post_id: string }
        Returns: Json
      }
      get_profile_ages: {
        Args: { p_ids: string[] }
        Returns: {
          age: number
          profile_id: string
        }[]
      }
      get_profile_connections: {
        Args: {
          p_limit?: number
          p_offset?: number
          p_profile_id: string
          p_role?: string
          p_search?: string
        }
        Returns: {
          avatar_url: string
          base_location: string
          connected_at: string
          current_club: string
          full_name: string
          id: string
          is_verified: boolean
          role: string
          total_count: number
          username: string
        }[]
      }
      get_profile_posts: {
        Args: { p_limit?: number; p_offset?: number; p_profile_id: string }
        Returns: Json
      }
      get_profile_references: {
        Args: { p_profile_id: string }
        Returns: {
          accepted_at: string
          endorsement_text: string
          id: string
          reference_id: string
          reference_profile: Json
          relationship_type: string
          requester_id: string
        }[]
      }
      get_profile_search_appearances: {
        Args: { p_days?: number; p_profile_id: string }
        Returns: {
          appearances: number
          day: string
        }[]
      }
      get_references_i_gave: {
        Args: never
        Returns: {
          accepted_at: string
          endorsement_text: string
          id: string
          reference_id: string
          relationship_type: string
          requester_id: string
          requester_profile: Json
          status: Database["public"]["Enums"]["profile_reference_status"]
        }[]
      }
      get_top_community_members: {
        Args: {
          p_limit?: number
          p_only_open?: boolean
          p_role?: string
          p_sort?: string
        }
        Returns: {
          accepted_friend_count: number
          accepted_reference_count: number
          available_for_appointments: boolean
          available_from: string
          avatar_url: string
          base_country_id: number
          base_location: string
          bio: string
          career_entry_count: number
          club_bio: string
          coach_specialization: string
          coach_specialization_custom: string
          coaching_categories: string[]
          competition_level_band: number
          current_club: string
          current_competition_name: string
          current_world_club_id: string
          federation: string
          full_game_video_count: number
          full_name: string
          gender: string
          highlight_video_url: string
          id: string
          is_verified: boolean
          languages: string[]
          last_active_at: string
          last_officiated_at: string
          level_target: string
          nationality: string
          nationality_country_id: number
          nationality2_country_id: number
          officiating_specialization: string
          open_to_coach: boolean
          open_to_opportunities: boolean
          open_to_play: boolean
          opportunity_preference: string
          playing_category: string
          position: string
          profile_completeness_pct: number
          relocation_countries_excluded: number[]
          relocation_countries_open: number[]
          relocation_willingness: string
          role: string
          secondary_position: string
          specialist_skills: string[]
          umpire_level: string
          umpire_since: number
          umpiring_categories: string[]
          username: string
          verified_at: string
          year_founded: number
        }[]
      }
      get_user_conversations: {
        Args: {
          p_cursor_conversation_id?: string
          p_cursor_last_message_at?: string
          p_limit?: number
          p_user_id: string
        }
        Returns: {
          conversation_created_at: string
          conversation_id: string
          conversation_last_message_at: string
          conversation_updated_at: string
          has_more: boolean
          last_message_content: string
          last_message_sender_id: string
          last_message_sent_at: string
          other_participant_avatar: string
          other_participant_id: string
          other_participant_name: string
          other_participant_role: string
          other_participant_username: string
          unread_count: number
        }[]
      }
      get_video_access_summary: {
        Args: { p_profile_id: string }
        Returns: Json
      }
      hard_delete_profile_relations: {
        Args: { p_batch?: number; p_user_id: string }
        Returns: Json
      }
      has_accepted_terms: { Args: { p_version?: string }; Returns: boolean }
      health_check: { Args: never; Returns: boolean }
      invite_club_member: {
        Args: { p_member_profile_id: string }
        Returns: Json
      }
      is_adult_profile: { Args: { p_uid: string }; Returns: boolean }
      is_blocked_pair: {
        Args: { p_user_a: string; p_user_b: string }
        Returns: boolean
      }
      is_current_user_test_account: { Args: never; Returns: boolean }
      is_platform_admin: { Args: never; Returns: boolean }
      is_recruiter: { Args: { p_uid: string }; Returns: boolean }
      is_removed_account: { Args: { p_profile_id: string }; Returns: boolean }
      is_staging_env: { Args: never; Returns: boolean }
      is_suggestible: { Args: { p_uid: string }; Returns: boolean }
      is_test_opportunity: {
        Args: { opportunity_club_id: string }
        Returns: boolean
      }
      is_user_blocked: { Args: { p_other_id: string }; Returns: boolean }
      join_club_via_link: { Args: { p_token: string }; Returns: Json }
      leave_brand_ambassadorship: {
        Args: { p_brand_ambassador_id: string }
        Returns: Json
      }
      leave_club: { Args: { p_club_profile_id: string }; Returns: Json }
      link_signup_attribution: {
        Args: {
          p_anonymous_id: string
          p_first_referrer?: string
          p_first_seen_at?: string
          p_first_source?: string
          p_landing_path?: string
          p_utm?: Json
        }
        Returns: undefined
      }
      log_error: {
        Args: {
          p_correlation_id?: string
          p_error_code?: string
          p_error_message: string
          p_error_type: string
          p_function_name?: string
          p_metadata?: Json
          p_severity?: string
          p_source: string
          p_stack_trace?: string
        }
        Returns: string
      }
      log_new_conversation_refusal: { Args: never; Returns: undefined }
      mark_all_notifications_read: {
        Args: {
          p_kind?: Database["public"]["Enums"]["profile_notification_kind"]
        }
        Returns: number
      }
      mark_conversation_messages_read: {
        Args: { p_before?: string; p_conversation_id: string }
        Returns: number
      }
      delete_conversation_for_me: {
        Args: { p_conversation_id: string }
        Returns: undefined
      }
      hide_message_for_me: { Args: { p_message_id: string }; Returns: undefined }
      set_conversation_marked_unread: {
        Args: { p_conversation_id: string; p_unread: boolean }
        Returns: undefined
      }
      mark_notification_read: {
        Args: { p_notification_id: string }
        Returns: boolean
      }
      mark_notifications_seen: { Args: { p_ids: string[] }; Returns: undefined }
      mark_opportunities_seen: {
        Args: { p_seen_at?: string }
        Returns: undefined
      }
      mark_pulse_action_completed: {
        Args: { p_pulse_id: string }
        Returns: {
          action_completed_at: string | null
          clicked_at: string | null
          created_at: string
          dismissed_at: string | null
          id: string
          item_type: string
          metadata: Json
          priority: number
          seen_at: string | null
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "user_pulse_items"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      mark_pulse_clicked: {
        Args: { p_pulse_id: string }
        Returns: {
          action_completed_at: string | null
          clicked_at: string | null
          created_at: string
          dismissed_at: string | null
          id: string
          item_type: string
          metadata: Json
          priority: number
          seen_at: string | null
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "user_pulse_items"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      mark_pulse_dismissed: {
        Args: { p_pulse_id: string }
        Returns: {
          action_completed_at: string | null
          clicked_at: string | null
          created_at: string
          dismissed_at: string | null
          id: string
          item_type: string
          metadata: Json
          priority: number
          seen_at: string | null
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "user_pulse_items"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      mark_pulse_seen: { Args: { p_pulse_ids: string[] }; Returns: number }
      match_text_to_country: {
        Args: { input_text: string }
        Returns: {
          confidence: string
          country_id: number
          match_type: string
        }[]
      }
      outreach_status_priority: { Args: { p_status: string }; Returns: number }
      player_completeness_parts: {
        Args: { p: Database["public"]["Tables"]["profiles"]["Row"] }
        Returns: Json
      }
      player_league: {
        Args: { p_uid: string }
        Returns: {
          counts_for_level: boolean
          league_id: number
          league_name: string
          level_band: number
          source: string
        }[]
      }
      process_storage_cleanup_queue: {
        Args: { p_batch?: number; p_grace_period?: string }
        Returns: number
      }
      profile_has_eu_passport: { Args: { p_uid: string }; Returns: boolean }
      profile_is_adult: { Args: { p_date_of_birth: string }; Returns: boolean }
      profile_is_hidden: {
        Args: { p_frozen_minor_at: string; p_is_blocked: boolean }
        Returns: boolean
      }
      profile_is_suggestible: {
        Args: {
          p_date_of_birth: string
          p_frozen_minor_at: string
          p_is_blocked: boolean
          p_open_to_play: boolean
          p_role: string
        }
        Returns: boolean
      }
      profile_is_uncontactable: {
        Args: {
          p_date_of_birth: string
          p_dob_required_since: string
          p_frozen_minor_at: string
          p_is_blocked: boolean
          p_role: string
        }
        Returns: boolean
      }
      prune_old_heartbeats: {
        Args: { p_days_to_keep?: number }
        Returns: number
      }
      prune_old_logs: { Args: never; Returns: undefined }
      prune_profile_notifications: {
        Args: {
          p_batch?: number
          p_cleared_days?: number
          p_visible_days?: number
        }
        Returns: number
      }
      public_get_investor_metrics: {
        Args: { p_days?: number; p_token: string }
        Returns: Json
      }
      public_get_investor_signup_trends: {
        Args: { p_days?: number; p_token: string }
        Returns: {
          clubs: number
          coaches: number
          cumulative_total: number
          date: string
          players: number
          total_signups: number
        }[]
      }
      record_app_rating_prompt_dismissed: { Args: never; Returns: undefined }
      record_app_rating_prompt_shown: { Args: never; Returns: undefined }
      record_application_view: {
        Args: { p_application_id: string }
        Returns: undefined
      }
      record_engagement_heartbeat: {
        Args: { p_session_id: string }
        Returns: Json
      }
      record_milestone: {
        Args: {
          p_is_test_account: boolean
          p_metadata: Json
          p_milestone_type: string
          p_profile_id: string
        }
        Returns: boolean
      }
      recover_zombie_accounts: {
        Args: never
        Returns: {
          action_taken: string
          user_id: string
        }[]
      }
      release_profile_lock: { Args: { profile_id: string }; Returns: boolean }
      remove_brand_ambassador: {
        Args: { p_brand_id: string; p_player_id: string }
        Returns: Json
      }
      remove_club_member: {
        Args: { p_member_profile_id: string }
        Returns: Json
      }
      remove_reference: {
        Args: { p_reference_id: string }
        Returns: {
          accepted_at: string | null
          created_at: string
          endorsement_text: string | null
          id: string
          reference_id: string
          relationship_type: string
          request_note: string | null
          requester_id: string
          responded_at: string | null
          revoked_at: string | null
          revoked_by: string | null
          status: Database["public"]["Enums"]["profile_reference_status"]
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "profile_references"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      remove_signing_tag: { Args: { p_post_id: string }; Returns: Json }
      report_user: {
        Args: {
          p_category?: string
          p_content_id?: string
          p_content_type?: string
          p_reason: string
          p_target_id: string
        }
        Returns: string
      }
      request_reference: {
        Args: {
          p_reference_id: string
          p_relationship_type: string
          p_request_note?: string
        }
        Returns: {
          accepted_at: string | null
          created_at: string
          endorsement_text: string | null
          id: string
          reference_id: string
          relationship_type: string
          request_note: string | null
          requester_id: string
          responded_at: string | null
          revoked_at: string | null
          revoked_by: string | null
          status: Database["public"]["Enums"]["profile_reference_status"]
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "profile_references"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      resolve_world_club_by_name: {
        Args: { p_country_id?: number; p_name: string }
        Returns: string
      }
      respond_reference: {
        Args: {
          p_accept: boolean
          p_endorsement?: string
          p_reference_id: string
        }
        Returns: {
          accepted_at: string | null
          created_at: string
          endorsement_text: string | null
          id: string
          reference_id: string
          relationship_type: string
          request_note: string | null
          requester_id: string
          responded_at: string | null
          revoked_at: string | null
          revoked_by: string | null
          status: Database["public"]["Enums"]["profile_reference_status"]
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "profile_references"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      respond_to_ambassador_request: {
        Args: { p_accept: boolean; p_brand_ambassador_id: string }
        Returns: Json
      }
      respond_to_club_invite: {
        Args: { p_accept: boolean; p_club_member_id: string }
        Returns: Json
      }
      revoke_club_invite_link: { Args: never; Returns: Json }
      run_opportunity_freshness: { Args: { p_now?: string }; Returns: Json }
      role_organisation: {
        Args: { p_opportunity_id: string }
        Returns: {
          name: string
          world_club_id: string
        }[]
      }
      search_clubs_for_transfer: {
        Args: { p_limit?: number; p_query: string }
        Returns: Json
      }
      search_content: {
        Args: {
          p_limit?: number
          p_offset?: number
          p_query: string
          p_type?: string
        }
        Returns: Json
      }
      search_people_for_signing: {
        Args: { p_limit?: number; p_query: string }
        Returns: {
          avatar_url: string
          base_location: string
          current_club: string
          full_name: string
          id: string
          position: string
          role: string
        }[]
      }
      search_world_clubs: {
        Args: { p_country_id?: number; p_limit?: number; p_query: string }
        Returns: {
          avatar_url: string
          club_name: string
          club_name_normalized: string
          country_code: string
          country_id: number
          country_name: string
          flag_emoji: string
          id: string
          is_claimed: boolean
          men_league_id: number
          men_league_name: string
          men_league_tier: number
          province_id: number
          province_name: string
          province_slug: string
          women_league_id: number
          women_league_name: string
          women_league_tier: number
        }[]
      }
      send_profile_view_notifications: {
        Args: { p_batch?: number; p_min_views?: number }
        Returns: number
      }
      set_active_recruiting_context: {
        Args: { p_id: string }
        Returns: {
          availability_required: boolean
          compensation_required: boolean
          competition_id: number | null
          created_at: string
          eu_required: boolean
          id: string
          is_active: boolean
          label: string | null
          level_required: boolean
          location_required: boolean
          opportunity_id: string | null
          owner_id: string
          position_required: boolean
          region: string | null
          specialists_required: boolean
          target_category: string | null
          target_compensation: string | null
          target_level: string | null
          target_location_country: string | null
          target_position: string | null
          target_problem: string | null
          target_role: string | null
          target_specialists: string[]
          target_start_date: string | null
          type: string
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "recruiting_context"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      set_feed_item_comments_enabled: {
        Args: { p_enabled: boolean; p_feed_item_id: string }
        Returns: Json
      }
      set_open_to_play: {
        Args: { p_available_from?: string; p_duration?: string; p_open: boolean }
        Returns: Json
      }
      set_post_comments_enabled: {
        Args: { p_enabled: boolean; p_post_id: string }
        Returns: Json
      }
      set_profile_comment_status: {
        Args: {
          p_comment_id: string
          p_status: Database["public"]["Enums"]["comment_status"]
        }
        Returns: {
          author_profile_id: string
          content: string
          created_at: string
          id: string
          profile_id: string
          rating: Database["public"]["Enums"]["comment_rating"] | null
          status: Database["public"]["Enums"]["comment_status"]
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "profile_comments"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      should_show_app_rating_prompt: { Args: never; Returns: Json }
      show_limit: { Args: never; Returns: number }
      show_trgm: { Args: { "": string }; Returns: string[] }
      similar_open_opportunities: {
        Args: { p_applicant: string; p_exclude?: string[]; p_limit?: number }
        Returns: {
          gender: string
          location_city: string
          location_country: string
          opportunity_id: string
          opportunity_type: string
          position_text: string
          publisher_name: string
          title: string
        }[]
      }
      snapshot_product_health_score: { Args: never; Returns: undefined }
      snapshot_publisher_responsiveness: { Args: never; Returns: undefined }
      staging_reset_onboarding: { Args: never; Returns: undefined }
      submit_app_rating: {
        Args: {
          p_app_version?: string
          p_build_number?: string
          p_environment?: string
          p_feedback_text?: string
          p_platform?: string
          p_rating_value: number
          p_trigger_reason?: string
        }
        Returns: Json
      }
      submit_user_feedback: {
        Args: {
          p_app_version?: string
          p_body: string
          p_category: string
          p_environment?: string
          p_is_urgent?: boolean
          p_route?: string
          p_route_raw?: string
          p_sentry_replay_url?: string
          p_user_agent?: string
          p_viewport?: string
        }
        Returns: string
      }
      toggle_congrats: {
        Args: { p_target_id: string; p_target_type: string }
        Returns: Json
      }
      toggle_post_like: { Args: { p_post_id: string }; Returns: Json }
      touch_profile_activity: { Args: never; Returns: undefined }
      track_event: {
        Args: {
          p_entity_id?: string
          p_entity_type?: string
          p_error_code?: string
          p_error_message?: string
          p_event_name: string
          p_properties?: Json
        }
        Returns: string
      }
      track_user_device: {
        Args: {
          p_app_version?: string
          p_is_pwa?: boolean
          p_platform: string
          p_surface?: string
          p_user_agent?: string
        }
        Returns: undefined
      }
      try_parse_years_component: {
        Args: { component: string; years: string }
        Returns: string
      }
      unblock_user: { Args: { p_blocked_id: string }; Returns: undefined }
      unfollow_brand: { Args: { p_brand_id: string }; Returns: Json }
      unfreeze_adults: { Args: never; Returns: number }
      update_brand: {
        Args: {
          p_bio?: string
          p_category?: string
          p_country_id?: number
          p_cover_url?: string
          p_instagram_url?: string
          p_logo_url?: string
          p_name?: string
          p_open_to_partners?: boolean
          p_website_url?: string
        }
        Returns: Json
      }
      update_brand_post: {
        Args: { p_content?: string; p_image_url?: string; p_post_id: string }
        Returns: Json
      }
      update_brand_product: {
        Args: {
          p_description?: string
          p_external_url?: string
          p_images?: Json
          p_name?: string
          p_product_id: string
        }
        Returns: Json
      }
      update_user_post: {
        Args: { p_content: string; p_images?: Json; p_post_id: string }
        Returns: Json
      }
      user_in_conversation: {
        Args: { p_conversation_id: string; p_user_id: string }
        Returns: boolean
      }
      validate_social_links: { Args: { links: Json }; Returns: boolean }
      video_posts_enabled: { Args: never; Returns: boolean }
      viewer_can_view_open_opportunity: {
        Args: { p_club_id: string }
        Returns: boolean
      }
      withdraw_reference: {
        Args: { p_reference_id: string }
        Returns: {
          accepted_at: string | null
          created_at: string
          endorsement_text: string | null
          id: string
          reference_id: string
          relationship_type: string
          request_note: string | null
          requester_id: string
          responded_at: string | null
          revoked_at: string | null
          revoked_by: string | null
          status: Database["public"]["Enums"]["profile_reference_status"]
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "profile_references"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      work_permit_status: {
        Args: { p_expires_on: string; p_today?: string; p_valid_from: string }
        Returns: string
      }
    }
    Enums: {
      application_status:
        | "pending"
        | "shortlisted"
        | "maybe"
        | "rejected"
        | "no_response"
        | "withdrawn"
        | "offered"
        | "accepted"
        | "signed_pending_confirmation"
        | "signed"
        | "offer_declined"
        | "filled"
      comment_rating: "positive" | "neutral" | "negative"
      comment_status: "visible" | "hidden" | "reported" | "deleted"
      friendship_status:
        | "pending"
        | "accepted"
        | "rejected"
        | "cancelled"
        | "blocked"
      journey_entry_type:
        | "club"
        | "national_team"
        | "achievement"
        | "tournament"
        | "milestone"
        | "academy"
        | "other"
      opportunity_gender: "Men" | "Women" | "Girls" | "Boys" | "Mixed"
      opportunity_position:
        | "goalkeeper"
        | "defender"
        | "midfielder"
        | "forward"
        | "head_coach"
        | "assistant_coach"
        | "youth_coach"
        | "goalkeeper_coach"
        | "strength_conditioning"
        | "performance_analyst"
        | "sports_scientist"
        | "other_coach"
      opportunity_priority: "low" | "medium" | "high"
      opportunity_status: "draft" | "open" | "closed"
      opportunity_type: "player" | "coach"
      profile_notification_kind:
        | "friend_request_received"
        | "profile_comment_created"
        | "reference_request_received"
        | "reference_request_accepted"
        | "friend_request_accepted"
        | "reference_updated"
        | "profile_comment_reply"
        | "profile_comment_like"
        | "message_received"
        | "conversation_started"
        | "vacancy_application_received"
        | "vacancy_application_status"
        | "profile_completed"
        | "account_verified"
        | "system_announcement"
        | "reference_request_rejected"
        | "opportunity_published"
        | "ambassador_request_received"
        | "ambassador_request_accepted"
        | "profile_viewed"
        | "user_post_comment_received"
        | "club_invitation_received"
        | "club_invitation_accepted"
        | "applications_expired"
        | "recruiting_update"
        | "applicants_closing_soon"
        | "applicant_last_call"
        | "opportunity_still_open_prompt"
        | "opportunity_still_open_last_call"
        | "opportunity_closed_unconfirmed"
        | "signing_tagged"
        | "content_removed"
        | "brand_offer_approved"
        | "brand_offer_not_approved"
        | "feed_item_comment_received"
        | "congrats_received"
      profile_reference_status: "pending" | "accepted" | "declined" | "revoked"
      question_category:
        | "trials_club_selection"
        | "visas_moving_abroad"
        | "scholarships_universities"
        | "highlights_visibility"
        | "training_performance"
        | "coaching_development"
        | "lifestyle_adaptation"
        | "other"
      umpire_journey_entry_type:
        | "appointment"
        | "milestone"
        | "certification"
        | "panel"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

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
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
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
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      application_status: [
        "pending",
        "shortlisted",
        "maybe",
        "rejected",
        "no_response",
        "withdrawn",
        "offered",
        "accepted",
        "signed_pending_confirmation",
        "signed",
        "offer_declined",
        "filled",
      ],
      comment_rating: ["positive", "neutral", "negative"],
      comment_status: ["visible", "hidden", "reported", "deleted"],
      friendship_status: [
        "pending",
        "accepted",
        "rejected",
        "cancelled",
        "blocked",
      ],
      journey_entry_type: [
        "club",
        "national_team",
        "achievement",
        "tournament",
        "milestone",
        "academy",
        "other",
      ],
      opportunity_gender: ["Men", "Women", "Girls", "Boys", "Mixed"],
      opportunity_position: [
        "goalkeeper",
        "defender",
        "midfielder",
        "forward",
        "head_coach",
        "assistant_coach",
        "youth_coach",
        "goalkeeper_coach",
        "strength_conditioning",
        "performance_analyst",
        "sports_scientist",
        "other_coach",
      ],
      opportunity_priority: ["low", "medium", "high"],
      opportunity_status: ["draft", "open", "closed"],
      opportunity_type: ["player", "coach"],
      profile_notification_kind: [
        "friend_request_received",
        "profile_comment_created",
        "reference_request_received",
        "reference_request_accepted",
        "friend_request_accepted",
        "reference_updated",
        "profile_comment_reply",
        "profile_comment_like",
        "message_received",
        "conversation_started",
        "vacancy_application_received",
        "vacancy_application_status",
        "profile_completed",
        "account_verified",
        "system_announcement",
        "reference_request_rejected",
        "opportunity_published",
        "ambassador_request_received",
        "ambassador_request_accepted",
        "profile_viewed",
        "user_post_comment_received",
        "club_invitation_received",
        "club_invitation_accepted",
        "applications_expired",
        "recruiting_update",
        "applicants_closing_soon",
        "applicant_last_call",
        "opportunity_still_open_prompt",
        "opportunity_still_open_last_call",
        "opportunity_closed_unconfirmed",
        "signing_tagged",
        "content_removed",
        "brand_offer_approved",
        "brand_offer_not_approved",
        "feed_item_comment_received",
        "congrats_received",
      ],
      profile_reference_status: ["pending", "accepted", "declined", "revoked"],
      question_category: [
        "trials_club_selection",
        "visas_moving_abroad",
        "scholarships_universities",
        "highlights_visibility",
        "training_performance",
        "coaching_development",
        "lifestyle_adaptation",
        "other",
      ],
      umpire_journey_entry_type: [
        "appointment",
        "milestone",
        "certification",
        "panel",
      ],
    },
  },
} as const
