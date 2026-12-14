// Google Apps Script (a standalone project, "nehalalaa.com contact log") that writes into the
// "nehalalaa.com messages" Google Sheet, found by SHEET_ID. Deployed as a web app (Execute as: me, Who has access: Anyone). Its /exec URL goes in the
// Vercel env var CONTACT_WEBHOOK_URL; the backend POSTs each visitor message here as JSON and
// this adds it as a row. The URL is the only key, so it lives only in Vercel, never on the site.

const SHEET_ID = '17J6Yfr892nFaUF904FFcdI87oMlOMxQOog4lj1pLKo8';
const COLUMNS = ['at', 'name', 'email', 'reason', 'message', 'context', 'source'];

function doPost(e) {
  const data = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  if (!data.email || !data.message) return reply({ ok: false });
  const sheet = SpreadsheetApp.openById(SHEET_ID).getSheets()[0];
  if (sheet.getLastRow() === 0) sheet.appendRow(COLUMNS);
  // a leading ' stops Sheets from running anything that looks like a formula
  sheet.appendRow(COLUMNS.map((k) => {
    const v = String(data[k] == null ? '' : data[k]).slice(0, 2000);
    return /^[=+\-@]/.test(v) ? "'" + v : v;
  }));
  return reply({ ok: true });
}

function reply(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// Run once from the editor to grant access to the Sheet.
function setup() {
  SpreadsheetApp.openById(SHEET_ID).getName();
}
