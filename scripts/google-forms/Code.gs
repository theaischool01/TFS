/**
 * ============================================================================
 * Finance Secretary's Integrated Management System (Finance IMS)
 * Google Forms -> Live Server-to-Server Integration Script
 * ============================================================================
 *
 * HOW TO SET UP (NO GOOGLE CLOUD PROJECT OR PAID TOOLS REQUIRED):
 *   1. Open your Google Form ("Finance IMS - Court Case Details") in edit mode.
 *   2. Click the three-dots menu (top right) -> "Apps Script".
 *   3. Delete any starter code and paste THIS ENTIRE FILE.
 *   4. Below, fill in ONLY:
 *        - ENDPOINT_URL   (your Railway URL + /api/integrations/google-forms)
 *        - WEBHOOK_SECRET (the exact GOOGLE_FORMS_WEBHOOK_SECRET set in Railway)
 *   5. Click Save (Ctrl+S).
 *   6. Select "setupIntegration" in the top function dropdown and click Run.
 *   7. Approve the Google permissions prompt once (Form, Drive, Sheets, External Requests).
 *   8. After setup succeeds, you may replace WEBHOOK_SECRET below with "" because
 *      it is safely saved in Apps Script Project Settings -> Script Properties.
 *   9. Submit a sample response on the Google Form and check Finance IMS!
 *
 * TO RETRY ANY FAILED DELIVERY LATER:
 *   Select "retryFailedSubmissions" in the top function dropdown and click Run.
 */

// ============================================================================
// STEP 1: FILL IN THESE TWO VALUES BEFORE RUNNING setupIntegration()
// ============================================================================
var ENDPOINT_URL =
  "https://YOUR-RAILWAY-APP.up.railway.app/api/integrations/google-forms";
var WEBHOOK_SECRET = ""; // Paste your 32+ char GOOGLE_FORMS_WEBHOOK_SECRET here before running setupIntegration()

// ============================================================================
// VERIFIED FINANCE IMS GOOGLE FORM CONFIGURATION (DO NOT CHANGE)
// ============================================================================
var EXPECTED_FORM_ID = "1VJRrKk9uJfP7TN6-ArscyQCIsWbo9Vv-t49XmSu0wh8";
var CONNECTED_SPREADSHEET_ID = "1Y-KvtAp5i2LsyZeoDEGKTRXlC_P9odrWtW3-TQji53c";
var DELIVERY_LOG_SHEET_NAME = "Finance IMS Delivery Log";
var IST_TIMEZONE = "Asia/Kolkata";
var MAX_DOCUMENT_BYTES = 10 * 1024 * 1024; // 10 MB

var VERIFIED_ITEM_IDS = {
  court_number: 81590744,
  case_number: 961607415,
  contempt_number: 1235873025,
  rit_number: 1514535679,
  token: 1777881069,
  status: 302043718,
  compliance_amount: 750530394,
  hearing_date: 1193787857,
};

var DOCUMENT_QUESTION_TITLE = "Case Document Upload";

var CANONICAL_STATUSES = [
  "Admission",
  "Compliance",
  "Conditional Appearance",
  "Form 1",
  "Form 2",
  "Counter-affidavit",
  "Disposed",
];

var PROP_ENDPOINT_URL = "FINANCE_IMS_ENDPOINT_URL";
var PROP_WEBHOOK_SECRET = "FINANCE_IMS_WEBHOOK_SECRET";
var PROP_DOCUMENT_ITEM_ID = "FINANCE_IMS_DOCUMENT_ITEM_ID";
var EMPTY_SHA256 =
  "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

// ============================================================================
// ONE-CLICK SETUP & VALIDATION FUNCTIONS
// ============================================================================

/**
 * Run this function ONCE to save settings, verify the Google Form structure,
 * create the Delivery Log sheet tab, and install the automatic submit trigger.
 */
