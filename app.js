"use strict";

/* Store logic. Settings and products are in products.js. */

const QR_LIB = {
  src: "https://cdn.jsdelivr.net/npm/qrcode@1.5.1/build/qrcode.js",
  integrity: "sha384-VT1EeewTCEXgndcPMQ0PzV+uVFYjxFIjmAA7s5gcMX9t4Dt5TD+OVQIn7NJWIXn7",
};
const MAX_QTY = 5;         // of the same hoodie, colour and size
const MAX_ORDER_QTY = 10;  // in one order. Keep both in step with apps-script.gs.
const MAX_SCREENSHOT_BYTES = 2 * 1024 * 1024;
const SCREENSHOT_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"];
const SUBMIT_TIMEOUT_MS = 60 * 1000;
const ORDER_KEEP_MS = 48 * 60 * 60 * 1000;   // how long an unfinished order can be resumed
const AUTO_REOPEN_MS = 60 * 60 * 1000;       // reopen it automatically within this time
const KEY_DETAILS = "hoodie-store:details";
const KEY_ORDER = "hoodie-store:order";
const KEY_CART = "hoodie-store:cart";
const STEPS = ["details", "pay", "confirm"];

const $ = (selector, root = document) => root.querySelector(selector);
const sheet = $("#sheet");
const view = $("#view");

/* ---------- Helpers ---------- */

const esc = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/* Money is kept in whole paise so there are no decimal rounding errors. */
const plainAmount = (paise) => (paise / 100).toFixed(2);
const rupees = (paise) =>
  "₹" + (paise / 100).toLocaleString("en-IN", {
    minimumFractionDigits: paise % 100 ? 2 : 0,
    maximumFractionDigits: 2,
  });

const stockOf = (product, size) => Math.max(0, Math.floor(Number(product.sizes[size]) || 0));
/* A product without colours has its photos in "images" instead */
const coloursOf = (product) => (product.colours?.length ? product.colours : [{ name: "", images: product.images }]);
const findColour = (product, name) => coloursOf(product).find((c) => c.name === name);
const isSoldOut = (product) => Object.keys(product.sizes).every((s) => stockOf(product, s) === 0);
const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

function randomInt(max) {
  const limit = Math.floor(0x100000000 / max) * max;
  const buf = new Uint32Array(1);
  do crypto.getRandomValues(buf); while (buf[0] >= limit);
  return buf[0] % max;
}

/* localStorage can be blocked (private mode, some in-app browsers). If it is,
   this copy in memory still works until the page reloads. */
const store = {
  memory: {},
  get(key) {
    try {
      const raw = localStorage.getItem(key);
      if (raw) return JSON.parse(raw);
    } catch { /* blocked or damaged: use the copy in memory */ }
    return this.memory[key] ?? null;
  },
  set(key, value) {
    this.memory[key] = value;
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* blocked or full */ }
  },
  remove(key) {
    delete this.memory[key];
    try { localStorage.removeItem(key); } catch { /* blocked */ }
  },
};

function device() {
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) return "android";
  // iPads identify themselves as Macs, but Macs have no touchscreen
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1)) return "ios";
  return "desktop";
}

function announce(text) {
  const live = $("#live");
  live.textContent = "";
  setTimeout(() => { live.textContent = text; }, 50);
}

/* ---------- State ---------- */

const state = {
  view: "product",
  product: null,
  colour: "",
  size: "",
  qty: 1,
  checkout: null,  // { items, fromCart } before an order is created
  order: loadOrder(),
  done: null,      // { order, details, saved } for the last screen
  busy: false,     // true while an order is being sent
};

const getDetails = () => ({ name: "", phone: "", address: "", pincode: "", ...store.get(KEY_DETAILS) });

function loadOrder() {
  const o = store.get(KEY_ORDER);
  if (!o) return null;
  const valid = typeof o.id === "string" && Number.isInteger(o.amountPaise) && o.amountPaise > 0 &&
    STEPS.includes(o.step) && Date.now() - o.createdAt < ORDER_KEEP_MS;
  if (valid) {
    // Orders started before the cart was added have one hoodie and no list
    if (!Array.isArray(o.items) || !o.items.length) {
      const { productId, productName, image, size, qty, basePaise } = o;
      o.items = [{ productId, productName, colour: "", image, size, qty, basePaise }];
    }
    return o;
  }
  store.remove(KEY_ORDER);
  store.remove(KEY_DETAILS);
  return null;
}

function saveOrder(changes) {
  Object.assign(state.order, changes);
  store.set(KEY_ORDER, state.order);
  updateResumeBar();
}

function clearOrder() {
  state.order = null;
  store.remove(KEY_ORDER);
  updateResumeBar();
}

/* Created once per order. The ID and amount must not change after this, because
   the customer may already have paid that exact amount. */
function createOrder() {
  const { items, fromCart } = state.checkout;
  const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no I, O, 0 or 1: easy to mix up
  const code = Array.from({ length: 4 }, () => letters[randomInt(letters.length)]).join("");
  const indiaTime = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  const date = indiaTime.toISOString().slice(2, 10).replace(/-/g, "");
  const basePaise = totalPaise(items);

  state.order = {
    id: `HD-${date}-${code}`,
    createdAt: Date.now(),
    items,
    fromCart,
    basePaise,
    amountPaise: basePaise,
    utr: "",
    step: "pay",
  };
  saveOrder({});
}

/* ---------- Order items and cart ---------- */

/* The cart only stores what was chosen. Names, photos and prices always come
   from products.js. */
function makeItem({ productId, colour, size, qty }) {
  const product = PRODUCTS.find((p) => p.id === productId);
  return {
    productId,
    productName: product.name,
    colour,
    size,
    qty,
    image: findColour(product, colour).images[0],
    basePaise: Math.round(product.price * 100) * qty,
  };
}

const orderSummary = (items) => (totalQty(items) === 1 ? nameAndColour(items[0]) : `${totalQty(items)} hoodies`);
const totalQty = (items) => items.reduce((sum, item) => sum + item.qty, 0);
const totalPaise = (items) => items.reduce((sum, item) => sum + item.basePaise, 0);
const nameAndColour = (item) => item.productName + (item.colour ? ` (${item.colour})` : "");
const itemText = (item) => `${item.qty} × ${nameAndColour(item)}, size ${item.size}`;
const sameItem = (a, b) => a.productId === b.productId && a.colour === b.colour && a.size === b.size;

