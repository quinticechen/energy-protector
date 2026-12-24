import { useQuery } from "@tanstack/react-query";
import { useViewerId } from "@/hooks/useViewers";
import type { AiStep, AiUsageRow } from "@/lib/aiUsage";
import { fetchAll } from "@/lib/fetchAll";
import { supabase } from "@/lib/supabase";

export const AI_USAGE_KEY = "ai-usage";

export interface AiAllowance {
  limit: number;
  used: number;
  remaining: number;
  monthStart: string;
  resetsAt: string;
}

/** What this viewer may still use this month; one unit is one channel in one step. */
export function useAiAllowance() {
  const viewerId = useViewerId();
  return useQuery({
    queryKey: [AI_USAGE_KEY, "allowance", viewerId],
    queryFn: async (): Promise<AiAllowance> => {
      const { data, error } = await supabase.rpc("get_ai_allowance", { p_viewer_id: viewerId }).single();
      if (error) throw error;
      return {
        limit: data.monthly_limit,
        used: data.used,
        remaining: Math.max(0, data.monthly_limit - data.used),
        monthStart: data.month_start,
        resetsAt: data.resets_at,
      };
    },
  });
}

/** This month's requests, newest first. */
export function useAiUsage(monthStart: string | undefined) {
  const viewerId = useViewerId();
  return useQuery({
    queryKey: [AI_USAGE_KEY, "rows", viewerId, monthStart],
    enabled: monthStart !== undefined,
    queryFn: async (): Promise<AiUsageRow[]> => {
      const rows = await fetchAll((from, to) =>
        supabase
          .from("ai_usage")
          .select("id, created_at, email, step, channels")
          .eq("viewer_id", viewerId)
          .gte("created_at", monthStart ?? "")
          .order("created_at", { ascending: false })
          .order("id")
          .range(from, to),
      );
      return rows.map((row) => ({ createdAt: row.created_at, email: row.email, step: row.step as AiStep, channels: row.channels }));
    },
  });
}
