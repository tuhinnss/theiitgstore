/* ==========================================================================
   STORE SETTINGS: this is the only file you need for day-to-day changes.
   Keep the quotes and commas. While any of the main settings below still has
   its placeholder value, a yellow "Setup needed" bar shows on the site.
   ========================================================================== */

const BRAND_NAME = "thehoodieguys";
const UPI_ID = "tuhintuhin4800-2@okhdfcbank";
const PAYEE_NAME = "[NAME SHOWN IN UPI APP]";
const WHATSAPP_NUMBER = "917550883561"; // country code + number, digits only
const SHEET_WEBHOOK_URL = ""; // Google Apps Script URL ending in /exec (see README)

const CONTACT_EMAIL = "tuhintanmayiit@gmail.com";
const TAGLINE = "Hoodies made to order.";
const LOGO_IMAGE = ""; // optional, e.g. "images/logo.webp". Empty = brand name as text.

/* ---------- The look of the page ---------- */

/* The giant word across the top photo. It always stretches to fill the screen.
   4 to 8 letters looks best. Leave it as "" to use BRAND_NAME. */
const HERO_WORD = "";

/* The hoodie at the top: a WebP with a see-through background, shown on black.
   clear is how much of the picture, from the top, stays above the small
   letters of the word. 0.8 = 80%. Set src to "" to use HERO_IMAGE instead. */
const HERO_CUTOUT = {
  src: "images/hero-knight.webp",
  alt: "Back of the Knight hoodie in blue light, with a knight under a tree with red flowers",
  clear: 0.8,
};

/* Used only when HERO_CUTOUT has no src. wide is for computers (16:9), tall is for phones (about 3:4).
   Dark photos work best, because the word and buttons on top are cream. */
const HERO_IMAGE = { wide: "images/hero.webp", tall: "images/hero-tall.webp" };

/* The id of the hoodie that gets the biggest photo and the "Buy" link. If it's
   sold out, the first hoodie in stock takes its place. */
const FEATURED_PRODUCT = "knight";

/* Shown under the colour choices. Leave it as "" to hide it. */
const COLOUR_NOTE = "Photos are digital previews. The real colour may look slightly different.";

/* Garment measurements in inches. Replace with your supplier's chart. */
const SIZE_CHART = {
  columns: ["Size", "Chest", "Length", "Sleeve"],
  rows: [
    ["S", 42, 26, 24],
    ["M", 44, 27, 24.5],
    ["L", 46, 28, 25],
    ["XL", 48, 29, 25.5],
    ["XXL", 50, 30, 26],
  ],
  note: "Garment measurements in inches. Chest is measured all the way around.",
};

/* id:     unique, never reuse one. Lowercase letters, numbers and hyphens.
   price:  whole rupees, no comma. This is the full amount charged: checkout
           adds no delivery fee.
   colours: the first colour is shown first. Delete a colour's line to stop
           selling it. swatch is the colour of the small dot.
           images: 4:5 portrait WebP, about 1000 x 1250 px. The first one is
           the cover.
   sizes:  hoodies are made to order, so 99 means customers can order that size.
           0 shows it as sold out. These numbers never change by themselves. */
const PRODUCTS = [
  {
    id: "knight",
    name: "Knight",
    price: 999,
    colours: [
      { name: "White", swatch: "#f7f7f5", images: ["images/knight-back.webp", "images/knight-front.webp"] },
      { name: "Grey", swatch: "#acaeb1", images: ["images/knight-back-grey.webp", "images/knight-front-grey.webp"] },
      { name: "Beige", swatch: "#d8c5a5", images: ["images/knight-back-beige.webp", "images/knight-front-beige.webp"] },
    ],
    sizes: { S: 99, M: 99, L: 99, XL: 99, XXL: 99 },
    description:
      "Pullover hoodie. On the back, a knight rests under a tree with red flowers, beside “IIT Guwahati” in red. On the front, “Indian Institute of Technology” is written in Hindi, in red. Front pocket, ribbed cuffs and hem.",
  },
  {
    id: "pagoda",
    name: "Pagoda",
    price: 999,
    colours: [
      { name: "White", swatch: "#f7f7f5", images: ["images/pagoda-back.webp", "images/pagoda-front.webp"] },
      { name: "Grey", swatch: "#acaeb1", images: ["images/pagoda-back-grey.webp", "images/pagoda-front-grey.webp"] },
      { name: "Beige", swatch: "#d8c5a5", images: ["images/pagoda-back-beige.webp", "images/pagoda-front-beige.webp"] },
    ],
    sizes: { S: 99, M: 99, L: 99, XL: 99, XXL: 99 },
    description:
      "Pullover hoodie. On the back, a red pagoda and flowering branches, with “IIT Guwahati” in black. On the front, a small red and cream postage stamp design with a rhino. Front pocket, ribbed cuffs and hem.",
  },
];