/* How many of this hoodie, colour and size can be in the cart. Colours share
   the same size numbers in products.js. */
function cartLimit(cart, line) {
  const product = PRODUCTS.find((p) => p.id === line.productId);
  const others = cart.filter((other) => !sameItem(other, line));
  const sameSize = others.filter((other) => other.productId === line.productId && other.size === line.size);
  return Math.max(0, Math.min(
    MAX_QTY,
    stockOf(product, line.size) - totalQty(sameSize),
    MAX_ORDER_QTY - totalQty(others),
  ));
}

/* Leaves out anything that can't be ordered any more */
function getCart() {
  const saved = store.get(KEY_CART);
  const cart = [];
  for (const line of Array.isArray(saved) ? saved : []) {
    const product = PRODUCTS.find((p) => p.id === line?.productId);
    if (!product || !findColour(product, line.colour) || !Number.isInteger(line.qty)) continue;
    if (cart.some((other) => sameItem(other, line))) continue;
    const { productId, colour, size } = line;
    const qty = Math.min(line.qty, cartLimit(cart, line));
    if (qty > 0) cart.push({ productId, colour, size, qty });
  }
  return cart;
}

function saveCart(cart) {
  store.set(KEY_CART, cart);
  updateCartCount();
}

function updateCartCount() {
  const count = totalQty(getCart());
  $("#cart-count").textContent = count;
  $("#cart-count").hidden = count === 0;
  $("#cart-btn").setAttribute("aria-label", `Cart (${count})`);
}

/* Returns an error message, or "" if it was added */
function addToCart(line) {
  const cart = getCart();
  const existing = cart.find((other) => sameItem(other, line));
  const room = cartLimit(cart, line) - (existing?.qty || 0);
  if (line.qty > room) {
    return room > 0
      ? `You can only add ${room} more of this one. Lower the quantity, or check your cart.`
      : "You can't add any more of this one. Check your cart, or place this order first and then start another.";
  }
  if (existing) existing.qty += line.qty;
  else cart.push(line);
  saveCart(cart);
  return "";
}

/* Takes away only what was ordered. Anything added since then stays. */
function removeOrdered(items) {
  const cart = getCart().map((line) => {
    const ordered = items.find((item) => sameItem(item, line));
    return ordered ? { ...line, qty: line.qty - ordered.qty } : line;
  });
  saveCart(cart.filter((line) => line.qty > 0));
}

function openCart() {
  if (state.busy) return;
  openSheet();
  show("cart");
}
$("#cart-btn").addEventListener("click", openCart);

function startCheckout(items, fromCart) {
  state.checkout = { items: items.map(makeItem), fromCart };
  show(state.order ? "unfinished" : "details");
}

/* ---------- Page ---------- */

/* The featured hoodie, or the first one in stock if it's sold out */
function featuredProduct() {
  const inStock = PRODUCTS.filter((p) => !isSoldOut(p));
  return inStock.find((p) => p.id === FEATURED_PRODUCT) || inStock[0] || null;
}

/* The second place in each row of the grid has the biggest photo */
function productsInOrder() {
  const featured = featuredProduct();
  if (!featured) return PRODUCTS;
  const rest = PRODUCTS.filter((p) => p !== featured);
  return [...rest.slice(0, 1), featured, ...rest.slice(1)];
}

