import { useState } from "react";
import { Langs, useLang } from "./Langs.tsx";
import { loadProducts, MAX_PRODUCTS, type ShopProduct, saveProducts } from "./storage.ts";

const PHOTO_SIDE = 200;

export function ProductsPage() {
  const { t, lang, setLang } = useLang();
  const [changed, setChanged] = useState<ShopProduct[] | null>(null);
  const products = changed ?? loadProducts(lang);

  function save(next: ShopProduct[]) {
    setChanged(next);
    // A product without a name can't be recognised, so it isn't saved yet.
    saveProducts(next.filter(({ name }) => name.trim()).map((product) => ({ ...product, name: product.name.trim(), looks: product.looks.trim() })));
  }
  const change = (id: string, part: Partial<ShopProduct>) => save(products.map((product) => (product.id === id ? { ...product, ...part } : product)));

  return (
    <main className="products">
      <header>
        <h1>{t.products}</h1>
        <a href="/">{t.toRegister}</a>
        <Langs lang={lang} onChange={setLang} />
      </header>
      <p>{t.looksHelp}</p>
      <ul>
        {products.map(({ id, name, price, looks, photo }) => (
          <li key={id}>
            <label className="photo">
              {photo ? <img src={photo} alt={t.photo} /> : <span>{t.photo}</span>}
              <input type="file" accept="image/*" aria-label={`${t.photo}: ${name}`} onChange={async ({ target }) => target.files?.[0] && change(id, { photo: await smallPhoto(target.files[0]) })} />
            </label>
            <label>
              <span>{t.name}</span>
              <input value={name} maxLength={40} onChange={({ target }) => change(id, { name: target.value })} />
            </label>
            <label className="price">
              <span>{t.price}</span>
              <input inputMode="numeric" value={price || ""} onChange={({ target }) => change(id, { price: Number(target.value.replace(/\D/g, "").slice(0, 8)) })} />
            </label>
            <label className="looks">
              <span>{t.looks}</span>
              <input value={looks} maxLength={80} onChange={({ target }) => change(id, { looks: target.value })} />
            </label>
            <button type="button" className="delete" disabled={products.length === 1} aria-label={`${t.delete}: ${name}`} onClick={() => save(products.filter((product) => product.id !== id))}>
              {t.delete}
            </button>
          </li>
        ))}
      </ul>
      <button type="button" className="add" disabled={products.length >= MAX_PRODUCTS} onClick={() => save([...products, { id: crypto.randomUUID(), name: "", price: 0, looks: "" }])}>
        {t.addProduct}
      </button>
    </main>
  );
}

/** Cuts a square from the middle and makes it small, so it fits into the storage of the browser. */
async function smallPhoto(file: File): Promise<string | undefined> {
  const picture = await createImageBitmap(file).catch(() => null);
  if (!picture) return undefined;
  const side = Math.min(picture.width, picture.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = PHOTO_SIDE;
  canvas.getContext("2d")!.drawImage(picture, (picture.width - side) / 2, (picture.height - side) / 2, side, side, 0, 0, PHOTO_SIDE, PHOTO_SIDE);
  picture.close();
  return canvas.toDataURL("image/jpeg", 0.7);
}