function setupIntegration() {
  var props = PropertiesService.getScriptProperties();

  var resolvedUrl = (
    (ENDPOINT_URL || "").trim() &&
    ENDPOINT_URL.indexOf("YOUR-RAILWAY-APP") === -1
      ? ENDPOINT_URL
      : props.getProperty(PROP_ENDPOINT_URL) || ""
  ).trim();

  var resolvedSecret = (
    (WEBHOOK_SECRET || "").trim() ||
    props.getProperty(PROP_WEBHOOK_SECRET) ||
    ""
  ).trim();

  if (!/^https:\/\/.+/i.test(resolvedUrl)) {
    throw new Error(
      "ENDPOINT_URL must start with https:// (replace YOUR-RAILWAY-APP with your live Railway domain)."
    );
  }
  if (resolvedSecret.length < 24) {
    throw new Error(
      "WEBHOOK_SECRET must be at least 24 characters and match GOOGLE_FORMS_WEBHOOK_SECRET in Railway."
    );
  }

  // 1. Open and validate the exact Finance IMS Google Form
  var form = openVerifiedForm_();
  validateVerifiedQuestions_(form);
  var documentItemId = discoverDocumentItemId_(form);

  // 2. Save settings securely into Script Properties
  props.setProperties(
    {
      FINANCE_IMS_ENDPOINT_URL: resolvedUrl,
      FINANCE_IMS_WEBHOOK_SECRET: resolvedSecret,
      FINANCE_IMS_DOCUMENT_ITEM_ID: String(documentItemId),
    },
    false
  );

  // 3. Ensure Delivery Log sheet tab exists in connected spreadsheet
  var logSheet = ensureDeliveryLogSheet_();

  // 4. Remove any existing onFormSubmit triggers for this script to avoid duplicates
  var existingTriggers = ScriptApp.getProjectTriggers();
  for (var i = 0; i < existingTriggers.length; i++) {
    if (existingTriggers[i].getHandlerFunction() === "onFormSubmit") {
      ScriptApp.deleteTrigger(existingTriggers[i]);
    }
  }

  // 5. Install one clean Form-bound installable submit trigger
  ScriptApp.newTrigger("onFormSubmit")
    .forForm(form)
    .onFormSubmit()
    .create();

  Logger.log("====================================================");
  Logger.log("Finance IMS Google Forms Integration Setup COMPLETE!");
  Logger.log("Form Title: " + form.getTitle());
  Logger.log("Form ID verified: " + form.getId());
  Logger.log(
    "Auto-discovered '" +
      DOCUMENT_QUESTION_TITLE +
      "' Item ID: " +
      documentItemId
  );
  Logger.log("Delivery Log Tab: " + logSheet.getName());
  Logger.log("Target Endpoint: " + resolvedUrl);
  Logger.log("Webhook Secret: saved in Script Properties (hidden)");
  Logger.log("Installable Trigger: onFormSubmit -> ACTIVE (1 trigger)");
  Logger.log(
    "Reminder: You may now clear WEBHOOK_SECRET at the top of Code.gs and save."
  );
  Logger.log("====================================================");
}

/**
 * Optional read-only check: validates Form ID, all 8 numeric question IDs,
 * auto-discovers the Case Document Upload item, and checks Spreadsheet access
 * without modifying triggers or sending data.
 */
function testConfigurationOnly() {
  var form = openVerifiedForm_();
  validateVerifiedQuestions_(form);
  var docId = discoverDocumentItemId_(form);
  var sheet = ensureDeliveryLogSheet_();
  var props = PropertiesService.getScriptProperties();

  Logger.log("Form verified: " + form.getTitle() + " (" + form.getId() + ")");
  Logger.log("Collects email enabled: " + form.collectsEmail());
  Logger.log("Auto-discovered upload question ID: " + docId);
  Logger.log("Delivery Log tab ready: " + sheet.getName());
  Logger.log(
    "Configured Endpoint: " +
      (props.getProperty(PROP_ENDPOINT_URL) || "(not saved yet)")
  );
  Logger.log(
    "Webhook Secret configured: " +
      (props.getProperty(PROP_WEBHOOK_SECRET) ? "YES" : "NO")
  );
}

// ============================================================================
// INSTALLABLE FORM SUBMIT TRIGGER HANDLER
// ============================================================================

/**
 * Automatically runs whenever a respondent submits the Google Form.
 * Do not run directly without a form submission event; use retryFailedSubmissions()
 * to process historical or failed responses.
 */
