import { useEffect, useState } from "react";
import type { Stats } from "../shared/api.ts";
import { stats } from "./api.ts";
import { loadLang } from "./storage.ts";
import { texts } from "./texts.ts";

export function StatsPage() {
  const t = texts[loadLang()];
  const [numbers, setNumbers] = useState<Stats | "failed" | null>(null);

  useEffect(() => {
    stats().then(setNumbers, () => setNumbers("failed"));
  }, []);

  return (
    <main className="stats">
      <h1>{t.statsTitle}</h1>
      {numbers === "failed" && <p>{t.statsFailed}</p>}
      {numbers && numbers !== "failed" && (
        <dl className="receipt">
          <dd>{numbers.orders}</dd>
          <dt>{t.statsOrders}</dt>
          <dd>{numbers.missing}</dd>
          <dt>{t.statsMissing}</dt>
          <dd>{numbers.answered ? `${Math.round((100 * numbers.right) / numbers.answered)}%` : "–"}</dd>
          <dt>{t.statsRight}</dt>
        </dl>
      )}
    </main>
  );
}
