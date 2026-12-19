import { useState } from "react";
import { type Look, remember, steady } from "../shared/count.ts";
import { saveCount } from "./api.ts";
import { CameraPanel } from "./CameraPanel.tsx";
import { Langs, useLang } from "./Langs.tsx";
import { loadPlace, loadProducts, roomCode, savePlace } from "./storage.ts";
import { useCamera } from "./useCamera.ts";

/** Measures in a real shop how often the count is right. */
export function TestPage() {
  const { t, lang, setLang } = useLang();
  const [room] = useState(roomCode);
  const [place, setPlace] = useState(loadPlace);
  const [check, setCheck] = useState(Date.now);
  const [recent, setRecent] = useState<Look[]>([]);
  const [saved, setSaved] = useState({ right: 0, all: 0 });

  const camera = useCamera(room, loadProducts(lang), check, {
    look: (look) => look.check >= check && setRecent((before) => remember(before, look)),
    tick: (isOn) => !isOn && setRecent((before) => (before.length ? [] : before)),
  });
  const count = steady(recent, (look) => look.total);

  function answer(wasRight: boolean) {
    saveCount({ id: crypto.randomUUID(), place, counted: count!, wasRight });
    setSaved(({ right, all }) => ({ right: right + Number(wasRight), all: all + 1 }));
    // Counts again from the beginning, so the same answer can't be saved twice.
    setRecent([]);
    setCheck(Date.now());
  }

  return (
    <main className="test">
      <header>
        <h1>{t.testTitle}</h1>
        <a href="/">{t.toRegister}</a>
        <Langs lang={lang} onChange={setLang} />
      </header>
      <section className="counter">
        <CameraPanel t={t} room={room} camera={camera} />
      </section>
      <section>
        <p className="big">
          <span>{t.onCounter}</span>
          <b>{count ?? "–"}</b>
        </p>
        <div className="answers">
          <button type="button" className="main" disabled={count === null} onClick={() => answer(true)}>
            {t.right}
          </button>
          <button type="button" className="main wrong" disabled={count === null} onClick={() => answer(false)}>
            {t.wrong}
          </button>
        </div>
        <label>
          <span>{t.place}</span>
          <input
            value={place}
            maxLength={80}
            onChange={({ target }) => {
              setPlace(target.value);
              savePlace(target.value);
            }}
          />
        </label>
        {saved.all > 0 && <p role="status">{t.savedCount(saved.right, saved.all)}</p>}
      </section>
    </main>
  );
}
