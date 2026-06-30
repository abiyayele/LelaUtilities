import { createServiceClient } from "@/lib/supabase/server";
import MeterReadingFlow from "./MeterReadingFlow";

interface Props {
  params: Promise<{ token: string }>;
}

const uuidRegex =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function ReadPage({ params }: Props) {
  const { token } = await params;

  if (!uuidRegex.test(token)) return <InvalidToken />;

  const supabase = await createServiceClient();

  const { data: reading } = await supabase
    .from("readings")
    .select(
      "id, status, token_expires_at, meters(meter_number, type, units(label, properties(name, address)))"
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
    units: {
      label: string;
      properties: { name: string; address: string };
    } | null;
  } | null;

  return (
    <MeterReadingFlow
      token={token}
      meterNumber={meter?.meter_number ?? ""}
      meterType={meter?.type ?? ""}
      unitLabel={meter?.units?.label ?? null}
      propertyName={meter?.units?.properties?.name ?? null}
      propertyAddress={meter?.units?.properties?.address ?? null}
      tokenExpiresAt={reading.token_expires_at}
    />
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
