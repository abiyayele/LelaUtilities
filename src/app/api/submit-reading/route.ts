import { createServiceClient } from "@/lib/supabase/server";
import { NextResponse } from "next/server";

export async function POST(request: Request) {
  let body: {
    token?: string;
    value?: string;
    imageBase64?: string | null;
    imageMimeType?: string;
    lat?: number | null;
    lng?: number | null;
  };

  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const { token, value, imageBase64, imageMimeType, lat, lng } = body;

  if (!token || value === undefined || value === "") {
    return NextResponse.json(
      { error: "token and value are required" },
      { status: 400 }
    );
  }

  const uuidRegex =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuidRegex.test(token)) {
    return NextResponse.json({ error: "Invalid token" }, { status: 400 });
  }

  const supabase = await createServiceClient();

  // Fetch the reading — service role bypasses RLS
  const { data: reading, error: fetchError } = await supabase
    .from("readings")
    .select("id, status, token_expires_at")
    .eq("token", token)
    .single();

  if (fetchError || !reading) {
    return NextResponse.json({ error: "Reading not found" }, { status: 404 });
  }

  if (reading.status === "submitted") {
    return NextResponse.json(
      { error: "Already submitted" },
      { status: 409 }
    );
  }

  if (new Date(reading.token_expires_at) < new Date()) {
    return NextResponse.json({ error: "Token expired" }, { status: 410 });
  }

  // Upload photo if provided
  let photoUrl: string | null = null;
  if (imageBase64) {
    const base64Data = imageBase64.replace(/^data:image\/[a-z]+;base64,/, "");
    const buffer = Buffer.from(base64Data, "base64");
    const ext = (imageMimeType ?? "image/jpeg").split("/")[1] ?? "jpg";
    const path = `readings/${reading.id}.${ext}`;

    const { error: uploadError } = await supabase.storage
      .from("meter-photos")
      .upload(path, buffer, {
        contentType: imageMimeType ?? "image/jpeg",
        upsert: true,
      });

    if (!uploadError) {
      const { data: urlData } = supabase.storage
        .from("meter-photos")
        .getPublicUrl(path);
      photoUrl = urlData.publicUrl;
    } else {
      console.error("Photo upload error:", uploadError.message);
      // Non-fatal — continue without photo
    }
  }

  // Persist the reading
  const updatePayload: {
    value: number;
    status: "submitted";
    submitted_at: string;
    photo_url?: string;
  } = {
    value: parseFloat(value),
    status: "submitted",
    submitted_at: new Date().toISOString(),
  };
  if (photoUrl) updatePayload.photo_url = photoUrl;

  // Store geotag in submitted_at metadata — we'll add a geo column in a later phase
  // For now we log it; geotag is captured client-side and passed here for future use
  if (lat != null && lng != null) {
    console.log(`Reading ${reading.id} submitted at ${lat},${lng}`);
  }

  const { error: updateError } = await supabase
    .from("readings")
    .update(updatePayload)
    .eq("id", reading.id);

  if (updateError) {
    return NextResponse.json(
      { error: "Failed to save reading: " + updateError.message },
      { status: 500 }
    );
  }

  return NextResponse.json({ success: true });
}
