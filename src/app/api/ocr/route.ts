import { NextResponse } from "next/server";

const GCV_ENDPOINT =
  "https://vision.googleapis.com/v1/images:annotate";

export async function POST(request: Request) {
  const apiKey = process.env.GOOGLE_CLOUD_VISION_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "OCR service not configured" },
      { status: 500 }
    );
  }

  let body: { imageBase64?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  if (!body.imageBase64) {
    return NextResponse.json({ error: "imageBase64 required" }, { status: 400 });
  }

  // Strip data URI prefix if present
  const base64 = body.imageBase64.replace(/^data:image\/[a-z]+;base64,/, "");

  const gcvResponse = await fetch(`${GCV_ENDPOINT}?key=${apiKey}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      requests: [
        {
          image: { content: base64 },
          features: [{ type: "TEXT_DETECTION", maxResults: 1 }],
        },
      ],
    }),
  });

  if (!gcvResponse.ok) {
    const err = await gcvResponse.text();
    console.error("GCV error:", err);
    return NextResponse.json(
      { error: "OCR request failed" },
      { status: 502 }
    );
  }

  const data = await gcvResponse.json();
  const fullText: string =
    data.responses?.[0]?.fullTextAnnotation?.text ?? "";

  // Extract the best candidate numeric value from the OCR text.
  // Meter readings are sequences of digits, optionally with one decimal point.
  // We prefer the longest numeric sequence found.
  const numericMatches = fullText.match(/\d[\d.,]*/g) ?? [];
  const cleaned = numericMatches
    .map((m) => m.replace(",", ".").replace(/\.(?=.*\.)/, "")) // normalise German comma decimals
    .filter((m) => /^\d+(\.\d+)?$/.test(m));

  const best = cleaned.sort((a, b) => b.length - a.length)[0] ?? null;

  return NextResponse.json({ value: best, rawText: fullText });
}
