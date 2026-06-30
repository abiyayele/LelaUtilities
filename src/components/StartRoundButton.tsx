"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useRouter } from "next/navigation";

export default function StartRoundButton({
  propertyId,
}: {
  propertyId: string;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleStart() {
    setLoading(true);
    setError(null);

    const supabase = createClient();

    // 1. Get all meters for this property
    const { data: meters, error: metersError } = await supabase
      .from("meters")
      .select("id")
      .eq("property_id", propertyId);

    if (metersError || !meters || meters.length === 0) {
      setError(
        metersError?.message ??
          "No meters found. Add meters to this property first."
      );
      setLoading(false);
      return;
    }

    // 2. Create the reading round
    const { data: round, error: roundError } = await supabase
      .from("reading_rounds")
      .insert({ property_id: propertyId })
      .select("id")
      .single();

    if (roundError || !round) {
      setError(roundError?.message ?? "Failed to create round.");
      setLoading(false);
      return;
    }

    // 3. Create one reading (with auto-generated token) per meter
    const readingInserts = meters.map((m) => ({
      meter_id: m.id,
      round_id: round.id,
    }));

    const { error: readingsError } = await supabase
      .from("readings")
      .insert(readingInserts);

    if (readingsError) {
      setError(readingsError.message);
      setLoading(false);
      return;
    }

    router.refresh();
    setLoading(false);
  }

  return (
    <div>
      <button
        onClick={handleStart}
        disabled={loading}
        className="px-4 py-2 bg-green-600 text-white text-sm font-medium rounded-lg hover:bg-green-700 disabled:opacity-50 transition-colors"
      >
        {loading ? "Starting…" : "Start reading round"}
      </button>
      {error && <p className="text-xs text-red-600 mt-1">{error}</p>}
    </div>
  );
}