function onFormSubmit(e) {
  if (!e || !e.response) {
    throw new Error(
      "onFormSubmit must be executed by a Form-bound installable trigger (e.response missing)."
    );
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var form = openVerifiedForm_();
    deliverSingleResponse_(form, e.response, false);
  } finally {
    lock.releaseLock();
  }
}

// ============================================================================
// RETRY & RECONCILIATION FUNCTION
// ============================================================================

/**
 * Retries all FAILED/ERROR rows in "Finance IMS Delivery Log" AND picks up any
 * Google Form responses that were never recorded in the delivery log.
 * Safe to run anytime: the backend enforces idempotency by response_id.
 */
function retryFailedSubmissions() {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);

  try {
    var form = openVerifiedForm_();
    var sheet = ensureDeliveryLogSheet_();
    var existingStatusById = readDeliveryLogMap_(sheet);
    var responses = form.getResponses();

    var retried = 0;
    var skipped = 0;
    var succeeded = 0;
    var failed = 0;

    for (var i = 0; i < responses.length; i++) {
      var resp = responses[i];
      var respId = resp.getId();
      var entry = existingStatusById[respId];

      if (
        entry &&
        (entry.status === "IMPORTED" ||
          entry.status === "PENDING_REVIEW" ||
          entry.status === "REJECTED")
      ) {
        skipped++;
        continue;
      }

      retried++;
      var ok = deliverSingleResponse_(form, resp, true);
      if (ok) succeeded++;
      else failed++;
    }

    Logger.log(
      "Retry complete. Total form responses=" +
        responses.length +
        ", skipped(already synced)=" +
        skipped +
        ", retried=" +
        retried +
        ", succeeded=" +
        succeeded +
        ", failed=" +
        failed
    );
  } finally {
    lock.releaseLock();
  }
}

// ============================================================================
// CORE DELIVERY & SIGNING HELPERS
// ============================================================================

