import type { Problem } from "../shared/api.ts";
import type { Item } from "../shared/decide.ts";

/** All texts of the app are in this file. In Uzbek write o‘ and g‘ with ‘ (U+2018): our font doesn't have ʻ (U+02BB). */

export type Lang = "uz" | "ru" | "en";

const en = {
  order: "Order",
  itemName: "Item",
  looks: "What it looks like",
  addItem: "Add item",
  more: "One more",
  less: "One less",
  remove: "Remove",
  openCamera: "Open camera",
  privacy: "Point the camera at the food, not at people. We don't save the video and we don't record sound.",

  opening: "Opening the camera",
  watching: "Watching",
  notWatching: "Not watching",
  checking: "Checking",
  showPackage: "Show the open package",
  packAndClose: "Pack the order, then close the package",
  closeCamera: "Close camera",
  tapHint: "Tap an item to tick it by hand",
  of: (seen: number, qty: number) => `${seen} of ${qty}`,

  good: "Everything is good. You can deliver.",
  missing: "You missed this:",
  check: "Check by hand:",
  unseen: "I couldn't see the order. Open the camera again.",
  outside: "still on the table",
  tapWhenPacked: "Tap an item when it's in the package",
  cameraAgain: "Open camera again",
  newOrder: "New order",
  wasRight: "Was this right?",
  yes: "Yes",
  no: "No",
  thanks: "Thank you",

  back: "Back",
  denied: "The camera isn't allowed",
  deniedHelp: [
    "iPhone: tap the button next to the address, then Website Settings, then Camera: Allow.",
    "Android: tap the sign next to the address, then Permissions, then turn on Camera.",
    "Then open the camera again.",
  ],
  noCamera: "I can't open the camera",
  noCameraHelp: ["Close other apps that use the camera.", "Open this page in Safari or Chrome, not inside another app."],

  statsTitle: "Joyida in numbers",
  statsOrders: "orders checked",
  statsMissing: "had something missing",
  statsRight: "of answers say the result was right",
  statsFailed: "The numbers can't be loaded. Try again later.",

  problems: {
    offline: "no internet",
    busy: "too many requests to the AI",
    limit: "today's limit is used up",
    key: "the AI key doesn't work",
    location: "the AI is blocked in this location",
    ai: "the AI doesn't answer",
    camera: "the camera stopped",
  } satisfies Record<Problem, string> as Record<Problem, string>,

  example: [
    { name: "Burger", looks: "", qty: 1 },
    { name: "Fries", looks: "", qty: 1 },
    { name: "Cola", looks: "", qty: 1 },
    { name: "Sauce", looks: "small plastic cup with white sauce", qty: 1 },
  ] satisfies Item[] as Item[],
};

export type Texts = typeof en;

const uz: Texts = {
  order: "Buyurtma",
  itemName: "Taom",
  looks: "Ko‘rinishi qanday",
  addItem: "Taom qo‘shish",
  more: "Ko‘paytirish",
  less: "Kamaytirish",
  remove: "Olib tashlash",
  openCamera: "Kamerani ochish",
  privacy: "Kamerani odamlarga emas, ovqatga qarating. Videoni saqlamaymiz va ovoz yozmaymiz.",

  opening: "Kamera ochilmoqda",
  watching: "Kuzatyapman",
  notWatching: "Kuzatmayapman",
  checking: "Tekshiryapman",
  showPackage: "Ochiq paketni ko‘rsating",
  packAndClose: "Buyurtmani soling, keyin paketni yoping",
  closeCamera: "Kamerani yopish",
  tapHint: "Qo‘lda belgilash uchun taomni bosing",
  of: (seen, qty) => `${qty} tadan ${seen} ta`,

  good: "Hammasi joyida. Yetkazib bersangiz bo‘ladi.",
  missing: "Bular yetishmayapti:",
  check: "Qo‘lda tekshiring:",
  unseen: "Buyurtmani ko‘ra olmadim. Kamerani qayta oching.",
  outside: "hali stolda turibdi",
  tapWhenPacked: "Paketga solgach, taomni bosing",
  cameraAgain: "Kamerani qayta ochish",
  newOrder: "Yangi buyurtma",
  wasRight: "Natija to‘g‘rimi?",
  yes: "Ha",
  no: "Yo‘q",
  thanks: "Rahmat",

  back: "Orqaga",
  denied: "Kameraga ruxsat berilmagan",
  deniedHelp: [
    "iPhone: manzil yonidagi tugmani bosing, sayt sozlamalarini oching va kameraga ruxsat bering.",
    "Android: manzil yonidagi belgini bosing, ruxsatlarni oching va kamerani yoqing.",
    "Keyin kamerani qayta oching.",
  ],
  noCamera: "Kamerani ocha olmadim",
  noCameraHelp: ["Kameradan foydalanayotgan boshqa ilovalarni yoping.", "Sahifani boshqa ilova ichida emas, Safari yoki Chrome’da oching."],

  statsTitle: "Joyida raqamlarda",
  statsOrders: "ta buyurtma tekshirildi",
  statsMissing: "tasida nimadir yetishmadi",
  statsRight: "javobda natija to‘g‘ri deyilgan",
  statsFailed: "Raqamlarni yuklab bo‘lmadi. Keyinroq urinib ko‘ring.",

  problems: {
    offline: "internet yo‘q",
    busy: "AI’ga so‘rovlar juda ko‘p",
    limit: "bugungi limit tugadi",
    key: "AI kaliti ishlamayapti",
    location: "AI bu hududda ishlamaydi",
    ai: "AI javob bermayapti",
    camera: "kamera to‘xtab qoldi",
  },

  example: [
    { name: "Burger", looks: "", qty: 1 },
    { name: "Kartoshka fri", looks: "", qty: 1 },
    { name: "Kola", looks: "", qty: 1 },
    { name: "Sous", looks: "oq sousli kichik plastik idish", qty: 1 },
  ],
};

