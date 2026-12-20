import { useEffect, useRef, useState } from "react";
import { ALIVE, type Problem, ROOM_CODE, type ToCamera } from "../shared/api.ts";
import { type Look, remember, steady } from "../shared/count.ts";
import { Boxes } from "./Boxes.tsx";
import { NO_BOXES } from "./boxes.ts";
import { Langs, useLang } from "./Langs.tsx";
import { connect } from "./socket.ts";
import type { Texts } from "./texts.ts";
import { hasLight, openCamera, turnLight, watch } from "./watch.ts";

export function CameraPage() {
  const { t, lang, setLang } = useLang();
  const [isOpen, setOpen] = useState(false);
  const room = new URLSearchParams(location.search).get("room") ?? "";
  if (isOpen) return <Watching t={t} room={room} onClose={() => setOpen(false)} />;

  const isRoom = ROOM_CODE.test(room);
  return (
    <main className="start">
      <header>
        <h1>CheckMatch</h1>
        <Langs lang={lang} onChange={setLang} />
      </header>
      <p>{isRoom ? t.privacy : t.noRoom}</p>
      {isRoom && (
        <button type="button" className="main" onClick={() => setOpen(true)}>
          {t.openCamera}
        </button>
      )}
    </main>
  );
}

type Status = "opening" | "open" | "denied" | "broken";
const ALIVE_MS = 1000;

/** The phone above the counter: shows the live picture and sends it to the laptop's room. */
function Watching({ t, room, onClose }: { t: Texts; room: string; onClose(): void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [status, setStatus] = useState<Status>("opening");
  const [isConnected, setConnected] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [recent, setRecent] = useState<Look[]>([]);
  const [found, setFound] = useState(NO_BOXES);
  const [shift, setShift] = useState({ x: 0, y: 0 });
  /** The open camera, when it has a light that we can switch. */
  const [lightTrack, setLightTrack] = useState<MediaStreamTrack | null>(null);

  useEffect(() => {
    let closed = false;
    let stream: MediaStream | undefined;
    let stop = () => {};
    let register = { open: false, check: 0 };
    let boxes = NO_BOXES;
    const sendBoxes = () => socket.send({ type: "boxes", ...boxes });

    const socket = connect<ToCamera>(`/api/rooms/${room}/camera`, {
      message({ open, check }) {
        register = { open, check };
        setConnected(open);
        if (!open) setRecent([]);
        // Maybe the laptop was just opened again and doesn't have them.
        else if (boxes.image) sendBoxes();
      },
      lost() {
        register = { open: false, check: 0 };
        setConnected(false);
      },
    });
    const isLive = () => stream?.getVideoTracks().some((track) => track.readyState === "live" && !track.muted) && document.visibilityState === "visible";
    const timer = setInterval(() => isLive() && socket.send(ALIVE), ALIVE_MS);
    const stopCamera = () => stream?.getTracks().forEach((track) => track.stop());

    (async () => {
      try {
        const opened = await openCamera(video.current!);
        stream = opened;
        if (closed) return stopCamera();
        const track = opened.getVideoTracks()[0]!;
        setStatus("open");
        if (hasLight(track)) setLightTrack(track);
        stop = watch(video.current!, track, room, {
          register: () => register,
          look: (look) => setRecent((before) => remember(before, look)),
          boxes: (next) => {
            boxes = next;
            setFound(next);
            sendBoxes();
          },
          moved: setShift,
          problem: setProblem,
        });
      } catch (error) {
        if (!closed) setStatus((error as Error).name === "NotAllowedError" ? "denied" : "broken");
      }
    })();

    return () => {
      closed = true;
      clearInterval(timer);
      stop();
      stopCamera();
      socket.close();
    };
  }, [room]);

  useScreenOn();

  if (status === "denied" || status === "broken") {
    return (
      <main className="blocked">
        <h1>{t[status]}</h1>
        <ul>
          {t[`${status}Help`].map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <button type="button" className="main" onClick={onClose}>
          {t.back}
        </button>
      </main>
    );
  }

  const count = steady(recent, (look) => look.total);
  const isGood = isConnected && !problem;
  return (
    <main className={`camera ${status === "open" && !isGood ? "bad" : ""}`}>
      <div className="view">
        <video ref={video} muted playsInline />
        <Boxes t={t} boxes={found.boxes} shift={shift} />
      </div>
      <section className="card">
        <p className="state" role="status">
          {status === "opening" ? t.opening : !isConnected ? t.openRegister : problem ? t.problems[problem] : t.connected}
        </p>
        <p className="seen">
          <span>{t.onCounter}</span>
          <b>{isGood && count !== null ? count : "–"}</b>
        </p>
        <div className="buttons">
          {lightTrack && <Light t={t} track={lightTrack} />}
          <button type="button" className="main" onClick={onClose}>
            {t.closeCamera}
          </button>
        </div>
      </section>
    </main>
  );
}

/** Switches the light of the phone. Closing the camera also turns it off. */
function Light({ t, track }: { t: Texts; track: MediaStreamTrack }) {
  const [isOn, setOn] = useState(false);
  // When the phone refuses, everything stays as it was.
  const turn = (on: boolean) => turnLight(track, on).then(() => setOn(on), () => {});

  useEffect(() => {
    if (!isOn) return;
    // In the background some phones turn it off and others don't. So we always do, and the button never shows something wrong.
    const off = () => void turn(false);
    document.addEventListener("visibilitychange", off);
    return () => document.removeEventListener("visibilitychange", off);
  });

  return (
    <button type="button" className="light" aria-pressed={isOn} onClick={() => turn(!isOn)}>
      <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true">
        <path d="M6 2h12v3H6zM6 6.5h12L15 11v11H9V11z" />
      </svg>
      {t.light}
    </button>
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
