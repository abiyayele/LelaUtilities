import { createClient } from "@/lib/supabase/server";
import Link from "next/link";
import AddPropertyForm from "@/components/AddPropertyForm";

export default async function DashboardPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: properties } = await supabase
    .from("properties")
    .select("id, name, address, created_at")
    .order("created_at", { ascending: false });

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Properties</h1>
        <p className="text-gray-500 mt-1">
          Manage the properties you oversee.
        </p>
      </div>

      <AddPropertyForm pmId={user!.id} />

      {properties && properties.length > 0 ? (
        <ul className="space-y-3">
          {properties.map((p) => (
            <li key={p.id}>
              <Link
                href={`/properties/${p.id}`}
                className="block bg-white border border-gray-200 rounded-lg px-5 py-4 hover:border-blue-400 hover:shadow-sm transition-all"
              >
                <div className="font-medium text-gray-900">{p.name}</div>
                <div className="text-sm text-gray-500 mt-0.5">{p.address}</div>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <div className="text-center py-16 text-gray-400">
          <div className="text-4xl mb-3">🏢</div>
          <p>No properties yet — add your first one above.</p>
        </div>
      )}
    </div>
  );
}
