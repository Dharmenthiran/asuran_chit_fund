// Paste this into https://script.google.com (signed in as asuranchitfund@gmail.com)
// Deploy -> New deployment -> Web app -> Execute as: Me -> Who has access: Anyone

const FOLDER_ID = "1Q0G5MBte1i2dwX0GuP_AF228HraFccN6";
const SECRET_TOKEN = "asuran-drive-backup-2026"; // Set the same value as GDRIVE_WEBHOOK_SECRET in Render

function doPost(e) {
  try {
    const data = JSON.parse(e.postData.contents);
    if (SECRET_TOKEN && data.secret !== SECRET_TOKEN) {
      return ContentService.createTextOutput(JSON.stringify({ ok: false, error: "Unauthorized" }))
        .setMimeType(ContentService.MimeType.JSON);
    }
    const folder = DriveApp.getFolderById(FOLDER_ID);
    const filename = data.filename || ("asuran_backup_" + new Date().toISOString() + ".json");
    const file = folder.createFile(filename, data.content, MimeType.PLAIN_TEXT);
    return ContentService.createTextOutput(JSON.stringify({ ok: true, fileId: file.getId(), name: file.getName() }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}
