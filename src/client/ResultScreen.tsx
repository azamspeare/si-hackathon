import { useState } from "react";
import { decide, type Item, type Memory, type State, setByHand } from "../shared/decide.ts";
import { play } from "./sound.ts";
import { Tick } from "./Tick.tsx";
import type { Texts } from "./texts.ts";

interface Props {
  t: Texts;
  items: Item[];
  memory: Memory;
  onAnswer(wasRight: boolean): void;
  onCameraAgain(memory: Memory): void;
  onNewOrder(): void;
}

export function ResultScreen({ t, items, memory: before, onAnswer, onCameraAgain, onNewOrder }: Props) {
  const [memory, setMemory] = useState(before);
  const [answered, setAnswered] = useState(false);
  const { result, states } = decide(memory);

  function confirm(i: number) {
    const next = setByHand(memory, i, true);
    setMemory(next);
    if (decide(next).result === "good") play("good");
  }

  const list = (...wanted: State[]) => (
    <ul>
      {items.map(
        (item, i) =>
          wanted.includes(states[i]!) && (
            // biome-ignore lint/suspicious/noArrayIndexKey: the order can't change here
            <li key={i}>
              <button type="button" onClick={() => confirm(i)}>
                <Tick on={false} />
                <span>
                  {item.qty > 1 && `${item.qty} × `}
                  {item.name}
                  {states[i] === "outside" && <small>{t.outside}</small>}
                  {states[i] === "check" && item.qty > 1 && <small>{t.of(memory.best[i]!, item.qty)}</small>}
                </span>
              </button>
            </li>
          ),
      )}
    </ul>
  );

  return (
    <main className={`result ${result}`}>
      <div className="answer" role="alert">
        {result === "good" && <h1>{t.good}</h1>}
        {result === "unseen" && <h1>{t.unseen}</h1>}
        {result === "missing" && (
          <>
            <h1>{t.missing}</h1>
            {list("missing", "outside")}
          </>
        )}
        {(result === "check" || result === "missing") && states.includes("check") && (
          <>
            {result === "check" ? <h1>{t.check}</h1> : <h2>{t.check}</h2>}
            {list("check")}
          </>
        )}
        {(result === "check" || result === "missing") && <p>{t.tapWhenPacked}</p>}
      </div>

      <footer>
        {result !== "unseen" && (
          <div className="right">
            {answered ? (
              <span>{t.thanks}</span>
            ) : (
              <>
                <span>{t.wasRight}</span>
                {[true, false].map((answer) => (
                  <button
                    key={String(answer)}
                    type="button"
                    onClick={() => {
                      onAnswer(answer);
                      setAnswered(true);
                    }}
                  >
                    {answer ? t.yes : t.no}
                  </button>
                ))}
              </>
            )}
          </div>
        )}
        {result !== "good" && (
          <button type="button" className="main" onClick={() => onCameraAgain(memory)}>
            {t.cameraAgain}
          </button>
        )}
        <button type="button" className={result === "good" ? "main" : "quiet"} onClick={onNewOrder}>
          {t.newOrder}
        </button>
      </footer>
    </main>
  );
}
