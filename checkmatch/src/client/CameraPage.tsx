import { useEffect, useRef, useState } from "react";
import { ALIVE, type Problem, ROOM_CODE, type ToCamera } from "../shared/api.ts";
import { type Counter, counterOf, sureOf } from "../shared/count.ts";
import type { WatchError } from "./api.ts";
import { Boxes } from "./Boxes.tsx";
import { NO_BOXES } from "./boxes.ts";
import { Langs, useLang } from "./Langs.tsx";
import { connect } from "./socket.ts";
import type { Texts } from "./texts.ts";
import { hasLight, openCamera, turnLight, type Watching as Watch, watch } from "./watch.ts";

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
/** live: both screens show what the camera sees now. counting: "Done" was tapped. saved: the laptop has the count. */
type Step = "live" | "counting" | "saved";
/** Why "Done" brought no count. */
type Miss = Problem | keyof Texts["misses"];
const ALIVE_MS = 1000;
const MISS_MS = 4000;

/** The phone above the counter. It works like taking a photo: point it at the products, tap "Done", and put it down. */
function Watching({ t, room, onClose }: { t: Texts; room: string; onClose(): void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [status, setStatus] = useState<Status>("opening");
  const [isConnected, setConnected] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [step, setStep] = useState<Step>("live");
  const [miss, setMiss] = useState<Miss | null>(null);
  const [total, setTotal] = useState<number | null>(null);
  /** The picture from "Done". */
  const [still, setStill] = useState<string | null>(null);
  const [found, setFound] = useState(NO_BOXES);
  const [shift, setShift] = useState({ x: 0, y: 0 });
  /** The open camera, when it has a light that we can switch. */
  const [lightTrack, setLightTrack] = useState<MediaStreamTrack | null>(null);
  const actions = useRef({ done: async () => {}, again() {} });

  useEffect(() => {
    let closed = false;
    let stream: MediaStream | undefined;
    let watching: Watch | undefined;
    let register = { open: false, check: 0 };
    let boxes = NO_BOXES;
    let counter: Counter | null = null;
    const sendBoxes = () => socket.send({ type: "boxes", ...boxes });
    const sendCounter = () => socket.send({ type: "counted", check: register.check, counter });

    const socket = connect<ToCamera>(`/api/rooms/${room}/camera`, {
      message({ open, check }) {
        setConnected(open);
        // Until the laptop is back with its question, the last one stays.
        if (!open) return void (register = { ...register, open });
        const isOther = check !== register.check;
        register = { open, check };
        if (isOther) goLive();
        // Maybe the connection was broken, and the laptop doesn't have them.
        else if (counter) sendCounter();
        if (boxes.image) sendBoxes();
      },
      lost() {
        register = { ...register, open: false };
        setConnected(false);
      },
    });

    function goLive() {
      counter = null;
      setStep("live");
      setMiss(null);
      setTotal(null);
      setStill(null);
      watching?.release();
    }

    actions.current = {
      async done() {
        const held = watching?.hold();
        if (!held) return;
        const { check } = register;
        // Maybe the laptop still has a count from before this camera was opened.
        sendCounter();
        setStep("counting");
        setMiss(null);
        setStill(held.image);
        const answer = await held.look.then(
          (look) => counterOf(look) ?? (sureOf(look.total) === 0 ? "nothing" : "unclear"),
          (error: WatchError) => error.problem,
        );
        // Maybe the camera was closed, or the laptop already asks for the next count.
        if (closed || check !== register.check) return;
        if (typeof answer === "string") {
          goLive();
          return setMiss(answer);
        }
        counter = answer;
        setStep("saved");
        setTotal(answer.total);
        sendCounter();
      },
      again() {
        goLive();
        sendCounter();
      },
    };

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
        watching = watch(video.current!, track, room, {
          register: () => register,
          total: setTotal,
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
      watching?.stop();
      stopCamera();
      socket.close();
    };
  }, [room]);

  useEffect(() => {
    if (!miss) return;
    const timer = setTimeout(() => setMiss(null), MISS_MS);
    return () => clearTimeout(timer);
  }, [miss]);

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

  const wrong = miss ?? problem;
  const isGood = isConnected && !wrong;
  const says = { live: t.connected, counting: t.counting, saved: t.saved }[step];
  return (
    <main className={`camera ${status === "open" && !isGood ? "bad" : ""}`}>
      <div className="view">
        <video ref={video} muted playsInline />
        {still && <img src={`data:image/jpeg;base64,${still}`} alt={t.picture} />}
        <Boxes t={t} boxes={found.boxes} shift={shift} />
        <button type="button" className="close" aria-label={t.closeCamera} onClick={onClose}>
          <svg viewBox="0 0 24 24" width="24" height="24" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden="true">
            <path d="M5 5l14 14M19 5L5 19" />
          </svg>
        </button>
      </div>
      <section className="card">
        <p className="state" role="status">
          {status === "opening" ? t.opening : !isConnected ? t.openRegister : wrong ? ({ ...t.problems, ...t.misses })[wrong] : says}
        </p>
        <p className="seen">
          <span>{t.onCounter}</span>
          <b>{isGood && total !== null ? total : "–"}</b>
        </p>
        <div className="buttons">
          {lightTrack && <Light t={t} track={lightTrack} />}
          {step === "saved" ? (
            <button type="button" className="main" onClick={() => actions.current.again()}>
              {t.again}
            </button>
          ) : (
            <button type="button" className="main done" disabled={!isConnected || status !== "open" || step === "counting"} onClick={() => void actions.current.done()}>
              {t.done}
            </button>
          )}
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
