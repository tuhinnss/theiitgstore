# AGENTS.md

Guidance for AI coding agents working on this store. `README.md` is for the store owner, who may not write code.

## What this is

A one-page hoodie store for customers in India, most of whom arrive on phones from Instagram or WhatsApp links. They pay the owner directly by UPI. Orders go to a Google Sheet through Apps Script, and the owner checks each payment by hand.

It's plain HTML, CSS and JavaScript, with no framework, build step, package manager or server. Don't add any of these unless the owner asks.

| File | What it's for |
| --- | --- |
| `products.js` | Settings, page look, size chart and products. **The only file the owner needs for day-to-day changes.** |
| `index.html` | Temporary "drop coming soon" page, self-contained (own styles and script) |
| `store.html` | The store's page structure, link preview tags, and the menu and checkout dialogs. Set aside until the drop; it becomes `index.html` again when the store opens. |
| `styles.css` | All styles. Colours and fonts are set in `:root`. |
| `app.js` | Storefront first, then the product view and checkout |
| `apps-script.gs` | Runs in the owner's Google Sheet. The website doesn't load it. |
| `images/`, `fonts/` | Local images and fonts |
| `designs/` | The owner's large original artwork, if it's here. Never edit, publish or link to it. Put smaller copies in `images/`. |

`products.js` loads before `app.js`. Both are classic scripts that share global constants, not modules. Keep it that way: ES modules and `fetch()` of local files don't work when the owner previews the site by double-clicking `index.html`.

The whole folder may be published, including this file. Never put secrets or customer details in it.

## Run and check

Open `index.html` directly, or serve the folder with any static server. Chrome logs font preload errors when the file is opened directly. They're harmless, and don't appear on a server.

There's no test suite. After changing JavaScript, run:

```sh
node --check app.js
node --check products.js
```

Then check in a browser:

- **Widths:** 320, 390, 820 and 1440 px. The page must not scroll sideways.
- **Reduced motion:** turn it on and check that the giant word still fills the screen.
- **Storefront:** search (with and without matches), the menu, and the "Buy" link. Use the keyboard as well as a mouse.
- **Colours and cart:** change colours on both photos. In the cart, test different colours and sizes, quantities, limits, removing hoodies, and reloading. Check that the cart is kept after cancelling an order or a failed send, and that hoodies added later stay after the order is sent.
- **Checkout:** use both "Order now" and the cart. Go from choosing a size to the order ID, using both an Android user agent (payment link) and a computer (QR code). Also check the iPhone buttons if you change the pay step. Try missing details, a reload on the pay step, the back button, **Finish order**, and a failed send followed by a retry.

Use a fake response for `SHEET_WEBHOOK_URL` in tests. **Never send test orders to the owner's real sheet, and never make a payment.** Real payment tests are for the owner (README step 5). Don't leave test settings in `products.js`.

## Checkout rules

Mistakes here can lose orders or money. Don't change this behaviour unless the owner asks, and don't change checkout logic as part of design work.