const ru: Texts = {
  order: "Заказ",
  itemName: "Блюдо",
  looks: "Как выглядит",
  addItem: "Добавить блюдо",
  more: "Больше",
  less: "Меньше",
  remove: "Убрать",
  openCamera: "Открыть камеру",
  privacy: "Направьте камеру на еду, а не на людей. Мы не сохраняем видео и не записываем звук.",

  opening: "Открываю камеру",
  watching: "Смотрю",
  notWatching: "Не смотрю",
  checking: "Проверяю",
  showPackage: "Покажите открытый пакет",
  packAndClose: "Соберите заказ и закройте пакет",
  closeCamera: "Закрыть камеру",
  tapHint: "Нажмите на блюдо, чтобы отметить вручную",
  of: (seen, qty) => `${seen} из ${qty}`,

  good: "Всё на месте. Можно отправлять.",
  missing: "Не хватает:",
  check: "Проверьте вручную:",
  unseen: "Не удалось увидеть заказ. Откройте камеру ещё раз.",
  outside: "всё ещё на столе",
  tapWhenPacked: "Нажмите на блюдо, когда оно в пакете",
  cameraAgain: "Открыть камеру ещё раз",
  newOrder: "Новый заказ",
  wasRight: "Результат верный?",
  yes: "Да",
  no: "Нет",
  thanks: "Спасибо",

  back: "Назад",
  denied: "Нет доступа к камере",
  deniedHelp: [
    "iPhone: нажмите кнопку рядом с адресом, откройте настройки сайта и разрешите камеру.",
    "Android: нажмите значок рядом с адресом, откройте разрешения и включите камеру.",
    "Затем откройте камеру ещё раз.",
  ],
  noCamera: "Не удалось открыть камеру",
  noCameraHelp: ["Закройте другие приложения, которые используют камеру.", "Откройте страницу в Safari или Chrome, а не внутри другого приложения."],

  statsTitle: "Joyida в цифрах",
  statsOrders: "заказов проверено",
  statsMissing: "где чего-то не хватало",
  statsRight: "ответов говорят, что результат верный",
  statsFailed: "Не удалось загрузить цифры. Попробуйте позже.",

  problems: {
    offline: "нет интернета",
    busy: "слишком много запросов к ИИ",
    limit: "дневной лимит закончился",
    key: "ключ ИИ не работает",
    location: "ИИ недоступен в этом регионе",
    ai: "ИИ не отвечает",
    camera: "камера остановилась",
  },

  example: [
    { name: "Бургер", looks: "", qty: 1 },
    { name: "Картошка фри", looks: "", qty: 1 },
    { name: "Кола", looks: "", qty: 1 },
    { name: "Соус", looks: "маленький пластиковый стаканчик с белым соусом", qty: 1 },
  ],
};

export const texts: Record<Lang, Texts> = { uz, ru, en };
