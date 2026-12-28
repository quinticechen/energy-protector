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
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      ai_channels: {
        Row: {
          channel_id: string
          created_at: string
          is_ai: boolean
          label_slug: string
          needs_review: boolean
          viewer_id: string
        }
        Insert: {
          channel_id: string
          created_at?: string
          is_ai?: boolean
          label_slug?: string
          needs_review?: boolean
          viewer_id: string
        }
        Update: {
          channel_id?: string
          created_at?: string
          is_ai?: boolean
          label_slug?: string
          needs_review?: boolean
          viewer_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_channels_viewer_id_label_slug_fkey"
            columns: ["viewer_id", "label_slug"]
            isOneToOne: false
            referencedRelation: "excluded_labels"
            referencedColumns: ["viewer_id", "slug"]
          },
        ]
      }
      admins: {
        Row: {
          email: string
        }
        Insert: {
          email: string
        }
        Update: {
          email?: string
        }
        Relationships: []
      }
      daily_picks: {
        Row: {
          picked_on: string
          topic_slug: string | null
          video_id: string
          viewer_id: string
        }
        Insert: {
          picked_on: string
          topic_slug?: string | null
          video_id: string
          viewer_id: string
        }
        Update: {
          picked_on?: string
          topic_slug?: string | null
          video_id?: string
          viewer_id?: string
        }
        Relationships: []
      }
      excluded_labels: {
        Row: {
          description: string
          name: string
          slug: string
          sort: number
          viewer_id: string
        }
        Insert: {
          description?: string
          name: string
          slug: string
          sort?: number
          viewer_id: string
        }
        Update: {
          description?: string
          name?: string
          slug?: string
          sort?: number
          viewer_id?: string
        }
        Relationships: []
      }
      filter_settings: {
        Row: {
          blocked_keywords: string[]
          exclude_live: boolean
          min_duration_seconds: number
          updated_at: string
          viewer_id: string
        }
        Insert: {
          blocked_keywords?: string[]
          exclude_live?: boolean
          min_duration_seconds?: number
          updated_at?: string
          viewer_id: string
        }
        Update: {
          blocked_keywords?: string[]
          exclude_live?: boolean
          min_duration_seconds?: number
          updated_at?: string
          viewer_id?: string
        }
        Relationships: []
      }
      label_change_reasons: {
        Row: {
          channel_id: string
          created_at: string
          from_label: string | null
          id: number
          reason: string
          to_label: string | null
          viewer_id: string
        }
        Insert: {
          channel_id: string
          created_at?: string
          from_label?: string | null
          id?: never
          reason: string
          to_label?: string | null
          viewer_id: string
        }
        Update: {
          channel_id?: string
          created_at?: string
          from_label?: string | null
          id?: never
          reason?: string
          to_label?: string | null
          viewer_id?: string
        }
        Relationships: []
      }
      label_suggestions: {
        Row: {
          batch: string
          channel_id: string
          confidence: string
          created_at: string
          id: number
          label: string
          model: string
          reason: string
          viewer_id: string
        }
        Insert: {
          batch: string
          channel_id: string
          confidence: string
          created_at?: string
          id?: never
          label: string
          model: string
          reason: string
          viewer_id: string
        }
        Update: {
          batch?: string
          channel_id?: string
          confidence?: string
          created_at?: string
          id?: never
          label?: string
          model?: string
          reason?: string
          viewer_id?: string
        }
        Relationships: []
      }
      managed_playlists: {
        Row: {
          created_at: string
          key: string
          title: string
          youtube_playlist_id: string
          viewer_id: string
        }
        Insert: {
          created_at?: string
          key: string
          title: string
          youtube_playlist_id: string
          viewer_id: string
        }
        Update: {
          created_at?: string
          key?: string
          title?: string
          youtube_playlist_id?: string
          viewer_id?: string
        }
        Relationships: []
      }
      sources: {
        Row: {
          created_at: string
          enabled: boolean
          id: string
          kind: string
          needs_review: boolean
          origin: string
          refreshed_at: string
          subscribed: boolean
          thumbnail_url: string | null
          title: string
          topic_slug: string | null
          youtube_id: string
          viewer_id: string
        }
        Insert: {
          created_at?: string
          enabled?: boolean
          id?: string
          kind: string
          needs_review?: boolean
          origin?: string
          refreshed_at?: string
          subscribed?: boolean
          thumbnail_url?: string | null
          title: string
          topic_slug?: string | null
          youtube_id: string
          viewer_id: string
        }
        Update: {
          created_at?: string
          enabled?: boolean
          id?: string
          kind?: string
          needs_review?: boolean
          origin?: string
          refreshed_at?: string
          subscribed?: boolean
          thumbnail_url?: string | null
          title?: string
          topic_slug?: string | null
          youtube_id?: string
          viewer_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sources_viewer_id_topic_slug_fkey"
            columns: ["viewer_id", "topic_slug"]
            isOneToOne: false
            referencedRelation: "topics"
            referencedColumns: ["viewer_id", "slug"]
          },
        ]
      }
      sync_runs: {
        Row: {
          error: string | null
          finished_at: string | null
          id: number
          quota_used: number | null
          started_at: string
          status: string
          summary: Json | null
          trigger: string
          viewer_id: string
        }
        Insert: {
          error?: string | null
          finished_at?: string | null
          id?: never
          quota_used?: number | null
          started_at?: string
          status?: string
          summary?: Json | null
          trigger: string
          viewer_id: string
        }
        Update: {
          error?: string | null
          finished_at?: string | null
          id?: never
          quota_used?: number | null
          started_at?: string
          status?: string
          summary?: Json | null
          trigger?: string
          viewer_id?: string
        }
        Relationships: []
      }
      topics: {
        Row: {
          allow_live_recordings: boolean
          allowed_keywords: string[]
          description: string
          extra_blocked_keywords: string[]
          min_duration_seconds: number | null
          name: string
          slug: string
          sort: number
          viewer_id: string
        }
        Insert: {
          allow_live_recordings?: boolean
          allowed_keywords?: string[]
          description?: string
          extra_blocked_keywords?: string[]
          min_duration_seconds?: number | null
          name: string
          slug: string
          sort?: number
          viewer_id: string
        }
        Update: {
          allow_live_recordings?: boolean
          allowed_keywords?: string[]
          description?: string
          extra_blocked_keywords?: string[]
          min_duration_seconds?: number | null
          name?: string
          slug?: string
          sort?: number
          viewer_id?: string
        }
        Relationships: []
      }
      videos: {
        Row: {
          duration_seconds: number | null
          fetched_at: string
          live_status: string
          published_at: string
          series_position: number | null
          source_id: string
          thumbnail_url: string | null
          title: string
          was_live: boolean
          youtube_id: string
        }
        Insert: {
          duration_seconds?: number | null
          fetched_at?: string
          live_status?: string
          published_at: string
          series_position?: number | null
          source_id: string
          thumbnail_url?: string | null
          title: string
          was_live?: boolean
          youtube_id: string
        }
        Update: {
          duration_seconds?: number | null
          fetched_at?: string
          live_status?: string
          published_at?: string
          series_position?: number | null
          source_id?: string
          thumbnail_url?: string | null
          title?: string
          was_live?: boolean
          youtube_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "videos_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "sources"
            referencedColumns: ["id"]
          },
        ]
      }
      watch_history: {
        Row: {
          channel_id: string | null
          channel_name: string | null
          imported_at: string
          title: string
          video_id: string
          watched_at: string
          viewer_id: string
        }
        Insert: {
          channel_id?: string | null
          channel_name?: string | null
          imported_at?: string
          title: string
          video_id: string
          watched_at: string
          viewer_id: string
        }
        Update: {
          channel_id?: string | null
          channel_name?: string | null
          imported_at?: string
          title?: string
          video_id?: string
          watched_at?: string
          viewer_id?: string
        }
        Relationships: []
      }
      ai_usage: {
        Row: {
          channels: number
          created_at: string
          email: string
          id: number
          input_tokens: number
          model: string
          output_tokens: number
          step: string
          viewer_id: string
        }
        Insert: never
        Update: never
        Relationships: []
      }
      viewer_managers: {
        Row: {
          created_at: string
          email: string
          role: string
          viewer_id: string
        }
        Insert: {
          created_at?: string
          email: string
          role?: string
          viewer_id: string
        }
        Update: {
          created_at?: string
          email?: string
          role?: string
          viewer_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "viewer_managers_viewer_id_fkey"
            columns: ["viewer_id"]
            isOneToOne: false
            referencedRelation: "viewers"
            referencedColumns: ["id"]
          },
        ]
      }
      viewers: {
        Row: {
          ai_monthly_limit: number
          created_at: string
          id: string
          name: string
          youtube_channel_id: string | null
          youtube_channel_title: string | null
          youtube_client: string
          youtube_denied_at: string | null
          youtube_linked_at: string | null
        }
        Insert: {
          created_at?: string
          id?: string
          name: string
          youtube_channel_id?: string | null
          youtube_channel_title?: string | null
          youtube_client?: string
          youtube_denied_at?: string | null
          youtube_linked_at?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          youtube_channel_id?: string | null
          youtube_channel_title?: string | null
          youtube_client?: string
          youtube_denied_at?: string | null
          youtube_linked_at?: string | null
        }
        Relationships: []
      }
    }
    Views: {
      daily_pick_details: {
        Row: {
          picked_on: string | null
          topic_slug: string | null
          video_id: string | null
          viewer_id: string | null
        }
        Relationships: []
      }
      latest_label_suggestions: {
        Row: {
          batch: string | null
          channel_id: string | null
          confidence: string | null
          created_at: string | null
          label: string | null
          model: string | null
          reason: string | null
          viewer_id: string | null
        }
        Relationships: []
      }
    }
    Functions: {
      get_cleanup_status: {
        Args: { p_viewer_id: string }
        Returns: {
          agreed_at: string | null
          allow_dislike: boolean
          allow_hide: boolean
          allow_unsubscribe: boolean
          disliked: number
          extension_checked: number | null
          extension_connected_at: string | null
          extension_hidden: number | null
          extension_reported_at: string | null
          extension_status: string | null
          hidden: number
          open_dislikes: number
          open_hides: number
          open_unsubscribes: number
          unsubscribed: number
        }[]
      }
      create_extension_token: { Args: { p_viewer_id: string }; Returns: string }
      stop_cleanup: { Args: { p_viewer_id: string }; Returns: undefined }
      get_history_overview: {
        Args: { p_viewer_id: string }
        Returns: { imported_at: string; newest: string; views: number }[]
      }
      get_watched_channels: { Args: { p_viewer_id: string }; Returns: Json }
      get_ai_allowance: {
        Args: { p_viewer_id: string }
        Returns: { month_start: string; monthly_limit: number; resets_at: string; unlimited: boolean; used: number }[]
      }
      create_youtube_invite: { Args: { p_viewer_id: string }; Returns: string }
      create_viewer: { Args: { p_copy_labels_from?: string; p_name: string }; Returns: string }
      delete_viewer: { Args: { p_viewer_id: string }; Returns: undefined }
      is_admin: { Args: never; Returns: boolean }
      set_channel_label: {
        Args: { p_channel_id: string; p_excluded_slug: string | null; p_title: string; p_topic_slug: string | null; p_viewer_id: string }
        Returns: undefined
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

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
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
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