function deliverSingleResponse_(form, formResponse, isRetry) {
  var props = PropertiesService.getScriptProperties();
  var endpointUrl = (props.getProperty(PROP_ENDPOINT_URL) || "").trim();
  var webhookSecret = (props.getProperty(PROP_WEBHOOK_SECRET) || "").trim();

  if (!endpointUrl || !webhookSecret) {
    throw new Error(
      "Integration is not configured. Run setupIntegration() first."
    );
  }

  var formId = form.getId();
  if (formId !== EXPECTED_FORM_ID) {
    throw new Error("Unexpected Form ID: " + formId);
  }

  var documentItemId = discoverDocumentItemId_(form);
  var responseId = formResponse.getId();
  var submittedDate = formResponse.getTimestamp() || new Date();
  var submittedAtIso = submittedDate.toISOString();

  // Only treat respondent email as verified if the Form actually collects email addresses
  var respondentEmail = "";
  var identityVerified = false;
  try {
    var rawEmail = formResponse.getRespondentEmail();
    if (form.collectsEmail() && rawEmail && String(rawEmail).trim()) {
      respondentEmail = String(rawEmail).trim().toLowerCase();
      identityVerified = true;
    }
  } catch (_err) {
    respondentEmail = "";
    identityVerified = false;
  }

  // Extract answers by verified numeric item ID
  var answersById = {};
  var itemResponses = formResponse.getItemResponses();
  for (var i = 0; i < itemResponses.length; i++) {
    var ir = itemResponses[i];
    answersById[ir.getItem().getId()] = ir.getResponse();
  }

  var courtNumber = cleanText_(answersById[VERIFIED_ITEM_IDS.court_number]);
  var caseNumber = cleanText_(answersById[VERIFIED_ITEM_IDS.case_number]);
  var contemptNumber = cleanText_(
    answersById[VERIFIED_ITEM_IDS.contempt_number]
  );
  var ritNumber = cleanText_(answersById[VERIFIED_ITEM_IDS.rit_number]);
  var token = cleanText_(answersById[VERIFIED_ITEM_IDS.token]);
  var status = cleanText_(answersById[VERIFIED_ITEM_IDS.status]);
  var hearingDate = normalizeISTDate_(
    answersById[VERIFIED_ITEM_IDS.hearing_date]
  );

  // Only pass Compliance Amount when Status is Compliance
  var complianceAmount = "";
  if (status === "Compliance") {
    complianceAmount = cleanText_(
      answersById[VERIFIED_ITEM_IDS.compliance_amount]
    );
  }

  // Retrieve private Google Drive document using Form owner's authorized DriveApp access
  var rawFileIds = answersById[documentItemId];
  var fileIds = Array.isArray(rawFileIds)
    ? rawFileIds.filter(function (x) {
        return Boolean(x);
      })
    : rawFileIds
      ? [String(rawFileIds)]
      : [];

  var logBase = {
    responseId: responseId,
    submittedAtIST: formatDateTimeIST_(submittedDate),
    courtNumber: courtNumber,
    caseNumber: caseNumber,
    status: status,
  };

  if (fileIds.length === 0) {
    upsertDeliveryLog_(
      logBase,
      0,
      "FAILED",
      "",
      "",
      "Missing uploaded file in Case Document Upload question."
    );
    return false;
  }
  if (fileIds.length > 1) {
    upsertDeliveryLog_(
      logBase,
      0,
      "FAILED",
      "",
      "",
      "More than one file uploaded (" +
        fileIds.length +
        "); only one supporting document is allowed."
    );
    return false;
  }

  var fileBlob = null;
  var documentName = "";
  var documentSha256 = EMPTY_SHA256;

  try {
    var driveFile = DriveApp.getFileById(String(fileIds[0]));
    var fileSize = driveFile.getSize();
    if (fileSize > MAX_DOCUMENT_BYTES) {
      upsertDeliveryLog_(
        logBase,
        0,
        "FAILED",
        "",
        "",
        "Uploaded document exceeds 10 MB limit (" + fileSize + " bytes)."
      );
      return false;
    }
    fileBlob = driveFile.getBlob();
    documentName = driveFile.getName() || fileBlob.getName() || "document.pdf";
    fileBlob.setName(documentName);
    var fileBytes = fileBlob.getBytes();
    documentSha256 = bytesToHex_(
      Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, fileBytes)
    );
  } catch (driveErr) {
    upsertDeliveryLog_(
      logBase,
      0,
      "FAILED",
      "",
      "",
      "Could not read Drive file: " + driveErr.message
    );
    return false;
  }

  // Retry loop for transient backend/network outages (up to 3 total attempts)
  var retryDelaysMs = isRetry ? [0] : [0, 2000, 5000];
  var lastHttpCode = 0;
  var lastStatus = "FAILED";
  var lastCaseId = "";
  var lastSubId = "";
  var lastMsg = "";

  for (var attempt = 0; attempt < retryDelaysMs.length; attempt++) {
    if (retryDelaysMs[attempt] > 0) {
      Utilities.sleep(retryDelaysMs[attempt]);
    }

    var timestampSec = String(Math.floor(Date.now() / 1000));
    var canonical = buildCanonicalString_({
      timestamp: timestampSec,
      formId: formId,
      responseId: responseId,
      submittedAt: submittedAtIso,
      respondentEmail: respondentEmail,
      identityVerified: identityVerified ? "true" : "false",
      courtNumber: courtNumber,
      caseNumber: caseNumber,
      contemptNumber: contemptNumber,
      ritNumber: ritNumber,
      token: token,
      status: status,
      hearingDate: hearingDate,
      complianceAmount: complianceAmount,
      documentName: documentName,
      documentSha256: documentSha256,
    });

    var signatureHex = bytesToHex_(
      Utilities.computeHmacSha256Signature(
        canonical,
        webhookSecret,
        Utilities.Charset.UTF_8
      )
    );

    var multipartPayload = {
      form_id: formId,
      response_id: responseId,
      submitted_at: submittedAtIso,
      respondent_email: respondentEmail,
      identity_verified: identityVerified ? "true" : "false",
      court_number: courtNumber,
      case_number: caseNumber,
      contempt_number: contemptNumber,
      rit_number: ritNumber,
      token: token,
      status: status,
      hearing_date: hearingDate,
      compliance_amount: complianceAmount,
      document: fileBlob,
    };

    try {
      var httpResp = UrlFetchApp.fetch(endpointUrl, {
        method: "post",
        headers: {
          "X-GF-Timestamp": timestampSec,
          "X-GF-Signature": signatureHex,
        },
        payload: multipartPayload,
        muteHttpExceptions: true,
      });

      lastHttpCode = httpResp.getResponseCode();
      var bodyText = httpResp.getContentText() || "";
      var parsed = {};
      try {
        parsed = JSON.parse(bodyText);
      } catch (_jsonErr) {
        parsed = { error: bodyText.slice(0, 300) };
      }

      if (lastHttpCode >= 200 && lastHttpCode < 300) {
        lastStatus = parsed.processingStatus || "IMPORTED";
        lastCaseId = parsed.courtCaseId || "";
        lastSubId = parsed.submissionId || "";
        lastMsg = parsed.duplicate
          ? "Duplicate response safely ignored (already recorded)."
          : parsed.reviewReason || "Delivered successfully.";

        upsertDeliveryLog_(
          logBase,
          lastHttpCode,
          lastStatus,
          lastCaseId,
          lastSubId,
          lastMsg
        );
        return true;
      }

      lastStatus = parsed.processingStatus || "FAILED";
      lastSubId = parsed.submissionId || "";
      lastMsg = parsed.error || "HTTP " + lastHttpCode;

      // Do not retry 4xx client/validation/auth errors
      if (lastHttpCode >= 400 && lastHttpCode < 500) {
        break;
      }
    } catch (netErr) {
      lastHttpCode = 0;
      lastStatus = "NETWORK_ERROR";
      lastMsg = "Network error: " + netErr.message;
    }
  }

  upsertDeliveryLog_(
    logBase,
    lastHttpCode,
    lastStatus,
    lastCaseId,
    lastSubId,
    lastMsg
  );
  return false;
}