function renderPage() {
  document.title = `${BRAND_NAME}: made-to-order hoodies`;
  const brand = $("#brand");
  if (LOGO_IMAGE) {
    const img = new Image();
    img.src = LOGO_IMAGE;
    img.alt = BRAND_NAME;
    brand.replaceChildren(img);
  } else {
    brand.textContent = BRAND_NAME;
  }
  $("#tagline").textContent = TAGLINE;

  renderHero();

  $("#grid").innerHTML = productsInOrder().map(cardHTML).join("");
  document.querySelectorAll(".card").forEach((card) => {
    const product = PRODUCTS.find((p) => p.id === card.dataset.id);
    setupGallery(card);
    card.addEventListener("click", (e) => {
      if (!e.target.closest(".arrow")) openProduct(product);
    });
  });

  const featured = featuredProduct();
  if (featured) {
    $("#cta").innerHTML = `<button type="button" aria-haspopup="dialog"><span>Buy ${esc(featured.name)}</span><svg viewBox="0 0 48 24" aria-hidden="true"><path d="M0 12h46M35 1l11 11-11 11"/></svg></button>`;
    $("#cta button").addEventListener("click", () => openProduct(featured));
    $("#cta").hidden = false;
  }
  $("#menu-wa").href = `https://wa.me/${WHATSAPP_NUMBER}`;

  $("#contact").innerHTML =
    `<li><a href="https://wa.me/${esc(WHATSAPP_NUMBER)}" target="_blank" rel="noopener">Message us on WhatsApp</a></li>` +
    `<li><a href="mailto:${esc(CONTACT_EMAIL)}">${esc(CONTACT_EMAIL)}</a></li>`;

  const missing = [
    [/^\[/.test(BRAND_NAME), "BRAND_NAME"],
    [UPI_ID === "yourbusiness@upi" || !UPI_ID.includes("@"), "UPI_ID"],
    [!PAYEE_NAME || /^\[/.test(PAYEE_NAME), "PAYEE_NAME"],
    [!/^\d{11,15}$/.test(WHATSAPP_NUMBER), "WHATSAPP_NUMBER"],
    [!SHEET_WEBHOOK_URL, "SHEET_WEBHOOK_URL"],
    [/@example\.com$/.test(CONTACT_EMAIL), "CONTACT_EMAIL"],
  ].filter(([isMissing]) => isMissing).map(([, name]) => name);
  if (missing.length) {
    $("#setup").textContent = `Setup needed. Don't take orders until you've set these in products.js: ${missing.join(", ")}.`;
    $("#setup").hidden = false;
  }
}

function cardHTML(product) {
  const out = isSoldOut(product);
  const dots = (product.colours || []).map((c) =>
    `<li><span class="dot" style="background:${esc(c.swatch)}"></span><span class="sr">${esc(c.name)}</span></li>`).join("");
  const sizes = Object.keys(product.sizes).map((size) =>
    stockOf(product, size)
      ? `<li>${esc(size)}</li>`
      : `<li class="gone">${esc(size)}<span class="sr"> sold out</span></li>`).join("");
  return `
    <article class="card${out ? " is-out" : ""}" data-id="${esc(product.id)}">
      ${out ? `<p class="badge">Sold out</p>` : ""}
      ${galleryHTML(product, false)}
      <div class="card-info">
        <div class="card-line">
          <h3><button type="button" class="card-open" aria-haspopup="dialog">${esc(product.name)}</button></h3>
          <p>${rupees(product.price * 100)}</p>
        </div>
        <ul class="card-sizes" aria-label="Sizes">${sizes}</ul>
        ${dots ? `<ul class="card-colours" aria-label="Colours">${dots}</ul>` : ""}
      </div>
    </article>`;
}

/* ---------- Top photo and giant word ---------- */

function renderHero() {
  $("#hero-art").classList.toggle("cutout", Boolean(HERO_CUTOUT.src));
  $("#hero-art").innerHTML = HERO_CUTOUT.src
    ? `<img src="${esc(HERO_CUTOUT.src)}" alt="${esc(HERO_CUTOUT.alt)}" fetchpriority="high">`
    : `<source media="(max-aspect-ratio: 1/1)" srcset="${esc(HERO_IMAGE.tall)}">
       <img src="${esc(HERO_IMAGE.wide)}" alt="" fetchpriority="high">`;
  $("#word span").textContent = HERO_WORD || BRAND_NAME;

  fitWord();
  document.fonts?.ready.then(fitWord);
  new ResizeObserver(fitWord).observe($("#hero"));

  // The bar at the top turns black once it's past the photo. The margin is a
  // little more than the bar's height (--bar), so jumping to #collection counts.
  new IntersectionObserver(([entry]) => {
    $("#top").classList.toggle("solid", !entry.isIntersecting);
  }, { rootMargin: "-76px 0px 0px" }).observe($("#hero"));
}

/* Makes the word slightly wider than the screen, so both ends are cropped */
function fitWord() {
  const hero = $("#hero");
  const word = $("#word");
  const text = $("#word span");
  word.style.fontSize = "100px";
  const natural = text.getBoundingClientRect().width;
  if (!natural) return;
  const byWidth = (hero.clientWidth * 1.05 / natural) * 100;
  word.style.fontSize = `${Math.min(byWidth, hero.clientHeight * 0.75)}px`;

  // Sit the word just above the menu. Its real shape is measured, because
  // letters like g and y hang down and most others don't. The bottom of the
  // marker is the line the letters stand on.
  const style = getComputedStyle(word);
  const pen = document.createElement("canvas").getContext("2d");
  pen.font = `900 ${style.fontSize} ${style.fontFamily}`;
  const hang = pen.measureText(text.textContent).actualBoundingBoxDescent;
  const lettersBottom = $("#word i").getBoundingClientRect().bottom + hang;
  const gap = $(".pill").getBoundingClientRect().top - lettersBottom;
  word.style.bottom = `${parseFloat(style.bottom) - (gap - 20)}px`;

  // Size the hoodie so the word never covers its artwork. The marker in the
  // word is 1ex tall, so its top is the top of the small letters.
  if (HERO_CUTOUT.src) {
    const lettersTop = $("#word i").getBoundingClientRect().top - hero.getBoundingClientRect().top;
    const height = Math.max(lettersTop / HERO_CUTOUT.clear, hero.clientHeight * 0.4);
    $("#hero-art img").style.height = `${height}px`;
  }
}

/* ---------- Search ---------- */

let searchText = "";

function applySearch() {
  const words = searchText.toLowerCase().split(/\s+/).filter(Boolean);
  const active = words.length > 0;
  let count = 0;

  document.querySelectorAll(".card").forEach((card) => {
    const product = PRODUCTS.find((p) => p.id === card.dataset.id);
    const text = [product.name, product.description, ...coloursOf(product).map((c) => c.name)].join(" ").toLowerCase();
    const match = words.every((word) => text.includes(word));
    card.hidden = !match;
    if (match) count += 1;
  });

  const message = count
    ? `${count} ${count === 1 ? "hoodie" : "hoodies"} for “${searchText}”`
    : `No hoodies match “${searchText}”. Try a colour or a name.`;

  $("#grid").classList.toggle("filtered", active);
  $("#filter").hidden = !active;
  $("#filter-text").textContent = active ? message : "";
  $("#cta").hidden = active || !featuredProduct();
}

const showCollection = () => $("#collection").scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth" });

$("#search-input").addEventListener("input", (e) => {
  searchText = e.target.value.trim();
  applySearch();
  if (searchText) showCollection();
});
$("#search").addEventListener("submit", (e) => {
  e.preventDefault();
  // With no text, the button starts a search. Otherwise, hide the phone's keyboard.
  if (!searchText) { $("#search-input").focus(); return; }
  $("#search-input").blur();
  showCollection();
});
$("#filter-clear").addEventListener("click", () => {
  searchText = "";
  $("#search-input").value = "";
  applySearch();
  $("#collection").focus({ preventScroll: true });
});

/* ---------- Menu ---------- */

const menu = $("#menu");
$("#menu-btn").addEventListener("click", () => menu.showModal());
$("#menu-close").addEventListener("click", () => menu.close());
menu.addEventListener("click", (e) => {
  if (e.target === menu || e.target.closest("a")) menu.close();
});

/* ---------- Gallery ---------- */

function galleryHTML(product, loadNow, colour = coloursOf(product)[0]) {
  const many = colour.images.length > 1;
  const images = colour.images.map((src, i) => {
    const loading = loadNow && i === 0 ? "" : `loading="lazy"`;
    const alt = `${product.name} hoodie${colour.name ? ` in ${colour.name.toLowerCase()}` : ""}${many ? `, photo ${i + 1} of ${colour.images.length}` : ""}`;
    return `<img ${loading} decoding="async" width="1000" height="1250" src="${esc(src)}" alt="${esc(alt)}">`;
  }).join("");
  const controls = many ? `
    <button type="button" class="arrow prev" aria-label="Previous photo of ${esc(product.name)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button>
    <button type="button" class="arrow next" aria-label="Next photo of ${esc(product.name)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg></button>
    <div class="dots" aria-hidden="true">${"<span></span>".repeat(colour.images.length)}</div>` : "";
  return `<div class="gallery"><div class="track" tabindex="-1">${images}</div>${controls}</div>`;
}

function setupGallery(root) {
  const track = $(".track", root);
  const prev = $(".prev", root);
  const next = $(".next", root);
  if (!prev) return;
  const dots = [...root.querySelectorAll(".dots span")];
  const current = () => Math.round(track.scrollLeft / (track.clientWidth || 1));
  const update = () => {
    const i = current();
    dots.forEach((dot, n) => dot.classList.toggle("on", n === i));
    // Move focus before disabling an arrow, so keyboard users keep their place
    if (i === 0 && document.activeElement === prev) { next.disabled = false; next.focus(); }
    if (i === dots.length - 1 && document.activeElement === next) { prev.disabled = false; prev.focus(); }
    prev.disabled = i === 0;
    next.disabled = i === dots.length - 1;
  };
  const go = (by) => track.scrollTo({
    left: (current() + by) * track.clientWidth,
    behavior: reducedMotion() ? "auto" : "smooth",
  });
  prev.addEventListener("click", () => go(-1));
  next.addEventListener("click", () => go(1));
  track.addEventListener("scroll", update, { passive: true });
  update();
}

/* ---------- Sheet: open, close and the phone's back button ---------- */

let closeTimer;

function openSheet() {
  clearTimeout(closeTimer);
  sheet.classList.remove("closing");
  if (sheet.open) return;
  // Adds a history entry, so the phone's back button closes the sheet
  // and the customer stays on the site
  if (!history.state?.sheet) history.pushState({ sheet: true }, "");
  document.documentElement.classList.add("locked");
  sheet.showModal();
}

function requestClose() {
  if (state.busy) return;
  if (history.state?.sheet) history.back(); // popstate does the closing
  else closeSheet();
}

function closeSheet() {
  if (!sheet.open) return;
  sheet.classList.add("closing");
  clearTimeout(closeTimer);
  closeTimer = setTimeout(() => sheet.close(), reducedMotion() ? 0 : 200);
}

window.addEventListener("popstate", () => {
  if (!sheet.open || history.state?.sheet) return;
  if (state.busy) history.pushState({ sheet: true }, ""); // stay open while sending
  else closeSheet();
});
sheet.addEventListener("cancel", (e) => { e.preventDefault(); requestClose(); });
sheet.addEventListener("close", () => {
  sheet.classList.remove("closing");
  document.documentElement.classList.remove("locked");
  updateResumeBar();
  if (state.busy) openSheet();
  else if (history.state?.sheet) history.back();
});
sheet.addEventListener("click", (e) => { if (e.target === sheet) requestClose(); });
$("#close").addEventListener("click", requestClose);
$("#back").addEventListener("click", () => {
  if (state.busy) return;
  if (state.view === "details") show(state.checkout.fromCart ? "cart" : "product");
  else if (state.view === "pay") goToStep("details");
  else if (state.view === "confirm") goToStep("pay");
});

function openProduct(product) {
  if (state.busy) return;
  state.product = product;
  state.checkout = null;
  state.colour = coloursOf(product)[0].name;
  state.size = "";
  state.qty = 1;
  openSheet();
  show("product");
}

function resumeOrder() {
  if (!state.order) return;
  openSheet();
  show(state.order.step);
}

function goToStep(step) {
  saveOrder({ step });
  show(step);
}

function updateResumeBar() {
  const order = state.order;
  const visible = Boolean(order) && !state.busy;
  $("#resume").hidden = !visible;
  document.body.classList.toggle("has-resume", visible);
  if (visible) {
    $("#resume-text").innerHTML = `Unfinished order <strong>${esc(orderSummary(order.items))}, ${rupees(order.amountPaise)}</strong>`;
  }
}
$("#resume-btn").addEventListener("click", resumeOrder);

/* ---------- Views ---------- */

const views = {
  product: productView,
  cart: cartView,
  unfinished: unfinishedView,
  details: detailsView,
  pay: payView,
  confirm: confirmView,
  success: successView,
};

function show(name) {
  state.view = name;
  sheet.dataset.view = name;

  const step = STEPS.indexOf(name);
  const cord = $("#cord");
  cord.hidden = step < 0;
  if (step >= 0) {
    cord.style.setProperty("--at", step);
    [...cord.children].forEach((li, i) => {
      li.classList.toggle("done", i < step);
      if (i === step) li.setAttribute("aria-current", "step");
      else li.removeAttribute("aria-current");
    });
  }
  // Once an order exists its product can't be changed, only cancelled
  $("#back").hidden = !(name === "pay" || name === "confirm" || (name === "details" && !state.order));

  views[name]();
  view.scrollTop = 0;
  $("#view-title")?.focus({ preventScroll: true });
}

const titleHTML = (text) => `<h2 class="title" id="view-title" tabindex="-1">${esc(text)}</h2>`;

const itemsHTML = (items) => `
  <ul class="items">${items.map((item) => `
    <li class="item">
      <img src="${esc(item.image)}" alt="" width="60" height="75">
      <p><strong>${esc(nameAndColour(item))}</strong>
      <span>Size ${esc(item.size)}, quantity ${esc(item.qty)}, ${rupees(item.basePaise)}</span></p>
    </li>`).join("")}
  </ul>`;

/* Product */

function productView() {
  const { product } = state;
  const out = isSoldOut(product);
  const sizes = Object.keys(product.sizes).map((size) => {
    const gone = stockOf(product, size) === 0;
    return `<label>
      <input type="radio" name="size" value="${esc(size)}" aria-label="${esc(size)}${gone ? ", sold out" : ""}"
        aria-describedby="size-err" ${gone ? "disabled" : ""} ${size === state.size ? "checked" : ""}>
      <span aria-hidden="true">${esc(size)}</span>
    </label>`;
  }).join("");
  const colours = coloursOf(product);
  const colourChoices = colours.length < 2 ? "" : `
    <fieldset class="block">
      <legend class="legend">Colour</legend>
      <div class="colours">${colours.map((c) => `<label>
        <input type="radio" name="colour" value="${esc(c.name)}" ${c.name === state.colour ? "checked" : ""}>
        <span><span class="dot" style="background:${esc(c.swatch)}"></span>${esc(c.name)}</span>
      </label>`).join("")}</div>
      ${COLOUR_NOTE ? `<p class="hint">${esc(COLOUR_NOTE)}</p>` : ""}
    </fieldset>`;
  const chart = `
    <table class="chart" id="chart" hidden>
      <caption>${esc(SIZE_CHART.note)}</caption>
      <thead><tr>${SIZE_CHART.columns.map((c) => `<th scope="col">${esc(c)}</th>`).join("")}</tr></thead>
      <tbody>${SIZE_CHART.rows.map(([size, ...cells]) =>
        `<tr><th scope="row">${esc(size)}</th>${cells.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody>
    </table>`;

  view.innerHTML = `
    <div class="product">
      ${galleryHTML(product, true, findColour(product, state.colour))}
      <div class="p-info">
        ${titleHTML(product.name)}
        <p class="price">${rupees(product.price * 100)}</p>
        <p class="desc">${esc(product.description)}</p>
        ${colourChoices}
        <fieldset class="block">
          <legend class="sr">Size</legend>
          <div class="row">
            <span class="legend" aria-hidden="true">Size</span>
            <button type="button" class="link" id="chart-btn" aria-expanded="false" aria-controls="chart">Size chart</button>
          </div>
          <div class="sizes">${sizes}</div>
          <p class="err" id="size-err" role="alert"></p>
        </fieldset>
        ${chart}
        <div class="block row" ${out ? "hidden" : ""}>
          <span class="legend" id="qty-label">Quantity</span>
          <div class="qty" role="group" aria-labelledby="qty-label">
            <button type="button" id="less" aria-label="One less">−</button>
            <output id="qty" aria-live="polite"></output>
            <button type="button" id="more" aria-label="One more">+</button>
          </div>
        </div>
        <p class="hint" id="stock-hint" role="status"></p>
      </div>
      <div class="buy">
        <p class="err" id="cart-err" role="alert"></p>
        ${out ? `<button type="button" class="btn" disabled>Sold out</button>` : `
        <div class="pair">
          <button type="button" class="btn ghost" id="cart-add">Add to cart</button>
          <button type="button" class="btn" id="order-btn">Order now</button>
        </div>`}
      </div>
    </div>`;

  setupGallery(view);

  const limit = () => (state.size ? Math.min(MAX_QTY, stockOf(product, state.size)) : MAX_QTY);
  const updateQty = () => {
    state.qty = Math.max(1, Math.min(state.qty, limit()));
    $("#qty").textContent = state.qty;
    $("#less").disabled = state.qty <= 1;
    $("#more").disabled = state.qty >= limit();
    const left = state.size ? stockOf(product, state.size) : MAX_QTY;
    $("#stock-hint").textContent = left < MAX_QTY ? `Only ${left} left in ${state.size}.` : "";
  };

  view.querySelectorAll("[name=colour]").forEach((input) =>
    input.addEventListener("change", () => {
      state.colour = input.value;
      $("#cart-err").textContent = "";
      // Show the same photo, such as the front, in the new colour
      const old = $(".track", view);
      const photo = Math.round(old.scrollLeft / (old.clientWidth || 1));
      $(".gallery", view).outerHTML = galleryHTML(product, true, findColour(product, state.colour));
      const track = $(".track", view);
      track.scrollLeft = photo * track.clientWidth;
      setupGallery(view);
    }));
  view.querySelectorAll("[name=size]").forEach((input) =>
    input.addEventListener("change", () => {
      state.size = input.value;
      $("#cart-err").textContent = "";
      $("#size-err").textContent = "";
      updateQty();
    }));
  $("#less").addEventListener("click", () => { state.qty -= 1; $("#cart-err").textContent = ""; updateQty(); });
  $("#more").addEventListener("click", () => { state.qty += 1; $("#cart-err").textContent = ""; updateQty(); });
  $("#chart-btn").addEventListener("click", (e) => {
    const table = $("#chart");
    table.hidden = !table.hidden;
    e.currentTarget.setAttribute("aria-expanded", String(!table.hidden));
  });
  // Returns what was chosen, or null if there's no size yet
  const chosen = () => {
    if (state.size) return { productId: product.id, colour: state.colour, size: state.size, qty: state.qty };
    $("#size-err").textContent = "Choose a size to continue.";
    const first = $("[name=size]:not(:disabled)");
    first.focus({ preventScroll: true });
    first.closest("fieldset").scrollIntoView({ block: "center" });
    return null;
  };
  $("#cart-add")?.addEventListener("click", () => {
    const line = chosen();
    if (!line) return;
    const error = addToCart(line);
    $("#cart-err").textContent = error;
    if (error) return;
    show("cart");
    announce("Added to cart");
  });
  $("#order-btn")?.addEventListener("click", () => {
    const line = chosen();
    if (line) startCheckout([line], false);
  });
  updateQty();
}

/* Cart */

function cartView() {
  const cart = getCart();
  if (!cart.length) {
    view.innerHTML = `
      <div class="step">
        <div>
          ${titleHTML("Your cart is empty")}
          <p class="lede">Choose a hoodie, colour and size, then tap “Add to cart”.</p>
        </div>
        <button type="button" class="btn" id="keep">See hoodies</button>
      </div>`;
    $("#keep").addEventListener("click", requestClose);
    return;
  }

  const items = cart.map(makeItem);
  view.innerHTML = `
    <div class="step">
      ${titleHTML("Your cart")}
      <ul class="items">${items.map((item, i) => {
        const label = esc(`${nameAndColour(item)}, size ${item.size}`);
        return `
        <li class="cart-line">
          <img src="${esc(item.image)}" alt="" width="80" height="100">
          <div>
            <p class="row"><strong>${esc(item.productName)}</strong><span>${rupees(item.basePaise)}</span></p>
            <p class="hint">${esc([item.colour, `Size ${item.size}`].filter(Boolean).join(", "))}</p>
            <div class="row">
              <div class="qty" role="group" aria-label="Quantity of ${label}">
                <button type="button" data-line="${i}" data-act="less" aria-label="One less" ${item.qty <= 1 ? "disabled" : ""}>−</button>
                <output>${item.qty}</output>
                <button type="button" data-line="${i}" data-act="more" aria-label="One more" ${item.qty >= cartLimit(cart, cart[i]) ? "disabled" : ""}>+</button>
              </div>
              <button type="button" class="link" data-line="${i}" data-act="remove" aria-label="Remove ${label}">Remove</button>
            </div>
          </div>
        </li>`;
      }).join("")}
      </ul>
      <div>
        <p class="row total"><span>Total</span><strong>${rupees(totalPaise(items))}</strong></p>
        ${totalQty(items) >= MAX_ORDER_QTY ? `<p class="hint">You can order up to ${MAX_ORDER_QTY} hoodies at a time.</p>` : ""}
      </div>
      <div class="stack">
        <button type="button" class="btn" id="checkout">Checkout</button>
        <button type="button" class="btn ghost" id="keep">Keep shopping</button>
      </div>
    </div>`;

  view.querySelectorAll("[data-act]").forEach((button) => button.addEventListener("click", () => {
    const { act } = button.dataset;
    const i = Number(button.dataset.line);
    const name = nameAndColour(items[i]);
    if (act === "remove") cart.splice(i, 1);
    else cart[i].qty += act === "more" ? 1 : -1;
    saveCart(cart);

    const { scrollTop } = view;
    cartView();
    view.scrollTop = scrollTop;
    // The buttons were replaced, so put focus back where it was
    if (act === "remove") {
      $("#view-title").focus({ preventScroll: true });
      announce(`${name} removed`);
    } else {
      const find = (which) => $(`[data-line="${i}"][data-act="${which}"]:not(:disabled)`, view);
      (find(act) || find(act === "more" ? "less" : "more") || $("#view-title")).focus({ preventScroll: true });
      announce(`${name}, quantity ${cart[i].qty}. Total ${rupees(totalPaise(cart.map(makeItem)))}`);
    }
  }));
  $("#checkout").addEventListener("click", () => startCheckout(cart, true));
  $("#keep").addEventListener("click", requestClose);
}

/* Shown before a new order replaces one the customer may have paid for */

function unfinishedView() {
  const { order } = state;
  view.innerHTML = `
    <div class="step">
      <div>
        ${titleHTML("You have an unfinished order")}
        <p class="lede">If you've already paid ${rupees(order.amountPaise)} for order <span class="nowrap">${esc(order.id)}</span>, finish that order so we know where to send it.</p>
      </div>
      ${itemsHTML(order.items)}
      <div class="stack">
        <button type="button" class="btn" id="finish">Finish this order</button>
        <button type="button" class="btn ghost" id="discard">I haven't paid, cancel it</button>
      </div>
    </div>`;
  $("#finish").addEventListener("click", resumeOrder);
  $("#discard").addEventListener("click", () => {
    clearOrder();
    if (state.checkout) show("details");
    else requestClose();
  });
}

/* Step 1: details */

const digits = (value) => String(value).replace(/\D/g, "");

function cleanPhone(value) {
  let d = digits(value);
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2); // autofill often adds +91
  else if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return d;
}

const FIELDS = {
  name: {
    clean: (v) => v.trim().replace(/\s+/g, " "),
    check: (v) => (v.length >= 2 ? "" : "Enter your full name."),
  },
  phone: {
    clean: cleanPhone,
    check: (v) => (/^[6-9]\d{9}$/.test(v) ? "" : "Enter a 10-digit mobile number, like 9876543210."),
  },
  address: {
    clean: (v) => v.trim(),
    check: (v) => (v.length >= 10 ? "" : "Enter your full address: house or room, street, city and state."),
  },
  pincode: {
    clean: digits,
    check: (v) => (/^[1-9]\d{5}$/.test(v) ? "" : "Enter a 6-digit pincode, like 781039."),
  },
};

function detailsView() {
  const saved = getDetails();
  const { items } = state.order || state.checkout;
  const field = (name, label, control) => `
    <div class="field">
      <label for="f-${name}">${label}</label>
      ${control}
      <p class="err" id="e-${name}"></p>
    </div>`;
  const attrs = (name) => `id="f-${name}" name="${name}" aria-describedby="e-${name}" required`;

  view.innerHTML = `
    <form class="step" id="details" novalidate>
      ${titleHTML("Where should we send it?")}
      <div>
        ${itemsHTML(items)}
        ${items.length > 1 ? `<p class="row total"><span>Total</span><strong>${rupees(totalPaise(items))}</strong></p>` : ""}
      </div>
      ${field("name", "Full name", `<input ${attrs("name")} maxlength="80" autocomplete="name" value="${esc(saved.name)}">`)}
      ${field("phone", "Mobile number", `<input ${attrs("phone")} type="tel" inputmode="tel" maxlength="20" autocomplete="tel" value="${esc(saved.phone)}">`)}
      ${field("address", "Full address", `<textarea ${attrs("address")} rows="3" maxlength="500" autocomplete="street-address">${esc(saved.address)}</textarea>`)}
      ${field("pincode", "Pincode", `<input ${attrs("pincode")} inputmode="numeric" maxlength="10" autocomplete="postal-code" value="${esc(saved.pincode)}">`)}
      <button class="btn">Continue to payment</button>
    </form>`;

  const form = $("#details");
  const readForm = () => Object.fromEntries(Object.keys(FIELDS).map((n) => [n, form.elements[n].value]));
  const showError = (name, message) => {
    $(`#e-${name}`).textContent = message;
    form.elements[name].setAttribute("aria-invalid", String(Boolean(message)));
  };

  form.addEventListener("input", (e) => {
    store.set(KEY_DETAILS, readForm());
    if (FIELDS[e.target.name]) showError(e.target.name, "");
  });

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const values = readForm();
    let firstBad = null;
    for (const [name, rule] of Object.entries(FIELDS)) {
      values[name] = rule.clean(values[name]);
      const message = rule.check(values[name]);
      showError(name, message);
      if (message && !firstBad) firstBad = { name, message };
    }
    if (firstBad) {
      form.elements[firstBad.name].focus();
      announce(firstBad.message);
      return;
    }
    store.set(KEY_DETAILS, values);
    if (!state.order) createOrder();
    goToStep("pay");
  });
}

