import { useEffect, useState } from "react";
import type { OrderReport } from "../shared/api.ts";
import { decide, type Item, type Memory, newMemory, reopen } from "../shared/decide.ts";
import { report } from "./api.ts";
import { CameraScreen } from "./CameraScreen.tsx";
import { OrderScreen } from "./OrderScreen.tsx";
import { ResultScreen } from "./ResultScreen.tsx";
import { allowSound, play } from "./sound.ts";
import { loadItems, loadLang, saveItems, saveLang, team, visitor } from "./storage.ts";
import { type Lang, texts } from "./texts.ts";

type Screen = { name: "order" } | { name: "camera"; memory: Memory } | { name: "result"; memory: Memory; order: OrderReport };

export function App() {
  const [lang, setLang] = useState<Lang>(loadLang);
  // Until the first order, the example follows the language.
  const [saved, setSaved] = useState<Item[] | null>(loadItems);
  const [screen, setScreen] = useState<Screen>({ name: "order" });
  const t = texts[lang];
  const items = saved ?? t.example;

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  function openCamera(memory: Memory) {
    allowSound();
    setScreen({ name: "camera", memory });
  }

  function showResult(memory: Memory, averageAnswerMs: number) {
    const { result, states } = decide(memory);
    const order: OrderReport = {
      id: crypto.randomUUID(),
      visitor,
      team,
      items: items.map(({ name, qty }, i) => ({ name, qty, state: states[i]! })),
      result,
      wasRight: null,
      pictures: memory.pictures,
      averageAnswerMs,
    };
    play(result);
    report(order);
    setScreen({ name: "result", memory, order });
  }

  if (screen.name === "camera") {
    return <CameraScreen t={t} items={items} memory={screen.memory} onDone={showResult} onBack={() => setScreen({ name: "order" })} />;
  }
  if (screen.name === "result") {
    return (
      <ResultScreen
        t={t}
        items={items}
        memory={screen.memory}
        onAnswer={(wasRight) => report({ ...screen.order, wasRight })}
        onCameraAgain={(memory) => openCamera(reopen(memory))}
        onNewOrder={() => setScreen({ name: "order" })}
      />
    );
  }
  return (
    <OrderScreen
      t={t}
      lang={lang}
      items={items}
      onLang={(next) => {
        saveLang(next);
        setLang(next);
      }}
      onItems={(next) => {
        saveItems(next);
        setSaved(next);
      }}
      onOpen={(order) => {
        saveItems(order);
        setSaved(order);
        openCamera(newMemory(order));
      }}
    />
  );
}
