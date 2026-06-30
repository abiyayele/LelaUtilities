"use client";

import { useState } from "react";

interface Reading {
  id: string;
  status: string;
  token: string;
  token_expires_at: string;
  meters: { meter_number: string; type: string } | null;
}

interface Round {
  id: string;
  created_at: string;
  status: string;
  readings: Reading[];
}

function copyToClipboard(text: string) {
  navigator.clipboard.writeText(text);
}

function tokenLink(token: string) {
  return `${window.location.origin}/read/${token}`;
}

export default function RoundsList({ rounds }: { rounds: Round[] }) {
  const [copiedToken, setCopiedToken] = useState<string | null>(null);

  if (rounds.length === 0) {
    return (
      <p className="text-gray-400 text-sm">
        No reading rounds yet — start one above.
      </p>
    );
  }

  function handleCopy(token: string) {
    copyToClipboard(tokenLink(token));
    setCopiedToken(token);
    setTimeout(() => setCopiedToken(null), 2000);
  }

  return (
    <div className="space-y-6">
      {rounds.map((round) => {
        const created = new Date(round.created_at).toLocaleDateString("de-DE", {
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
        });

        const submitted = round.readings.filter(
          (r) => r.status === "submitted"
        ).length;
        const total = round.readings.length;

        return (
          <div
            key={round.id}
            className="bg-white border border-gray-200 rounded-lg p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <div>
                <span className="font-medium text-gray-900">
                  Round — {created}
                </span>
                <span
                  className={`ml-3 text-xs px-2 py-0.5 rounded-full font-medium ${
                    round.status === "active"
                      ? "bg-yellow-100 text-yellow-700"
                      : "bg-green-100 text-green-700"
                  }`}
                >
                  {round.status}
                </span>
              </div>
              <span className="text-sm text-gray-500">
                {submitted}/{total} submitted
              </span>
            </div>

            <div className="space-y-2">
              {round.readings.map((r) => {
                const expired =
                  new Date(r.token_expires_at) < new Date() &&
                  r.status !== "submitted";
                const link = tokenLink(r.token);

                return (
                  <div
                    key={r.id}
                    className="flex items-center gap-3 text-sm border border-gray-100 rounded-lg px-3 py-2"
                  >
                    <span
                      className={`inline-block rounded px-2 py-0.5 uppercase text-xs font-medium ${
                        r.status === "submitted"
                          ? "bg-green-100 text-green-700"
                          : expired
                          ? "bg-red-100 text-red-600"
                          : "bg-gray-100 text-gray-600"
                      }`}
                    >
                      {r.status === "submitted"
                        ? "✓"
                        : expired
                        ? "expired"
                        : r.meters?.type ?? "—"}
                    </span>

                    <span className="font-mono text-gray-700 flex-1 truncate">
                      {r.meters?.meter_number ?? r.id}
                    </span>

                    {r.status !== "submitted" && (
                      <button
                        onClick={() => handleCopy(r.token)}
                        title="Copy reader link"
                        className="text-xs text-blue-600 hover:text-blue-800 whitespace-nowrap"
                      >
                        {copiedToken === r.token ? "Copied!" : "Copy link"}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