/* Step 2: pay */

function upiQuery(order) {
  // encodeURIComponent writes spaces as %20. URLSearchParams would write "+",
  // which some UPI apps show in the payee name.
  return Object.entries({
    pa: UPI_ID,
    pn: PAYEE_NAME,
    am: plainAmount(order.amountPaise),
    cu: "INR",
    tn: order.id,
  }).map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join("&");
}

function payView() {
  const { order } = state;
  const query = upiQuery(order);
  const link = `upi://pay?${query}`;
  const amount = rupees(order.amountPaise);
  const type = device();

  const payOptions = {
    android: () => `<a class="btn" href="${esc(link)}">Pay ${amount} with any UPI app</a>`,
    ios: () => `
      <div class="stack">
        <div class="pair">
          <a class="btn" href="${esc(`gpay://upi/pay?${query}`)}">GPay</a>
          <a class="btn" href="${esc(`phonepe://pay?${query}`)}">PhonePe</a>
          <a class="btn" href="${esc(`paytmmp://pay?${query}`)}">Paytm</a>
          <a class="btn" href="${esc(link)}">Other UPI app</a>
        </div>
      </div>`,
    desktop: () => `
      <div class="qr">
        <canvas id="qr" width="464" height="464" role="img" aria-label="UPI QR code to pay ${amount}"></canvas>
        <p id="qr-text"><strong>Scan with any UPI app</strong></p>
      </div>`,
  };

  view.innerHTML = `
    <div class="step">
      ${titleHTML("Pay with UPI")}
      <div>
        <p class="amount">${amount}</p>
        <p class="exact">Please pay this exact amount</p>
      </div>
      ${payOptions[type]()}
      <div class="manual">
        <p class="hint">${type === "desktop" ? "Can't scan the code?" : "App didn't open?"} Copy these and pay from your UPI app.</p>
        <dl class="facts">
          <div><dt>UPI ID</dt><dd>${esc(UPI_ID)}</dd></div>
          <div><dt>Paying</dt><dd>${esc(PAYEE_NAME)}</dd></div>
          <div><dt>Order ID</dt><dd>${esc(order.id)}</dd></div>
        </dl>
        <div class="pair">
          <button type="button" class="btn ghost" data-copy="${esc(UPI_ID)}">Copy UPI ID</button>
          <button type="button" class="btn ghost" data-copy="${plainAmount(order.amountPaise)}">Copy amount</button>
        </div>
      </div>
      <div>
        <p class="lede"><strong>After you pay, come back here with the 12-digit UTR from your UPI app.</strong> We only get your order and address once you confirm.</p>
      </div>
      <div class="stack">
        <button type="button" class="btn${type === "desktop" ? "" : " ghost"}" id="next">Next: confirm payment</button>
        <button type="button" class="link" id="cancel">Cancel this order</button>
      </div>
    </div>`;

  view.querySelectorAll("[data-copy]").forEach((button) => {
    const label = button.textContent;
    button.addEventListener("click", async () => {
      const copied = await copyText(button.dataset.copy);
      const message = copied ? "Copied" : "Couldn't copy";
      button.textContent = message;
      announce(copied ? `${label.replace("Copy ", "")} copied` : `Couldn't copy. It is ${button.dataset.copy}`);
      setTimeout(() => { button.textContent = label; }, 1800);
    });
  });
  $("#next").addEventListener("click", () => goToStep("confirm"));
  $("#cancel").addEventListener("click", () => {
    state.checkout = null; // cancelling from here closes the sheet
    show("unfinished");
  });
  if (type === "desktop") drawQR(link);
}

