/**
 * Saves website orders to this Google Sheet and payment screenshots to Drive.
 *
 * Setup steps are in README.md. In short: open your Sheet, go to
 * Extensions > Apps Script, paste this file, run `setup` once, then deploy it
 * as a web app that runs as "Me" and can be accessed by "Anyone".
 *
 * After any change here: Deploy > Manage deployments > Edit > New version.
 * That keeps the same URL. "New deployment" creates a different one.
 */

const SHEET_NAME = 'Orders';
const FOLDER_NAME = 'Hoodie store payment screenshots';
const MAX_SCREENSHOT_BYTES = 2 * 1024 * 1024;

// Keep these in step with app.js
const MAX_QTY = 5;         // of the same hoodie, colour and size
const MAX_ORDER_QTY = 10;  // in one order

const HEADERS = [
  'Order ID', 'Timestamp', 'Product', 'Size', 'Qty', 'Amount',
  'Name', 'Phone', 'Address', 'Pincode', 'UTR', 'Screenshot', 'Status', 'Notes',
];
const COL = HEADERS.reduce(function (map, header, i) { map[header] = i; return map; }, {});

const IMAGE_TYPES = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heif',
};

/** Run this once from the editor. It asks for permission and creates the sheet and folder. */
function setup() {
  const sheet = getSheet_();
  const folder = getFolder_();
  console.log('Ready. Sheet: "' + sheet.getName() + '". Screenshots folder: ' + folder.getUrl());
}

/** Open the web app URL in a browser to check that it's live. */
function doGet() {
  return json_({ ok: true, message: 'Order webhook is running' });
}

function doPost(e) {
  // Handle one order at a time, so a retry can't add the same order twice
  const lock = LockService.getScriptLock();
  let locked = false;
  try {
    const order = readOrder_(e);
    lock.waitLock(30000);
    locked = true;

    const sheet = getSheet_();
    const existing = sheet.getLastRow() > 1
      ? sheet.getRange(2, 1, sheet.getLastRow() - 1, HEADERS.length).getValues()
      : [];

    const alreadySaved = existing.some(function (row) {
      return String(row[COL['Order ID']]) === order.orderId && String(row[COL['Phone']]) === order.phone;
    });
    if (alreadySaved) return json_({ ok: true, duplicate: true });

    const notes = findConflicts_(existing, order);

    // If the screenshot can't be saved, still save the order
    let screenshotLink = '';
    if (order.screenshot) {
      try {
        screenshotLink = saveScreenshot_(order);
      } catch (err) {
        console.error(err);
        notes.push('Screenshot not saved: ' + err.message);
      }
    }

    sheet.appendRow([
      text_(order.orderId),
      order.timestamp,
      text_(order.product),
      text_(order.size),
      order.qty,
      order.amount,
      text_(order.name),
      text_(order.phone),
      text_(order.address),
      text_(order.pincode),
      text_(order.utr),
      screenshotLink,
      'Pending',
      text_(notes.join(' | ')),
    ]);
    SpreadsheetApp.flush(); // finish writing before the next order is checked

    return json_({ ok: true });
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: String(err.message || err) });
  } finally {
    if (locked) lock.releaseLock();
  }
}

