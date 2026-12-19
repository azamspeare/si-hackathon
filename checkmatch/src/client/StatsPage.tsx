import { useEffect, useState } from "react";
import type { Stats } from "../shared/api.ts";
import { stats } from "./api.ts";
import { Langs, useLang } from "./Langs.tsx";
import { digits } from "./texts.ts";

export function StatsPage() {
  const { t, lang, setLang } = useLang();
  const [numbers, setNumbers] = useState<Stats | "failed" | null>(null);

  useEffect(() => {
    stats().then(setNumbers, () => setNumbers("failed"));
  }, []);

  return (
    <main className="stats">
      <header>
        <h1>{t.statsTitle}</h1>
        <Langs lang={lang} onChange={setLang} />
      </header>
      {numbers === "failed" && <p>{t.statsFailed}</p>}
      {numbers && numbers !== "failed" && (
        <dl className="receipt">
          <dd>{digits(numbers.sales)}</dd>
          <dt>{t.statsSales}</dt>
          <dd>{digits(numbers.caught)}</dd>
          <dt>{t.statsCaught}</dt>
          <dd>{t.money(digits(numbers.money))}</dd>
          <dt>{t.statsMoney}</dt>
          <dd>{numbers.counts ? `${Math.round((100 * numbers.right) / numbers.counts)}%` : "–"}</dd>
          <dt>{t.statsRight(numbers.right, numbers.counts)}</dt>
        </dl>
      )}
    </main>
  );
}
