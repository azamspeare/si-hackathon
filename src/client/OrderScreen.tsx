import { useState } from "react";
import type { Item } from "../shared/decide.ts";
import { acceptPrivacy, knowsPrivacy } from "./storage.ts";
import { type Lang, type Texts, texts } from "./texts.ts";

const MAX_QTY = 9;
const MAX_ITEMS = 20;

interface Props {
  t: Texts;
  lang: Lang;
  items: Item[];
  onLang(lang: Lang): void;
  onItems(items: Item[]): void;
  onOpen(items: Item[]): void;
}

export function OrderScreen({ t, lang, items, onLang, onItems, onOpen }: Props) {
  const [showPrivacy, setShowPrivacy] = useState(false);
  const order = items.map((item) => ({ ...item, name: item.name.trim(), looks: item.looks.trim() })).filter((item) => item.name);

  const change = (i: number, part: Partial<Item>) => onItems(items.with(i, { ...items[i]!, ...part }));
  const less = (i: number) => (items[i]!.qty > 1 ? change(i, { qty: items[i]!.qty - 1 }) : onItems(items.toSpliced(i, 1)));

  function open() {
    if (!showPrivacy && !knowsPrivacy()) return setShowPrivacy(true);
    acceptPrivacy();
    onOpen(order);
  }

  return (
    <main className="order">
      <header>
        <h1>Joyida</h1>
        <div className="langs">
          {(Object.keys(texts) as Lang[]).map((code) => (
            <button key={code} type="button" aria-pressed={code === lang} onClick={() => onLang(code)}>
              {code}
            </button>
          ))}
        </div>
      </header>

      <section className="receipt" aria-label={t.order}>
        <ul>
          {items.map((item, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: rows have no other identity and never move
            <li key={i}>
              <div className="fields">
                <input
                  className="name"
                  value={item.name}
                  placeholder={t.itemName}
                  aria-label={t.itemName}
                  maxLength={60}
                  autoFocus={!item.name}
                  onChange={(e) => change(i, { name: e.target.value })}
                />
                <input
                  value={item.looks}
                  placeholder={t.looks}
                  aria-label={`${t.looks}: ${item.name}`}
                  maxLength={120}
                  onChange={(e) => change(i, { looks: e.target.value })}
                />
              </div>
              <div className="qty">
                <button type="button" aria-label={`${item.qty > 1 ? t.less : t.remove}: ${item.name}`} onClick={() => less(i)}>
                  {item.qty > 1 ? "−" : <Bin />}
                </button>
                <output>{item.qty}</output>
                <button type="button" aria-label={`${t.more}: ${item.name}`} disabled={item.qty >= MAX_QTY} onClick={() => change(i, { qty: item.qty + 1 })}>
                  +
                </button>
              </div>
            </li>
          ))}
        </ul>
        <button type="button" className="add" disabled={items.length >= MAX_ITEMS} onClick={() => onItems([...items, { name: "", looks: "", qty: 1 }])}>
          + {t.addItem}
        </button>
      </section>

      <footer>
        {showPrivacy && <p role="alert">{t.privacy}</p>}
        <button type="button" className="main" disabled={!order.length} onClick={open}>
          {t.openCamera}
        </button>
      </footer>
    </main>
  );
}

const Bin = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5" />
  </svg>
);