// ============================================================================
// FORM DISCOVERY, VALIDATION, AND UTILITY HELPERS
// ============================================================================

function openVerifiedForm_() {
  var activeForm = null;
  try {
    activeForm = FormApp.getActiveForm();
  } catch (_err) {
    activeForm = null;
  }

  var form = activeForm || FormApp.openById(EXPECTED_FORM_ID);
  if (form.getId() !== EXPECTED_FORM_ID) {
    throw new Error(
      "Attached Google Form ID (" +
        form.getId() +
        ") does not match expected Finance IMS Form ID (" +
        EXPECTED_FORM_ID +
        ")."
    );
  }
  return form;
}

function validateVerifiedQuestions_(form) {
  var items = form.getItems();
  var foundIds = {};
  for (var i = 0; i < items.length; i++) {
    foundIds[items[i].getId()] = items[i].getTitle();
  }

  var missing = [];
  var keys = Object.keys(VERIFIED_ITEM_IDS);
  for (var k = 0; k < keys.length; k++) {
    var key = keys[k];
    var id = VERIFIED_ITEM_IDS[key];
    if (!foundIds[id]) {
      missing.push(key + " (ID " + id + ")");
    }
  }

  if (missing.length > 0) {
    throw new Error(
      "Expected verified Google Form questions were not found: " +
        missing.join(", ")
    );
  }
}

function discoverDocumentItemId_(form) {
  var uploadItems = form.getItems(FormApp.ItemType.FILE_UPLOAD);
  var exactMatches = [];
  var ciMatches = [];

  for (var i = 0; i < uploadItems.length; i++) {
    var title = String(uploadItems[i].getTitle() || "").trim();
    if (title === DOCUMENT_QUESTION_TITLE) {
      exactMatches.push(uploadItems[i]);
    } else if (title.toLowerCase() === DOCUMENT_QUESTION_TITLE.toLowerCase()) {
      ciMatches.push(uploadItems[i]);
    }
  }

  var matches = exactMatches.length > 0 ? exactMatches : ciMatches;
  if (matches.length !== 1) {
    throw new Error(
      "Expected exactly one FILE_UPLOAD question titled '" +
        DOCUMENT_QUESTION_TITLE +
        "', found " +
        matches.length +
        "."
    );
  }

  return matches[0].getId();
}

