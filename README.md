# Hoodie store

A one-page store that takes UPI payments directly and saves orders to a Google Sheet. There's no server, monthly fee or build step.

| File | What it's for |
| --- | --- |
| `products.js` | **Your settings, products and sizes** |
| `index.html` | For now, a "drop coming soon" page. It's what visitors see. |
| `store.html` | The full store, set aside until the drop. To open the store, delete `index.html` and rename `store.html` to `index.html`. |
| `styles.css` | Colours and layout |
| `app.js` | Search, cart, product view and checkout |
| `apps-script.gs` | Goes in your Google Sheet; not used by the website itself |
| `images/`, `fonts/` | Photos and fonts |
| `AGENTS.md` | Instructions for AI coding tools; not used by the website itself |

## Set up your store

1. Fill in your settings in `products.js`.
2. Check your products and replace the placeholder size chart.
3. Connect a Google Sheet.
4. Put the site online.
5. Place a real test order.

A yellow "Setup needed" bar lists any main settings you still need to change. It doesn't check your products, sizes or size chart.

## 1. Fill in your settings

Open `products.js` and edit the top section:

| Setting | What to enter |
| --- | --- |
| `BRAND_NAME` | Your store name |
| `UPI_ID` | The UPI ID that receives the money. **Check every character: UPI payments are hard to reverse.** |
| `PAYEE_NAME` | The name registered with that UPI ID |
| `WHATSAPP_NUMBER` | Country code and number, digits only, such as `919876543210` |
| `SHEET_WEBHOOK_URL` | The link from step 3 |
| `CONTACT_EMAIL` | Your email address, shown in the footer |
| `TAGLINE` | The short line above your hoodies |
| `LOGO_IMAGE` | Optional, such as `"images/logo.webp"`. Leave it as `""` to show your name as text. |

Also change the title and description near the top of `index.html`. WhatsApp and Instagram use these for link previews, and they can't read `products.js`. The preview image, `images/share.jpg`, is ready. It shows the hoodie from the top of the page, so its fabric looks blue there too. Once the site is online, follow the note next to `og:image` to turn it on.

Everything in these files is public. Never put a password, UPI PIN or bank login in them.

### Use a merchant UPI ID if you can

UPI apps can block or limit payments that start from a website link and go to a **personal** UPI ID. A merchant UPI ID, such as one from a UPI app's business account, is usually more reliable. Even then, test it in each app. If an app blocks the payment, customers can use **Copy UPI ID** and **Copy amount** to pay by hand.

## 2. Edit products

Each hoodie in `PRODUCTS` looks like this:

```js
{
  id: "knight",
  name: "Knight",
  price: 999,
  colours: [
    { name: "White", swatch: "#f7f7f5", images: ["images/knight-back.webp", "images/knight-front.webp"] },
    { name: "Grey", swatch: "#acaeb1", images: ["images/knight-back-grey.webp", "images/knight-front-grey.webp"] },
  ],
  sizes: { S: 99, M: 99, L: 99, XL: 99, XXL: 99 },
  description: "Pullover hoodie. On the back...",
},
```

- **Add a hoodie:** copy a whole block, from `{` to `},`, and give it a new `id`.
- **Remove a hoodie:** delete its whole block.
- **Sizes:** hoodies are made to order, so every size is set to `99`, which means customers can order it. Each order can have up to 10 hoodies, with up to 5 of the same design, colour and size. To change these limits, edit `MAX_QTY` and `MAX_ORDER_QTY` in both `app.js` and `apps-script.gs`, then deploy a **New version** of the script.
- **Add a colour:** copy a line in `colours`, then change its name, photos and `swatch` (the colour of the small dot). The first colour is shown first.
- **Stop selling a colour:** delete its line. Keep at least one colour. If you rename or delete a colour, it's removed from customers' carts. Unfinished orders don't change.
- **Stop selling a size:** set it to `0`. This applies to every colour of that hoodie. When every size is `0`, the hoodie shows a "Sold out" badge.
- **If you keep stock later:** replace `99` with how many you have. Numbers below 5 show "Only 2 left", for example. They **don't go down by themselves**, so change them as you sell, then put the site online again. Two people can still order the last hoodie at the same time.
- **Price:** this is the full price, including delivery. Checkout adds nothing to it.

The size chart (`SIZE_CHART` in `products.js`) is a **placeholder**. Replace it with your real one before you open, and check that each description matches the hoodie you'll make.

### Photos

The grey and beige photos are digital previews made from your white mockups. **Compare them with your printer's real fabric colours before selling**, and replace them if they don't match. `COLOUR_NOTE` in `products.js` tells customers that the photos are previews. Set it to `""` once every colour has a real photo.