1. **An order's ID and amount never change once it's created.** Its hoodies don't change either. The amount is price × quantity for each hoodie, added together, with nothing extra. The owner asked for this, so don't bring back the random paise. The customer may already have paid that exact amount, so a reload, going back or a retry must not create a new one.
2. **Keep money in whole paise.** Use `rupees()` to display an amount, and `plainAmount()` for UPI links, copying and the sheet.
3. **Save the order before the customer leaves for a UPI app.** Phones often reload the page when they return. Orders can be resumed for 48 hours and reopen automatically within the first hour.
4. **Don't clear an order too early.** Clear it only after the sheet returns `ok: true`, the customer taps the final WhatsApp button, the customer says they haven't paid, or it's over 48 hours old. A failed send must keep it. For cart orders, `finishOrder()` then uses `removeOrdered()` to remove only what was ordered. Creating, cancelling or failing to send an order must not change the cart.
5. **Never replace an unfinished order without asking.** That's what `unfinishedView()` is for.
6. **"I've paid" isn't proof of payment.** Don't tell customers their payment is confirmed. New orders stay `Pending` until the owner checks them.
7. **Build UPI links with `encodeURIComponent`.** `URLSearchParams` turns spaces into `+`, which some UPI apps show in the payee's name. Android uses `upi://`, iPhones get a button for each app, and computers get a QR code.
8. **Send orders as `text/plain`.** Apps Script can't answer the preflight request that `application/json` causes.
9. **Keep the back button working.** Opening the sheet adds `{ sheet: true }` to the browser history, so the phone's back button closes the sheet and the customer stays on the site. Close it with `requestClose()`. It can't be closed while an order is being sent.
10. **Keep the QR library's exact version and `integrity` hash.** If you change the version, update the hash.
11. **Change both sides together.** The site sends a list called `items`. The script also accepts a single hoodie from older pages. It saves one row for each order and lists every hoodie in Product, so the UTR and repeat order checks still work. Don't go back to sending `product`, `size` and `qty` separately. An old script could then save an incomplete order without warning, but it rejects `items`. If you change the order fields, order ID format, quantity limit or screenshot rules, update both `app.js` and `apps-script.gs`. Tell the owner to deploy a **New version** of the script (README step 3). New sheet columns also need a plan for existing rows, because the script only writes headers to an empty sheet.
12. **Keep the script's protections.** Anyone can send data to its public link, so keep its validation, lock, duplicate check and `text_()`, which stops customers' text running as a formula.
13. **Keep the `hoodie-store:details`, `hoodie-store:order` and `hoodie-store:cart` storage keys.** Renaming one loses customers' details, unfinished orders or carts. `loadOrder()` must still support saved orders without `items`. Use `store` instead of `localStorage`, which some in-app browsers block.
14. **Keep the UTR required.** It must be exactly 12 digits, and it's how the owner matches payments, because many orders have the same amount. `UTR_PATTERN` in `app.js` and `readOrder_()` in `apps-script.gs` must match. A valid format doesn't prove payment. If the UTR is wrong, tell customers who have already paid not to pay again. Keep the Sheet's repeated UTR warning.
15. **Only change `UPI_ID` if the owner gives you the exact new ID.** It's the account that receives real payments, on both phones and computers.
16. **The cart only stores the product ID, colour, size and quantity.** Always get names, photos and prices from `products.js`. `getCart()` leaves out anything that can't be ordered. "Order now" only orders the hoodie on screen and doesn't change the cart.
17. **Every order must include the colour.** Show it in the cart, checkout, Sheet and WhatsApp message, so the owner makes the right hoodie.

Pass text through `esc()` before adding it to `innerHTML`, including text from `products.js`. Otherwise, use `textContent`.

## Products

- Never reuse a product `id`. Carts and orders refer to it.
- Prices are whole rupees and include delivery.
- Hoodies are made to order. `99` for a size means customers can order it, and `0` means it's sold out. Don't describe hoodies as limited, in stock or ready to send.
- The size numbers don't go down by themselves. Don't suggest that it does, or that a hoodie is reserved.
- Each colour has its own photos, and all colours share the same `sizes`. A product without `colours` uses `images` instead. Only add colours the owner can make. The grey and beige photos are recoloured mockups, so keep `COLOUR_NOTE` until they're replaced with real photos.
- Use 4:5 WebP photos, about 1000 × 1250 px and under 150 KB. Give a replacement a new file name so customers don't see the old one.
- Don't invent facts about the store, such as reviews, sales, fabric details, "bestseller" labels, countdowns, or links to an institution. Make sure any claim is true before adding it.
- Keep the "Setup needed" bar, and don't fill in payment or contact settings with made-up values. If you add a setting the store can't work without, add it to the `missing` list in `renderPage()`.

## Design

The owner chose the direction: a hoodie in dark blue light on black with a huge cropped word across it, above a cream page with monospace text and product photos in uneven sizes. Borrow the composition of the reference, not its brand name, logo or photos.

