"use client";

import { useState } from "react";
import { uiText, type UiLanguage } from "@/lib/ui-language";

type RemovedRound = { id: number; title: string; property: string; removedAt: string; selection: string };
const deletionForm = "delete-removed-rounds";

export default function RemovedRounds({ rounds, language }: { rounds: RemovedRound[]; language: UiLanguage }) {
  const [picked, setPicked] = useState<Set<number>>(() => new Set());
  const t = uiText(language);
  const allPicked = picked.size === rounds.length;

  function toggle(id: number, checked: boolean) {
    setPicked((current) => {
      const next = new Set(current);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  return <>
    <div className="table"><table>
      <thead><tr>
        <th><label><span><input type="checkbox" checked={allPicked} ref={(input) => {
          if (input) input.indeterminate = picked.size > 0 && !allPicked;
        }} onChange={(event) => setPicked(event.target.checked ? new Set(rounds.map(({ id }) => id)) : new Set())} /> {t("Alle auswählen", "Select all")}</span></label></th>
        <th scope="col">{t("Runde / Objekt", "Round / Property")}</th>
        <th scope="col">{t("Entfernt am", "Removed on")}</th>
        <th scope="col">{t("Aktionen", "Actions")}</th>
      </tr></thead>
      <tbody>{rounds.map((round) => <tr key={round.id}>
        <td><input type="checkbox" name="removedRound" form={deletionForm} value={round.selection}
          aria-label={t(`${round.title} auswählen`, `Select ${round.title}`)}
          checked={picked.has(round.id)} onChange={(event) => toggle(round.id, event.target.checked)} /></td>
        <td>{round.title}<br /><small>{round.property}</small></td>
        <td>{round.removedAt}</td>
        <td><form action="/api/round-restore" method="post">
          <input type="hidden" name="round" value={round.id} />
          <button className="secondary">{t("Wiederherstellen", "Restore")}</button>
        </form></td>
      </tr>)}</tbody>
    </table></div>
    <p className="meta" aria-live="polite">{t(`${picked.size} von ${rounds.length} ausgewählt`, `${picked.size} of ${rounds.length} selected`)}</p>
    <form id={deletionForm} className="account-operation" action="/api/round-delete" method="post">
      {picked.size > 0 && <>
        <p>{t("Die ausgewählten Runden, ihre Meldungen und Ableselinks werden endgültig gelöscht. Vorher wird eine SQLite-Sicherung erstellt.", "The selected rounds, their submissions, and reading links will be permanently deleted. A SQLite backup is created first.")}</p>
        <label>{t("Zur Bestätigung LÖSCHEN eingeben", "Type DELETE to confirm")}
          <input name="confirmation" autoComplete="off" required />
        </label>
        <button className="danger">{t("Auswahl endgültig löschen", "Permanently delete selected")}</button>
      </>}
    </form>
  </>;
}