/** Checks the order again here, because anyone can send data to this URL. */
function readOrder_(e) {
  if (!e || !e.postData || !e.postData.contents) throw new Error('No order data received');
  const data = JSON.parse(e.postData.contents);

  const clean = function (value, maxLength) {
    return String(value === undefined || value === null ? '' : value).trim().slice(0, maxLength);
  };
  const sentAt = new Date(data.timestamp);

  // Pages opened before the cart was added send one hoodie without a list.
  // Line breaks are removed, so nobody can fake an extra line in the sheet.
  const sent = Array.isArray(data.items) ? data.items : [data];
  if (sent.length < 1 || sent.length > MAX_ORDER_QTY) throw new Error('Invalid number of items');
  const items = sent.map(function (item) {
    const oneLine = function (value, maxLength) { return clean(value, maxLength).replace(/\s+/g, ' '); };
    return {
      product: oneLine(item && item.product, 100),
      colour: oneLine(item && item.colour, 30),
      size: oneLine(item && item.size, 10),
      qty: Number(item && item.qty),
    };
  });
  items.forEach(function (item) {
    if (!item.product || !item.size) throw new Error('Missing product or size');
    if (!(Math.floor(item.qty) === item.qty && item.qty >= 1 && item.qty <= MAX_QTY)) throw new Error('Invalid quantity');
  });
  const totalQty = items.reduce(function (sum, item) { return sum + item.qty; }, 0);
  if (totalQty > MAX_ORDER_QTY) throw new Error('Too many hoodies');

  const order = {
    orderId: clean(data.orderId, 20),
    timestamp: isNaN(sentAt.getTime()) ? new Date() : sentAt,
    // One line for each hoodie, such as "2 × Knight (Grey), size M"
    product: items.map(function (item) {
      return item.qty + ' × ' + item.product + (item.colour ? ' (' + item.colour + ')' : '') + ', size ' + item.size;
    }).join('\n'),
    size: items.map(function (item) { return item.size; })
      .filter(function (size, i, all) { return all.indexOf(size) === i; }).join(', '),
    qty: totalQty,
    amount: Number(data.amount),
    name: clean(data.name, 80),
    phone: clean(data.phone, 10),
    address: clean(data.address, 500),
    pincode: clean(data.pincode, 6),
    utr: clean(data.utr, 40),
    screenshot: typeof data.screenshot === 'string' ? data.screenshot : '',
  };

  if (!/^HD-\d{6}-[A-Z0-9]{4}$/.test(order.orderId)) throw new Error('Invalid order ID');
  if (!(order.amount > 0 && isFinite(order.amount))) throw new Error('Invalid amount');
  if (!order.name || !order.address) throw new Error('Missing name or address');
  if (!/^\d{10}$/.test(order.phone)) throw new Error('Invalid phone number');
  if (!/^\d{6}$/.test(order.pincode)) throw new Error('Invalid pincode');
  if (!/^\d{12}$/.test(order.utr)) throw new Error('Invalid UTR');
  return order;
}

/** Adds a note when another order could be confused with this one. */
function findConflicts_(rows, order) {
  const notes = [];
  rows.forEach(function (row) {
    const id = String(row[COL['Order ID']]);
    if (id === order.orderId) {
      notes.push('Same order ID as another customer');
    }
    if (String(row[COL['UTR']]) === order.utr) {
      notes.push('Same UTR as ' + id);
    }
  });
  return notes;
}

/** Saves the image and returns its link. The file stays private to your account. */
function saveScreenshot_(order) {
  const match = /^data:(image\/[a-z]+);base64,/.exec(order.screenshot.slice(0, 60));
  if (!match || !IMAGE_TYPES[match[1]]) throw new Error('unsupported image type');

  const base64 = order.screenshot.slice(match[0].length);
  if (base64.length > Math.ceil(MAX_SCREENSHOT_BYTES / 3) * 4) throw new Error('image is over 2 MB');

  const fileName = order.orderId + '.' + IMAGE_TYPES[match[1]];
  const blob = Utilities.newBlob(Utilities.base64Decode(base64), match[1], fileName);
  return getFolder_().createFile(blob).getUrl();
}

function getSheet_() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  if (!book) throw new Error('Open the script from your Sheet: Extensions > Apps Script');

  const sheet = book.getSheetByName(SHEET_NAME) || book.insertSheet(SHEET_NAME);
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(HEADERS);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, HEADERS.length).setFontWeight('bold');
    sheet.getRange(2, COL['Timestamp'] + 1, sheet.getMaxRows() - 1, 1).setNumberFormat('dd mmm yyyy, hh:mm');
    sheet.getRange(2, COL['Amount'] + 1, sheet.getMaxRows() - 1, 1).setNumberFormat('0.00');
  }
  return sheet;
}

function getFolder_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('FOLDER_ID');
  if (id) {
    try {
      const saved = DriveApp.getFolderById(id);
      if (!saved.isTrashed()) return saved;
    } catch (err) {
      console.warn('Screenshots folder not found, creating a new one');
    }
  }
  const folder = DriveApp.createFolder(FOLDER_NAME);
  props.setProperty('FOLDER_ID', folder.getId());
  return folder;
}

/**
 * The leading ' makes Sheets store the value as plain text. This keeps leading
 * zeros and long UTRs intact, and stops a customer's text (such as a name
 * starting with "=") from running as a formula in your Sheet.
 */
function text_(value) {
  return value ? "'" + value : '';
}

function json_(data) {
  return ContentService.createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}