let qrLibrary;
function loadQRLibrary() {
  qrLibrary ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = QR_LIB.src;
    script.integrity = QR_LIB.integrity;
    script.crossOrigin = "anonymous";
    script.onload = () => resolve(window.QRCode);
    script.onerror = () => {
      qrLibrary = undefined; // try again next time
      script.remove();
      reject(new Error("QR library didn't load"));
    };
    document.head.append(script);
  });
  return qrLibrary;
}

async function drawQR(link) {
  const canvas = $("#qr");
  const text = $("#qr-text");
  try {
    const QRCode = await loadQRLibrary();
    if (!canvas.isConnected) return;
    await QRCode.toCanvas(canvas, link, {
      width: 464,
      margin: 2,
      errorCorrectionLevel: "M",
      color: { dark: "#000000", light: "#ffffff" },
    });
  } catch (error) {
    console.error(error);
    if (!canvas.isConnected) return;
    canvas.hidden = true;
    text.textContent = "The QR code didn't load. Pay using the UPI ID and amount below.";
  }
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Older in-app browsers. The text box must be inside the sheet, because
    // everything outside an open dialog can't be selected.
    const box = document.createElement("textarea");
    box.value = text;
    box.readOnly = true;
    box.className = "sr";
    sheet.append(box);
    const focused = document.activeElement;
    box.select();
    box.setSelectionRange(0, text.length);
    let copied = false;
    try { copied = document.execCommand("copy"); } catch { /* not supported */ }
    box.remove();
    focused?.focus({ preventScroll: true });
    return copied;
  }
}

