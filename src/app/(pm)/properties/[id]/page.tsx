import { createClient } from "@/lib/supabase/server";
import { notFound } from "next/navigation";
import Link from "next/link";
import AddUnitForm from "@/components/AddUnitForm";
import AddMeterForm from "@/components/AddMeterForm";
import StartRoundButton from "@/components/StartRoundButton";
import RoundsList from "@/components/RoundsList";

export default async function PropertyPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();

  const { data: property } = await supabase
    .from("properties")
    .select("id, name, address")
    .eq("id", id)
    .single();

  if (!property) notFound();

  const [{ data: units }, { data: rounds }] = await Promise.all([
    supabase
      .from("units")
      .select("id, label, size_m2, meters(id, type, meter_number, unit_id)")
      .eq("property_id", id)
      .order("label"),
    supabase
      .from("reading_rounds")
      .select(
        "id, created_at, status, readings(id, status, token, token_expires_at, meters(meter_number, type))"
      )
      .eq("property_id", id)
      .order("created_at", { ascending: false }),
  ]);

  // Shared (Allgemeinzähler) meters — attached to property, not a unit
  const { data: sharedMeters } = await supabase
    .from("meters")
    .select("id, type, meter_number")
    .eq("property_id", id)
    .is("unit_id", null);

  return (
    <div className="space-y-10">
      <div>
        <Link
          href="/dashboard"
          className="text-sm text-blue-600 hover:underline"
        >
          ← All properties
        </Link>
        <h1 className="text-2xl font-bold text-gray-900 mt-2">
          {property.name}
        </h1>
        <p className="text-gray-500">{property.address}</p>
      </div>

      {/* Units + their meters */}
      <section className="space-y-4">
        <h2 className="text-lg font-semibold text-gray-800">Units</h2>
        {units && units.length > 0 ? (
          <div className="space-y-3">
            {units.map((unit) => (
              <div
                key={unit.id}
                className="bg-white border border-gray-200 rounded-lg p-4 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <div>
                    <span className="font-medium text-gray-900">
                      {unit.label}
                    </span>
                    {unit.size_m2 && (
                      <span className="ml-2 text-sm text-gray-500">
                        {unit.size_m2} m²
                      </span>
                    )}
                  </div>
                </div>
                {unit.meters && unit.meters.length > 0 && (
                  <ul className="space-y-1">
                    {unit.meters.map((m) => (
                      <li key={m.id} className="text-sm text-gray-600 flex gap-2">
                        <span className="inline-block bg-gray-100 rounded px-2 py-0.5 uppercase text-xs font-medium text-gray-700">
                          {m.type}
                        </span>
                        <span className="font-mono">{m.meter_number}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <AddMeterForm unitId={unit.id} propertyId={id} />
              </div>
            ))}
          </div>
        ) : (
          <p className="text-gray-400 text-sm">No units yet.</p>
        )}
        <AddUnitForm propertyId={id} />
      </section>

      {/* Shared meters (Allgemeinzähler) */}
      <section className="space-y-4">
        <h2 className="text-lg font-semibold text-gray-800">
          Shared meters{" "}
          <span className="text-sm font-normal text-gray-500">
            (Allgemeinzähler)
          </span>
        </h2>
        {sharedMeters && sharedMeters.length > 0 ? (
          <ul className="space-y-1">
            {sharedMeters.map((m) => (
              <li
                key={m.id}
                className="text-sm text-gray-600 flex gap-2 bg-white border border-gray-200 rounded-lg px-4 py-2"
              >
                <span className="inline-block bg-gray-100 rounded px-2 py-0.5 uppercase text-xs font-medium text-gray-700">
                  {m.type}
                </span>
                <span className="font-mono">{m.meter_number}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-gray-400 text-sm">No shared meters yet.</p>
        )}
        <AddMeterForm propertyId={id} />
      </section>

      {/* Reading rounds */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-gray-800">
            Reading rounds
          </h2>
          <StartRoundButton propertyId={id} />
        </div>
        <RoundsList rounds={rounds ?? []} propertyId={id} />
      </section>
    </div>
  );
}