**Keep your large original designs out of the folder you put online.** The website doesn't use `designs/`. It's about 200 MB, some hosts won't accept files that big, and anyone could download your print-quality artwork. `.gitignore` keeps it out of git, so it isn't uploaded to GitHub or to a host that builds from GitHub. If you upload the folder to a host directly, move `designs/` somewhere else first.

Use portrait (4:5) WebP photos, about 1000 × 1250 px and under 150 KB each. [Squoosh](https://squoosh.app) converts photos for free: choose WebP at about 75 quality. Put them in `images/`. File names must match exactly, including capital letters. Give a replacement photo a new file name so customers don't see the old one.

### Preview your changes

Open `index.html` in a browser. A computer shows the QR code; you'll see the payment buttons once the site is online and you open it on a phone.

## 3. Connect a Google Sheet

1. Create a blank sheet at [sheets.new](https://sheets.new) using your store's Google account.
2. Select **Extensions > Apps Script**. Start from this menu so the script is linked to your sheet.
3. Delete the sample code, paste in all of `apps-script.gs`, and save.
4. Choose **setup** in the function list at the top and select **Run**.
5. Allow the permissions. If Google says the app isn't verified, check that this is the script you just pasted. Then select **Advanced > Go to (project name)**. The script needs access to Sheets and Drive to save orders and screenshots. Your sheet should now have an **Orders** tab.
6. Select **Deploy > New deployment**. Next to "Select type", choose the gear icon, then **Web app**.
7. Use these settings, then select **Deploy**:
   - **Execute as:** Me
   - **Who has access:** Anyone (*not* "Anyone with Google account")
8. Copy the **Web app URL** ending in `/exec`. Don't use the `/dev` link, which only works for you.
9. Open that link in a private browser window. You should see `{"ok":true,"message":"Order webhook is running"}`. If it asks you to sign in, check **Who has access**. Some school and work accounts don't offer "Anyone", so use a personal Gmail account instead.
10. Paste the link into `products.js`:

    ```js
    const SHEET_WEBHOOK_URL = "https://script.google.com/macros/s/XXXX/exec";
    ```

**If you change the script later:** saving it doesn't update the live version. Select **Deploy > Manage deployments**, then **Edit** (the pencil icon). Under **Version**, choose **New version**, then select **Deploy**. This keeps the same link. "New deployment" creates a new one.

Each order has one row, even if it has several hoodies. **Product** lists each one, such as "2 × Knight (Grey), size M". **Qty** is the total number of hoodies, and **Size** lists the sizes in the order. Use **Product** when making the hoodies.

Don't rename or rearrange the first 14 columns, or rename the **Orders** tab. You can add your own columns to the right. Screenshots are saved in a private Drive folder called "Hoodie store payment screenshots". To let someone else see them, share that folder with them.

**If you leave `SHEET_WEBHOOK_URL` empty,** orders aren't saved to a sheet. Customers are asked to send their order on WhatsApp, and you only receive it if they press send.

## 4. Put the site online

The site works on any static host, but **check that your plan allows a store**. These rules were checked in November 2026 and may change:

| Host | Can you run a store on the free plan? |
| --- | --- |
| Vercel Hobby | **No.** The [terms](https://vercel.com/legal/terms) limit it to "personal or non-commercial use". Use it for previews, and a paid plan for a live store. |
| GitHub Pages | **No.** Its [limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits) don't allow online businesses or e-commerce sites. |
| Cloudflare Pages | **Possibly.** Its [Pages limits](https://developers.cloudflare.com/pages/platform/limits/) and [service-specific terms](https://www.cloudflare.com/service-specific-terms-application-services/) didn't mention a ban on stores. Its main terms weren't checked, so read [those](https://www.cloudflare.com/terms/) before you launch. |

### Vercel

**With GitHub (easiest to update):**

1. Create a repository on [GitHub](https://github.com/new) and upload everything in this folder except `designs`, including `images` and `fonts`. Keep `index.html` at the top level, not inside another folder.
2. In [Vercel](https://vercel.com/new), import the repository.
3. Set **Framework Preset** to **Other**. Leave the build command and output directory empty.
4. Select **Deploy**. Vercel updates the site whenever you change a file on GitHub.

**From your computer:** install [Node.js](https://nodejs.org), open a terminal in this folder, and run `npx vercel --prod`. Run it again after each change.

### Cloudflare Pages

Sign in to the [Cloudflare dashboard](https://dash.cloudflare.com) and create a **Pages** project. Either upload this folder directly or connect your GitHub repository. Choose no framework and leave the build command empty. If it asks for an output directory, use the top-level folder (`/`).

If you upload directly, upload the folder again after each change. With GitHub, the site updates by itself.

## 5. Place a test order

Set one hoodie's price to `1` for the test, and **change it back afterwards**.

1. Open the live site **from an Instagram link and a WhatsApp link**, on both Android and iPhone if you can. Their built-in browsers may not open UPI apps.
2. Pay, then return to the site. Check that the order ID and amount haven't changed.
3. Check the payee name, and that the right amount reaches your account. Test each UPI app your customers use, and note where each one shows its 12-digit UTR.
4. Try to continue without a UTR, and check that the site stops you. Then enter the real UTR, add a small screenshot and tap **I've paid**. Check for a new **Pending** row in the sheet and a screenshot link that opens.
5. Check the WhatsApp message, then scan the QR code from a computer.

## Handle orders

**"Pending" doesn't mean paid.** Anyone can enter a made-up UTR, and screenshots can be faked. The site checks only that the UTR has 12 digits, not that the payment is real. Before you ship:

1. Find the payment with the same **UTR** in your **bank or UPI app**, and check that the money arrived. Don't rely on the screenshot.
2. Check that the amount is right: **price × quantity for each hoodie listed, added together**. Someone with technical skills could change the amount sent by the site.
3. Check the **Notes** column. It shows when an order has the same UTR or order ID as another order. Don't ship until you know which order the payment is for.
4. Change **Status** from Pending to Paid, then Shipped once you've made and sent the hoodie. If you keep stock, update your numbers too.

**Many orders will have the same amount,** so match payments by UTR, not by amount. Each UTR should belong to only one order. If someone entered the wrong UTR, compare the payer's name, payment time and order ID, or message them.

**If you receive a payment but there's no order,** the customer probably didn't tap "I've paid". The order ID may be in the payment note. Customers can return to the site in the same browser within 48 hours and tap **Finish order**. They can also message you on WhatsApp.

The webhook link is public, so people could send fake orders. If you get spam, create a new deployment, put its link in `products.js`, update the live site, then archive the old deployment.

The sheet and screenshots contain customers' personal details. Share them only with people who need them, and delete them when you no longer need them. The cart stays in the customer's browser. It doesn't contain personal details. When a cart order is complete, only the hoodies in that order are removed from the cart. Unfinished orders and delivery details also stay in the browser. These orders and details are cleared when the order reaches your sheet, or when the customer taps the WhatsApp button on the "Send us your order on WhatsApp" screen. An unfinished order older than 48 hours is cleared the next time the customer visits, along with the details. Details entered without reaching the payment step stay until the customer completes an order or clears their browser data.

## Fix common problems

| Problem | What to do |
| --- | --- |
| The page has no products | Check `products.js` for a missing quote, comma or bracket. Press F12 and open **Console** to find the line. |
| "Your order didn't reach us" | Open the `/exec` link in a private window (step 3.9). If it works, check **Executions** in Apps Script for an error. |
| Orders fail after you update the website | You may still be using an older script. Replace its code with the latest `apps-script.gs`, then deploy a **New version** (see the end of step 3). |
| Script changes aren't live | Deploy a **New version** (see the end of step 3). |
| The UPI app doesn't open, or blocks the payment | Use the copy buttons. Instagram's browser may be blocking the link, or the app may be limiting payments to a personal UPI ID. |
| The QR code doesn't appear | It's only shown on computers, and needs access to `cdn.jsdelivr.net`. An ad blocker or office network may block it. |
| An old photo still appears | Give the new photo a different file name. |

## Change the look

These settings are in `products.js`, under "The look of the page":

| Setting | What it changes |
| --- | --- |
| `HERO_WORD` | The giant word on the top photo. It stretches to fill the screen, and 4–8 letters looks best. Set it to `""` to use your store name. |
| `HERO_CUTOUT` | The hoodie at the top. Use a WebP with a see-through background, about 1500 px wide. `clear` sets how much of the picture stays above the word's small letters, so `0.8` means the top 80%. Taller letters can still overlap the sides. Set `src` to `""` to use `HERO_IMAGE` instead. |
| `HERO_IMAGE` | The top photo, used only when `HERO_CUTOUT` has no `src`. `wide` is for computers (16:9, about 2000 × 1125 px). `tall` is for phones (about 3:4, such as 1080 × 1500 px). Use dark photos, and keep the main subject near the top so the word doesn't cover it. |
| `FEATURED_PRODUCT` | The `id` of the hoodie in the "Buy" link. It's also the biggest photo on computers. If it's sold out, the first hoodie in stock takes its place. |

The hoodie at the top is your Knight mockup with blue lighting added, so its fabric looks blue there. The product photos show the hoodie as white. The `HERO_IMAGE` photos are **computer-made placeholders** that don't show your real hoodies. They only appear if `HERO_CUTOUT` has no `src`.

Search looks through hoodie names, colours and descriptions.

The colours are at the top of `styles.css`, under `:root`. If you change them, keep the text easy to read. The fonts are Unbounded and Sometype Mono, both free under the SIL Open Font License. The font files include basic English letters, numbers, common punctuation and ₹. Other scripts, such as Hindi or Assamese, use the customer's device font.