/* Step 3: confirm */

/* Keep this in step with readOrder_() in apps-script.gs. Only spaces and hyphens
   are removed, so an app's own ID with letters in it isn't mistaken for a UTR. */
const UTR_PATTERN = /^\d{12}$/;
const cleanUtr = (value) => String(value).replace(/[\s-]/g, "");

function confirmView() {
  const { order } = state;
  view.innerHTML = `
    <form class="step" id="confirm" novalidate>
      <div>
        ${titleHTML("Confirm your payment")}
        <p class="lede">Once you've paid <strong>${rupees(order.amountPaise)}</strong>, enter the UTR from your UPI app, then tap “I've paid” to send us your order.</p>
      </div>
      <div class="field">
        <label for="utr">12-digit UTR</label>
        <input id="utr" name="utr" inputmode="numeric" maxlength="40" autocomplete="off" spellcheck="false" required
          aria-describedby="utr-hint utr-err" value="${esc(order.utr)}">
        <p class="err" id="utr-err"></p>
        <p class="hint" id="utr-hint">Open the payment in your UPI app. It may be called UTR, UPI transaction ID or UPI Ref No.</p>
      </div>
      <div class="field">
        <label for="shot">Payment screenshot <span class="optional">(optional, up to 2 MB)</span></label>
        <input id="shot" name="shot" type="file" accept="image/*" aria-describedby="shot-err">
        <p class="err" id="shot-err" role="alert"></p>
      </div>
      <div class="stack">
        <p class="notice" id="send-err" role="alert" hidden></p>
        <button class="btn" id="send">I've paid</button>
        <a class="btn ghost" id="wa-instead" target="_blank" rel="noopener" hidden>Send order on WhatsApp instead</a>
      </div>
    </form>`;

  const form = $("#confirm");
  const shot = $("#shot");
  const checkShot = () => {
    const file = shot.files[0];
    let message = "";
    if (file && !SCREENSHOT_TYPES.includes(file.type)) {
      message = "That file won't work. Choose a JPG, PNG, WebP or HEIC image, or continue without one.";
    } else if (file && file.size > MAX_SCREENSHOT_BYTES) {
      message = "That image is over 2 MB. Choose a smaller one, or continue without it and send it on WhatsApp.";
    }
    if (message) shot.value = ""; // it's optional, so don't block the order
    $("#shot-err").textContent = message;
  };

  const utr = $("#utr");
  const showUtrError = (message) => {
    $("#utr-err").textContent = message;
    utr.setAttribute("aria-invalid", String(Boolean(message)));
  };
  utr.addEventListener("input", () => {
    saveOrder({ utr: utr.value });
    showUtrError("");
  });
  shot.addEventListener("change", checkShot);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (state.busy) return;
    const value = cleanUtr(utr.value);
    if (!UTR_PATTERN.test(value)) {
      const message = "Enter the 12-digit UTR, using numbers only. If you've already paid, don't pay again. Find the UTR in your UPI app's payment history.";
      showUtrError(message);
      utr.focus();
      announce(message);
      return;
    }
    utr.value = value;
    saveOrder({ utr: value });
    submitOrder(shot.files[0]);
  });
}

