import { createServiceClient } from "@/lib/supabase/server";

interface Props {
  params: Promise<{ token: string }>;
}

export default async function ReadPage({ params }: Props) {
  const { token } = await params;

  // Validate: token must be a UUID
  const uuidRegex =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuidRegex.test(token)) {
    return <InvalidToken />;
  }

  const supabase = await createServiceClient();

  const { data: reading } = await supabase
    .from("readings")
    .select(
      "id, status, token_expires_at, value, meters(meter_number, type, unit_id, units(label, properties(name, address)))"
    )
    .eq("token", token)
    .single();

  if (!reading) return <InvalidToken />;

  const isExpired = new Date(reading.token_expires_at) < new Date();
  const isSubmitted = reading.status === "submitted";

  if (isExpired || isSubmitted) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
        <div className="max-w-sm w-full text-center space-y-4">
          <div className="text-5xl">{isSubmitted ? "✅" : "⏰"}</div>
          <h1 className="text-xl font-semibold text-gray-900">
            {isSubmitted ? "Already submitted" : "Link expired"}
          </h1>
          <p className="text-gray-500 text-sm">
            {isSubmitted
              ? "This meter reading has already been submitted. Thank you!"
              : "This reading link is no longer valid. Please contact your property manager for a new link."}
          </p>
        </div>
      </div>
    );
  }

  const meter = reading.meters as {
    meter_number: string;
    type: string;
    unit_id: string | null;
    units: {
      label: string;
      properties: { name: string; address: string };
    } | null;
  } | null;

  const property = meter?.units?.properties;
  const unit = meter?.units;

  return (
    <div className="min-h-screen bg-gray-50 px-4 py-8">
      <div className="max-w-sm mx-auto space-y-6">
        <div className="text-center">
          <h1 className="text-2xl font-bold text-gray-900">Meter Reading</h1>
          {property && (
            <p className="text-gray-500 text-sm mt-1">
              {property.name} — {property.address}
            </p>
          )}
        </div>

        <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-3">
            <span className="bg-blue-100 text-blue-700 text-xs font-medium uppercase px-2 py-1 rounded">
              {meter?.type}
            </span>
            {unit && (
              <span className="text-sm text-gray-600">Unit: {unit.label}</span>
            )}
          </div>
          <div>
            <p className="text-xs text-gray-500">Meter number</p>
            <p className="font-mono text-lg font-semibold text-gray-900">
              {meter?.meter_number}
            </p>
          </div>
        </div>

        {/* Phase 2 will add camera capture here */}
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-5 text-center space-y-2">
          <p className="text-sm font-medium text-amber-800">
            Camera capture coming in Phase 2
          </p>
          <p className="text-xs text-amber-600">
            For now, this page confirms your token is valid and shows the
            correct meter. OCR photo submission will be added next.
          </p>
        </div>

        <div className="text-center text-xs text-gray-400">
          Link valid until{" "}
          {new Date(reading.token_expires_at).toLocaleDateString("de-DE")}
        </div>
      </div>
    </div>
  );
}

function InvalidToken() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <div className="max-w-sm w-full text-center space-y-4">
        <div className="text-5xl">🔗</div>
        <h1 className="text-xl font-semibold text-gray-900">
          Link no longer valid
        </h1>
        <p className="text-gray-500 text-sm">
          This reading link is invalid or has expired. Please contact your
          property manager for a new link.
        </p>
      </div>
    </div>
  );
}
