"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useRouter } from "next/navigation";
import type { MeterType } from "@/lib/types";

const METER_TYPES: { value: MeterType; label: string }[] = [
  { value: "strom", label: "Strom" },
  { value: "gas", label: "Gas" },
  { value: "wasser", label: "Wasser" },
  { value: "waerme", label: "Wärme" },
];

interface Props {
  propertyId: string;
  unitId?: string; // omit for Allgemeinzähler
}

export default function AddMeterForm({ propertyId, unitId }: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<MeterType>("strom");
  const [meterNumber, setMeterNumber] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);

    const supabase = createClient();
    const { error } = await supabase.from("meters").insert({
      property_id: propertyId,
      unit_id: unitId ?? null,
      type,
      meter_number: meterNumber,
    });

    if (error) {
      setError(error.message);
      setLoading(false);
    } else {
      setMeterNumber("");
      setType("strom");
      setOpen(false);
      router.refresh();
    }
  }

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="text-xs text-blue-600 hover:underline"
      >
        + Add meter{!unitId ? " (shared)" : ""}
      </button>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="bg-gray-50 border border-gray-200 rounded-lg p-3 space-y-2 mt-2"
    >
      <h3 className="text-xs font-semibold text-gray-700">
        New {unitId ? "meter" : "shared meter"}
      </h3>
      <div className="flex gap-2">
        <select
          value={type}
          onChange={(e) => setType(e.target.value as MeterType)}
          className="px-2 py-1.5 border border-gray-300 rounded text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
        >
          {METER_TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
        <input
          required
          value={meterNumber}
          onChange={(e) => setMeterNumber(e.target.value)}
          placeholder="Zählernummer"
          className="flex-1 px-2 py-1.5 border border-gray-300 rounded text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
      </div>
      {error && <p className="text-xs text-red-600">{error}</p>}
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={loading}
          className="px-3 py-1 bg-blue-600 text-white text-xs rounded hover:bg-blue-700 disabled:opacity-50"
        >
          {loading ? "Saving…" : "Add"}
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="px-3 py-1 text-xs text-gray-600 border border-gray-300 rounded hover:bg-gray-50"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
