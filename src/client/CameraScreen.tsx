import { type CSSProperties, useEffect, useRef, useState } from "react";
import type { Problem } from "../shared/api.ts";
import { addLook, type Item, isChecking, isPackageClosed, isTicked, isUrgent, type Memory, type Place, setByHand, toFind } from "../shared/decide.ts";
import { play } from "./sound.ts";
import { Tick } from "./Tick.tsx";
import type { Texts } from "./texts.ts";
import { openCamera, watch } from "./watch.ts";

interface Props {
  t: Texts;
  items: Item[];
  memory: Memory;
  onDone(memory: Memory, averageAnswerMs: number): void;
  onBack(): void;
}

type Status = "opening" | "watching" | "checking" | "denied" | "noCamera";

export function CameraScreen({ t, items, memory: before, onDone, onBack }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const finish = useRef((_wait: boolean) => {});
  const [memory, setMemory] = useState(before);
  const [status, setStatus] = useState<Status>("opening");
  const [problem, setProblem] = useState<Problem | null>(null);
  // Answers arrive outside React, so the newest memory is also kept here.
  const latest = useRef(before);

  function update(change: (memory: Memory) => Memory) {
    latest.current = change(latest.current);
    setMemory(latest.current);
  }

  // Runs once: the order can't change while the camera is open.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    let closed = false;
    let stream: MediaStream | undefined;
    let stop = async (_wait: boolean) => {};
    let answers = 0;
    let totalMs = 0;

    function close() {
      closed = true;
      stream?.getTracks().forEach((track) => track.stop());
    }

    let finishing = false;
    finish.current = async (wait) => {
      if (finishing) return;
      finishing = true;
      setStatus("checking");
      await stop(wait);
      if (closed) return;
      close();
      onDone(latest.current, answers ? Math.round(totalMs / answers) : 0);
    };

    (async () => {
      try {
        const opened = await openCamera(video.current!);
        stream = opened;
        if (closed) return close();
        setStatus("watching");
        stop = watch(video.current!, opened.getVideoTracks()[0]!, items, {
          look(look, ms) {
            answers++;
            totalMs += ms;
            const ticks = countTicks(latest.current);
            update((m) => addLook(m, look));
            if (isPackageClosed(latest.current)) finish.current(false);
            else if (countTicks(latest.current) > ticks) play("seen");
          },
          problem: setProblem,
          blind: () => update((m) => ({ ...m, blind: true })),
          isUrgent: () => isUrgent(latest.current),
          toFind: () => toFind(latest.current),
        });
      } catch (error) {
        if (!closed) setStatus((error as Error).name === "NotAllowedError" ? "denied" : "noCamera");
      }
    })();

    return () => {
      close();
      void stop(false);
    };
  }, []);

  useScreenOn();

  if (status === "denied" || status === "noCamera") {
    return (
      <main className="blocked">
        <h1>{t[status]}</h1>
        <ul>
          {t[`${status}Help`].map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <button type="button" className="main" onClick={onBack}>
          {t.back}
        </button>
      </main>
    );
  }

  const ticks = countTicks(memory);
  const all = ticks === items.length;
  const broken = status === "watching" && problem;
  const tone = broken ? "bad" : status === "checking" || items.some((_, i) => isChecking(memory, i)) ? "checking" : all ? "all" : status;
  const next = !memory.opened ? t.showPackage : all ? t.closePackage : t.packOrder;

  return (
    <main className={`camera ${tone}`}>
      <section className="view">
        <video ref={video} playsInline muted autoPlay />
        {items.map((item, i) => {
          const place = memory.place[i];
          // biome-ignore lint/suspicious/noArrayIndexKey: the order can't change here
          return place && <Label key={i} place={place} name={item.name} found={isTicked(memory, i)} checking={t.checking} />;
        })}
        <p className="next" role="status">
          {broken ? `${t.notWatching}: ${t.problems[broken]}` : status === "watching" ? next : t[status]}
        </p>
      </section>

      <section className="card">
        <header>
          <h1>{t.order}</h1>
          {status !== "opening" && <span className="chip">{tone === "bad" ? t.notWatching : tone === "checking" ? t.checking : t.watching}</span>}
          <b>
            {ticks}/{items.length}
          </b>
          <progress value={ticks} max={items.length} aria-label={t.of(ticks, items.length)} />
        </header>
        <ul>
          {items.map((item, i) => {
            const ticked = isTicked(memory, i);
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: the order can't change here
              <li key={i}>
                <button type="button" aria-pressed={ticked} onClick={() => update((m) => setByHand(m, i, !ticked))}>
                  <Tick state={ticked ? "on" : isChecking(memory, i) ? "checking" : ""} />
                  <span className="name">{item.name}</span>
                  {item.qty > 1 && (
                    <span className="count">
                      {ticked ? item.qty : memory.best[i]}/{item.qty}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
        <button type="button" className="main" disabled={status !== "watching"} onClick={() => finish.current(true)}>
          {t.closeCamera}
        </button>
      </section>
    </main>
  );
}

const countTicks = (memory: Memory) => memory.qty.filter((_, i) => isTicked(memory, i)).length;

/** Corners around the item on the picture. "Checking" at first, then its name, and then it goes away. */
function Label({ place: [x, y], name, found, checking }: { place: Place; name: string; found: boolean; checking: string }) {
  return (
    <div className={found ? "label found" : "label"} style={{ "--x": x, "--y": y } as CSSProperties} aria-hidden="true">
      <span>
        <Tick state={found ? "on" : "checking"} />
        {found ? name : checking}
      </span>
    </div>
  );
}

/** Keeps the screen on. The browser drops the lock when the page is hidden, so ask again after that. */
function useScreenOn() {
  useEffect(() => {
    let lock: WakeLockSentinel | undefined;
    let closed = false;
    async function ask() {
      if (document.visibilityState !== "visible") return;
      lock = await navigator.wakeLock?.request("screen").catch(() => undefined);
      if (closed) void lock?.release();
    }
    void ask();
    document.addEventListener("visibilitychange", ask);
    return () => {
      closed = true;
      document.removeEventListener("visibilitychange", ask);
      void lock?.release();
    };
  }, []);
}