**Colours:** use the variables in `:root`. Plain black (`#000`) and white (`#fff`, for text fields and the QR background) are also fine.

| Variable | Use |
| --- | --- |
| `--page` | Page background, and text on black |
| `--ink` | Text |
| `--soft`, `--tint`, `--line` | Secondary text, raised surfaces, control borders |
| `--blue` | Links, focus outlines and order IDs on cream |
| `--ice` | Links, focus outlines and highlights on black, and the unfinished order bar. Too pale for text on cream. |
| `--alert` | Errors and the "exact amount" reminder |
| `--amber` | Setup warning |

**Fonts:** Unbounded 900 is only for the giant word. Everything else is Sometype Mono at 400–700. Both are cut down to basic English letters, common punctuation and ₹, so check that any new symbol displays properly. Leave `letter-spacing` alone on the giant word, because changing it turns off the special joined letters.

**Shapes:** photos, text fields and dialogs have square corners. Buttons, search, navigation, and the size and quantity controls are rounded. Don't add card outlines, shadows or decorative gradients. The drawcord that shows checkout progress is intentional.

**Giant word:** `fitWord()` makes it 5% wider than the screen, so both ends are cropped. It then places the word 20px above the menu, using the actual bottom of its letters, so names with g or y don't cover the menu. `bottom` in the CSS is only a starting point. It measures the text at 100px, so never add a transition to `.word` or anything inside it. That includes the reduced-motion rules, where even a 0.01ms transition gives the wrong size.

**Hoodie at the top:** `HERO_CUTOUT` is the Knight mockup with blue light on the fabric, while the print keeps its own colours. `fitWord()` sizes it so the top `clear` part of the picture stays above the word's small letters. It measures this and the line the letters stand on with the empty 1ex `<i>` in `#word`, so don't remove it. Check short laptop screens (such as 1536 × 730) as well as phones. Don't recolour the product photos, because they need to show the real colour.

**Values that must match:**

- `renderHero()` and the `min-aspect-ratio: 1/1` rule in `styles.css` both decide when to switch between the tall and wide layouts. `renderHero()` only does this for `HERO_IMAGE` photos.
- The `76px` margin in `renderHero()` must be slightly more than `--bar` (`72px`). Otherwise, the top bar stays clear after a jump to the products, leaving cream icons on the cream page.

**Product grid:** the layout repeats every four products and must work with any number of them. With exactly two, large screens use a separate layout (see the `:has()` rules in `styles.css`). `productsInOrder()` puts the featured hoodie second, where the photo is biggest on computers. Keep the HTML in the same order as the page, so the keyboard order makes sense. Search switches to even columns using `.filtered`.

**Controls:** every control must do something. The bag icon opens the cart. There are no accounts, so there's no account icon. The owner asked to remove liked items, so don't add them back unless they ask. The owner also asked to remove the lookbook, shipping and returns sections. Don't add them back, or make up delivery or returns terms, unless they ask.

**Motion:** the top picture brightens once when the page loads. Other movement should only respond to something the customer does. Always support reduced motion.

**Accessibility:** keep visible focus outlines, labels on icon buttons, readable contrast, and touch targets of about 44px or more. Check that text over the photo is readable on its brightest parts. Keep form text at 16px or larger, because iPhones zoom in on anything smaller.

**Writing:** use plain words and sentence case. Product names and the "Buy" link are capitalised with CSS, so write them normally. Error messages should say what went wrong and what to do next. If a payment may have been made, say clearly whether the customer should pay again.

## Finishing a change

- Keep changes small and follow the existing style: two-space indents, double quotes and semicolons in the website's JavaScript. Only add comments to explain why something is needed.
- Update `README.md` if you change a setting, file or step the owner uses. Update this file if you change one of its rules.
- Tell the owner what you checked, what you couldn't check, and what they need to do, such as putting the site online again or deploying a new version of the script.
- Don't publish the site, push code or change the live script unless the owner asks.
