import { useEffect, useRef, useState } from "react";
import type { Problem } from "../shared/api.ts";
import { addLook, type Item, isPackageClosed, isTicked, type Memory, setByHand } from "../shared/decide.ts";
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
  const finish = useRef(() => {});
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
    let stop = async () => {};
    let answers = 0;
    let totalMs = 0;

    function close() {
      closed = true;
      stream?.getTracks().forEach((track) => track.stop());
    }

    let finishing = false;
    finish.current = async () => {
      if (finishing) return;
      finishing = true;
      setStatus("checking");
      await stop();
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
            update((m) => addLook(m, look));
            if (isPackageClosed(latest.current)) finish.current();
          },
          problem: setProblem,
          blind: () => update((m) => ({ ...m, blind: true })),
        });
      } catch (error) {
        if (!closed) setStatus((error as Error).name === "NotAllowedError" ? "denied" : "noCamera");
      }
    })();

    return () => {
      close();
      void stop();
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

  return (
    <main className="camera">
      <video ref={video} playsInline muted autoPlay />

      <div className={`status ${problem ? "bad" : status}`} role="status">
        <b>{status === "watching" ? (problem ? `${t.notWatching}: ${t.problems[problem]}` : t.watching) : t[status]}</b>
        {status === "watching" && !problem && <span>{memory.opened ? t.packAndClose : t.showPackage}</span>}
      </div>

      <section className="receipt">
        <ul>
          {items.map((item, i) => {
            const ticked = isTicked(memory, i);
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: the order can't change here
              <li key={i}>
                <button type="button" aria-pressed={ticked} onClick={() => update((m) => setByHand(m, i, !ticked))}>
                  <Tick on={ticked} />
                  <span className="name">{item.name}</span>
                  {item.qty > 1 && <span className="count">{t.of(ticked ? item.qty : memory.best[i]!, item.qty)}</span>}
                </button>
              </li>
            );
          })}
        </ul>
        <p>{t.tapHint}</p>
        <button type="button" className="main" disabled={status !== "watching"} onClick={() => finish.current()}>
          {t.closeCamera}
        </button>
      </section>
    </main>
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
