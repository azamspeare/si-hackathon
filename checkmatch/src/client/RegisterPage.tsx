import { useCallback, useRef, useState } from "react";
import type { Product } from "../shared/compare.ts";
import { type Event, inCart, isUnclear, type Notice, newSale, type Phase, type Sale, shownTotal, step } from "../shared/sale.ts";
import { saveSale } from "./api.ts";
import { CameraPanel } from "./CameraPanel.tsx";
import { Langs, useLang } from "./Langs.tsx";
import { allowSound, play } from "./sound.ts";
import { loadProducts, roomCode, type ShopProduct, team } from "./storage.ts";
import { digits, type Texts } from "./texts.ts";
import { useCamera } from "./useCamera.ts";

type Action = Event extends infer E ? (E extends Event ? Omit<E, "now"> : never) : never;

export function RegisterPage() {
  const { t, lang, setLang } = useLang();
  const products = loadProducts(lang);
  const [room] = useState(roomCode);
  const [sale, setSale] = useState<Sale>(() => newSale(Date.now()));
  // Pictures arrive outside React, so the newest sale is also kept here.
  const latest = useRef(sale);

  const act = useCallback(
    (action: Action) => {
      const before = latest.current;
      const after = step(before, { ...action, now: Date.now() } as Event, products);
      if (after === before) return;
      latest.current = after;
      setSale(after);
      if (after.phase.name !== before.phase.name) announce(after, products);
    },
    [products],
  );

  const camera = useCamera(room, products, sale.check, {
    look: (look) => act({ type: "look", look }),
    tick: (camera) => act({ type: "tick", camera }),
  });

  const { phase, cart } = sale;
  const sum = products.reduce((all, { id, price }) => all + price * (cart[id] ?? 0), 0);
  const entered = products.filter(({ id }) => cart[id]);
  const isPaid = phase.name === "paid";
  const problem = !camera.on ? t.noCamera : isUnclear(sale) ? t.unclear : null;
  const add = (id: string) => act({ type: "set", id, qty: (cart[id] ?? 0) + 1 });

  return (
    <main className="register" onPointerDown={allowSound}>
      <header>
        <h1>CheckMatch</h1>
        <a href="/products">{t.products}</a>
        <Langs lang={lang} onChange={setLang} />
      </header>

      <section className="shelf" aria-label={t.products}>
        {products.map((product) => (
          <button key={product.id} type="button" disabled={isPaid} onClick={() => add(product.id)}>
            <Face product={product} />
            <span className="name">{product.name}</span>
            <span className="price">{t.money(digits(product.price))}</span>
          </button>
        ))}
      </section>

      <section className="sale">
        <div className="receipt">
          {entered.length === 0 && <p>{t.emptyReceipt}</p>}
          <ul>
            {entered.map(({ id, name, price }) => (
              <li key={id}>
                <span className="name">{name}</span>
                <button type="button" aria-label={`${t.less}: ${name}`} disabled={isPaid} onClick={() => act({ type: "set", id, qty: cart[id]! - 1 })}>
                  −
                </button>
                <output>{cart[id]}</output>
                <button type="button" aria-label={`${t.more}: ${name}`} disabled={isPaid} onClick={() => add(id)}>
                  +
                </button>
                <span className="price">{digits(price * cart[id]!)}</span>
              </li>
            ))}
          </ul>
          <div className="total">
            <span>{t.total}</span>
            <b>{t.money(digits(sum))}</b>
          </div>
        </div>
        <button type="button" className="main" disabled={phase.name !== "entering" || !entered.length} onClick={() => act({ type: "pay", camera: camera.on })}>
          {phase.name === "checking" ? t.checking : t.pay}
        </button>
        <button type="button" className="quiet" onClick={() => act({ type: "new" })}>
          {t.newSale}
        </button>
      </section>

      <section className="counter">
        <CameraPanel t={t} room={room} camera={camera} />
        <dl>
          <div>
            <dt>{t.onCounter}</dt>
            <dd>{(camera.on ? shownTotal(sale) : null) ?? "–"}</dd>
          </div>
          <div>
            <dt>{t.inRegister}</dt>
            <dd>{inCart(sale)}</dd>
          </div>
        </dl>
        <p className={problem ? "guide unsure" : "guide"} role="status">
          {problem ?? guide(t, sale)}
        </p>
      </section>

      <footer>{t.demoRegister}</footer>

      <Message t={t} phase={phase} products={products} act={act} />
    </main>
  );
}