const readAsDataURL = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(file);
});

async function postOrder(payload) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SUBMIT_TIMEOUT_MS);
  try {
    // text/plain avoids a CORS preflight request, which Apps Script can't answer
    const response = await fetch(SHEET_WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const result = await response.json();
    if (!result.ok) throw new Error(result.error || "The order was not saved");
  } finally {
    clearTimeout(timer);
  }
}

function setBusy(busy) {
  state.busy = busy;
  $("#close").disabled = busy;
  $("#back").disabled = busy;
  view.querySelectorAll("button, input").forEach((control) => { control.disabled = busy; });
  updateResumeBar();
}

async function submitOrder(file) {
  if (state.busy || !state.order) return;
  const order = { ...state.order, utr: state.order.utr.trim() };
  const details = getDetails();
  const send = $("#send");
  const error = $("#send-err");

  error.hidden = true;
  $("#wa-instead").hidden = true;

  // With no Google Sheet connected, WhatsApp is the only way to get the order.
  // Keep it saved on the phone until they tap the WhatsApp button.
  if (!SHEET_WEBHOOK_URL) {
    state.done = { order, details, saved: false };
    show("success");
    return;
  }

  setBusy(true);
  send.textContent = "Sending your order…";
  announce("Sending your order");

  try {
    let screenshot = "";
    if (file) {
      try {
        screenshot = await readAsDataURL(file);
      } catch {
        $("#shot").value = "";
        $("#shot-err").textContent = "Your phone couldn't open that image. Choose it again, or continue without it.";
        throw new Error("Screenshot could not be read");
      }
    }
    await postOrder({
      orderId: order.id,
      timestamp: new Date().toISOString(),
      items: order.items.map(({ productName, colour, size, qty }) => ({ product: productName, colour, size, qty })),
      amount: plainAmount(order.amountPaise),
      name: details.name,
      phone: details.phone,
      address: details.address,
      pincode: details.pincode,
      utr: order.utr,
      screenshot,
    });
  } catch (err) {
    console.error(err);
    setBusy(false);
    send.textContent = "Try again";
    error.textContent = "Your order didn't reach us. Don't pay again. Check your connection and try again, or send the order on WhatsApp. Your details are saved on this phone or computer.";
    error.hidden = false;
    const whatsapp = $("#wa-instead");
    whatsapp.href = whatsappLink(order, details);
    whatsapp.hidden = false;
    whatsapp.onclick = () => {
      // Wait a moment so the link opens before the screen changes
      setTimeout(() => {
        state.done = { order, details, saved: false };
        show("success");
      }, 400);
    };
    error.scrollIntoView({ block: "center" });
    return;
  }

  setBusy(false);
  state.done = { order, details, saved: true };
  finishOrder();
  openSheet();
  show("success");
}