function cleanText_(value) {
  if (value === null || value === undefined) return "";
  if (Array.isArray(value)) return value.join(", ").trim();
  return String(value).replace(/[\r\n]+/g, " ").trim();
}

function normalizeISTDate_(raw) {
  if (raw === null || raw === undefined || raw === "") return "";
  if (raw instanceof Date) {
    return Utilities.formatDate(raw, IST_TIMEZONE, "yyyy-MM-dd");
  }
  var str = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    return str;
  }
  var parsed = new Date(str);
  if (!isNaN(parsed.getTime())) {
    return Utilities.formatDate(parsed, IST_TIMEZONE, "yyyy-MM-dd");
  }
  return str;
}

function formatDateTimeIST_(dateObj) {
  return (
    Utilities.formatDate(
      dateObj || new Date(),
      IST_TIMEZONE,
      "dd MMM yyyy, hh:mm a"
    ) + " IST"
  );
}

function buildCanonicalString_(p) {
  return [
    "v1",
    cleanText_(p.timestamp),
    cleanText_(p.formId),
    cleanText_(p.responseId),
    cleanText_(p.submittedAt),
    cleanText_(p.respondentEmail).toLowerCase(),
    cleanText_(p.identityVerified).toLowerCase(),
    cleanText_(p.courtNumber),
    cleanText_(p.caseNumber),
    cleanText_(p.contemptNumber),
    cleanText_(p.ritNumber),
    cleanText_(p.token),
    cleanText_(p.status),
    cleanText_(p.hearingDate),
    cleanText_(p.complianceAmount),
    cleanText_(p.documentName),
    cleanText_(p.documentSha256).toLowerCase(),
  ].join("\n");
}

function bytesToHex_(bytes) {
  var hex = [];
  for (var i = 0; i < bytes.length; i++) {
    var unsigned = bytes[i] < 0 ? bytes[i] + 256 : bytes[i];
    hex.push(("0" + unsigned.toString(16)).slice(-2));
  }
  return hex.join("");
}

// ============================================================================
// DELIVERY LOG SPREADSHEET HELPERS
// ============================================================================

function ensureDeliveryLogSheet_() {
  var ss = SpreadsheetApp.openById(CONNECTED_SPREADSHEET_ID);
  var sheet = ss.getSheetByName(DELIVERY_LOG_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(DELIVERY_LOG_SHEET_NAME);
    sheet.appendRow([
      "Response ID",
      "Submitted At (IST)",
      "Court Number",
      "Case Number",
      "Status",
      "HTTP Code",
      "Processing Status",
      "Court Case ID",
      "Submission ID",
      "Message",
      "Attempts",
      "Last Attempt (IST)",
    ]);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function readDeliveryLogMap_(sheet) {
  var map = {};
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return map;

  var values = sheet.getRange(2, 1, lastRow - 1, 12).getValues();
  for (var i = 0; i < values.length; i++) {
    var respId = String(values[i][0] || "").trim();
    if (!respId) continue;
    map[respId] = {
      rowIndex: i + 2,
      status: String(values[i][6] || "").trim(),
      attempts: Number(values[i][10] || 0),
    };
  }
  return map;
}

function upsertDeliveryLog_(
  base,
  httpCode,
  processingStatus,
  courtCaseId,
  submissionId,
  message
) {
  var sheet = ensureDeliveryLogSheet_();
  var map = readDeliveryLogMap_(sheet);
  var existing = map[base.responseId];
  var attempts = existing ? existing.attempts + 1 : 1;
  var nowIST = formatDateTimeIST_(new Date());

  var row = [
    base.responseId,
    base.submittedAtIST,
    base.courtNumber,
    base.caseNumber,
    base.status,
    httpCode || "",
    processingStatus,
    courtCaseId || "",
    submissionId || "",
    String(message || "").slice(0, 500),
    attempts,
    nowIST,
  ];

  if (existing) {
    sheet.getRange(existing.rowIndex, 1, 1, row.length).setValues([row]);
  } else {
    sheet.appendRow(row);
  }
}