/** What comes next: the camera counts first, then the cashier enters the products, and "Pay" compares both. */
function guide(t: Texts, sale: Sale): string {
  if (sale.phase.name === "checking") return t.checking;
  if (sale.phase.name !== "entering") return "";
  const n = shownTotal(sale);
  if (n === null) return t.counting;
  if (n === 0) return t.putDown;
  return inCart(sale) ? t.thenPay : t.counted(n);
}

/** A big letter until there is a photo. */
const Face = ({ product: { photo, name } }: { product: ShopProduct }) =>
  photo ? <img src={photo} alt="" /> : <span className="letter" aria-hidden="true">{name.slice(0, 1).toUpperCase()}</span>;

/** The result over the top of the screen. It must be readable from 3 metres away. */
function Message({ t, phase, products, act }: { t: Texts; phase: Phase; products: Product[]; act(action: Action): void }) {
  if (phase.name === "paid") {
    return (
      <section className={`message ${phase.matched ? "green" : "grey"}`} role="status">
        <h2>{phase.matched ? t.matches : t.kept}</h2>
        <div className="actions">
          <button type="button" onClick={() => act({ type: "new" })}>
            {t.newSale}
          </button>
        </div>
      </section>
    );
  }
  if (phase.name !== "warning") return null;

  const nameOf = (id: string) => products.find((product) => product.id === id)?.name ?? "";
  return (
    <section className={`message ${phase.level}`} role="alert">
      {phase.notices.map((notice) => {
        const [title, help] = explain(t, notice, nameOf);
        return (
          <div key={title}>
            <h2>{title}</h2>
            {help && <p>{help}</p>}
          </div>
        );
      })}
      <div className="actions">
        {phase.notices.map((notice) =>
          notice.type === "over" || notice.type === "not_entered" ? (
            <button key={notice.id} type="button" className="fix" onClick={() => act({ type: "fix", notice })}>
              {notice.type === "over" ? t.remove(nameOf(notice.id)) : t.add(nameOf(notice.id))}
            </button>
          ) : null,
        )}
        <button type="button" onClick={() => act({ type: "again" })}>
          {t.again}
        </button>
        <button type="button" onClick={() => act({ type: "keep" })}>
          {t.keep}
        </button>
      </div>
    </section>
  );
}

function explain(t: Texts, notice: Notice, nameOf: (id: string) => string): [title: string, help?: string] {
  const names = (ids: string[]) => ids.map(nameOf).join(", ");
  switch (notice.type) {
    case "not_entered":
      return [t.notEntered(nameOf(notice.id) + (notice.n > 1 ? ` × ${notice.n}` : "")), t.shopLoses(t.money(digits(notice.money)))];
    case "over":
      return [t.over(nameOf(notice.id), notice.inRegister, notice.onCounter), t.paysTooMuch];
    case "unknown":
      return [t.unknown];
    case "mixed":
      return [t.mixed(names(notice.entered), names(notice.seen)), t.mixedHelp];
    case "gone":
      return [t.gone(notice.was, notice.now), t.goneHelp];
    case "unsure":
      return [t.unsure];
    case "not_recognised":
      return [t.notRecognised, t.notRecognisedHelp];
    case "no_answer":
      return [t.noAnswer, t.noAnswerHelp];
    case "no_camera":
      return [t.noCamera];
  }
}

/** The sound, and one saved row for each payment. */
function announce(sale: Sale, products: Product[]) {
  const { phase, cart } = sale;
  if (phase.name === "warning") play(phase.level);
  if (phase.name !== "paid") return;
  if (phase.matched) play("green");
  const bought = products.filter(({ id }) => cart[id]);
  saveSale({
    id: crypto.randomUUID(),
    team,
    products: bought.map(({ id, name }) => ({ name, qty: cart[id]! })),
    totalSum: bought.reduce((sum, { id, price }) => sum + price * cart[id]!, 0),
    result: sale.caught ?? "match",
    moneySaved: sale.moneySaved,
    answerToWarning: sale.answer,
  });
}