function finishOrder() {
  if (state.order?.fromCart) removeOrdered(state.order.items);
  clearOrder();
  store.remove(KEY_DETAILS);
}

/* Done */

function whatsappLink(order, details) {
  const lines = [
    `Hi ${BRAND_NAME}, I've paid for this order:`,
    "",
    `Order ID: ${order.id}`,
    ...order.items.map(itemText),
    `Amount: ₹${plainAmount(order.amountPaise)}`,
    order.utr ? `UTR: ${order.utr}` : null,
    "",
    `Name: ${details.name}`,
    `Phone: ${details.phone}`,
    `Address: ${details.address}, ${details.pincode}`,
  ].filter((line) => line !== null);
  return `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(lines.join("\n"))}`;
}

function successView() {
  const { order, details, saved } = state.done;
  view.innerHTML = `
    <div class="step">
      <div>
        ${titleHTML(saved ? "We've got your order" : "Send us your order on WhatsApp")}
        <p class="lede">${saved
          ? `We'll check your payment, then make your ${totalQty(order.items) === 1 ? "hoodie" : "hoodies"}. Save your order ID in case you need to contact us.`
          : "We don't have your order yet. Tap the button below, then press send in WhatsApp. If you have a payment screenshot, attach it in the chat."}</p>
      </div>
      <p class="order-id"><span class="sr">Order ID </span>${esc(order.id)}</p>
      ${itemsHTML(order.items)}
      <dl class="facts">
        <div><dt>Amount</dt><dd>${rupees(order.amountPaise)}</dd></div>
        <div><dt>Delivering to</dt><dd>${esc(details.name)}, ${esc(details.pincode)}</dd></div>
      </dl>
      <div class="stack">
        <a class="btn" id="wa" href="${esc(whatsappLink(order, details))}" target="_blank" rel="noopener">${saved ? "Confirm on WhatsApp" : "Send order on WhatsApp"}</a>
        <button type="button" class="btn ghost" id="finish">Back to hoodies</button>
      </div>
    </div>`;
  if (!saved) $("#wa").addEventListener("click", finishOrder);
  $("#finish").addEventListener("click", requestClose);
}

/* ---------- Start ---------- */

renderPage();
updateCartCount();
updateResumeBar();

if (state.order && state.order.step !== "details" && Date.now() - state.order.createdAt < AUTO_REOPEN_MS) {
  // Phones often reload the page while the customer is in their UPI app.
  // Put them back on the same step with the same amount.
  resumeOrder();
} else if (history.state?.sheet) {
  history.replaceState(null, "");
}
