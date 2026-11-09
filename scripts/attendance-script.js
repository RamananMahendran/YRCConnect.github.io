function doGet(e) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const params = (e && e.parameter) ? e.parameter : {};
  const action = params.action;

  // -------------------------------------------------------------
  // ACTION 1: Committee Authentication
  // -------------------------------------------------------------
  if (action === "committeeAuth") {
    const email = (params.email || "").trim().toLowerCase();
    if (!email) {
      return createJsonResponse({ error: true, authorized: false, message: "Email parameter required." });
    }

    const committeeSheet = ss.getSheetByName("Commitee") || ss.getSheetByName("Committee");
    if (!committeeSheet) {
      return createJsonResponse({ error: true, authorized: false, message: "Committee sheet tab not found." });
    }

    const data = committeeSheet.getDataRange().getValues();
    // Expected Columns: Col A = Name, Col B = Email ID
    let authorized = false;
    let memberName = "";
    let matchedEmail = "";

    for (let i = 1; i < data.length; i++) {
      const rowEmail = String(data[i][1] || "").trim().toLowerCase();
      if (rowEmail === email) {
        authorized = true;
        memberName = String(data[i][0] || "").trim();
        matchedEmail = String(data[i][1] || "").trim();
        break;
      }
    }

    if (authorized) {
      return createJsonResponse({
        error: false,
        authorized: true,
        name: memberName || "Committee Member",
        email: matchedEmail
      });
    } else {
      return createJsonResponse({
        error: false,
        authorized: false,
        message: "Your email is not listed in the committee directory."
      });
    }
  }

  // -------------------------------------------------------------
  // ACTION 2: Get Admin Events
  // -------------------------------------------------------------
  if (action === "getAdminEvents") {
    const adminSheet = ss.getSheetByName("Admin Board") || ss.getSheetByName("Admin");
    if (!adminSheet) {
      return createJsonResponse({ error: true, message: "Admin Board sheet tab not found." });
    }

    const dataRange = adminSheet.getDataRange();
    const data = dataRange.getValues();
    const richTextValues = dataRange.getRichTextValues();

    if (data.length <= 1) {
      return createJsonResponse({ error: false, events: [] });
    }

    // Expected Columns from Screenshot:
    // A: S NO (0)
    // B: Event Code (1)
    // C: AcademicYear (2)
    // D: Event Date (3)
    // E: Event Name (4)
    // F: Event Description (5)
    // G: Report Link (6)
    // H: Total Participants (7)
    // I: Total Boys (8)
    // J: Total Girls (9)
    // K: 1st Year Total (10)
    // L: 1st Year Boys (11)
    // M: 1st Year Girls (12)
    // N: 2nd Year Total (13)
    // O: 2nd Year Boys (14)
    // P: 2nd Year Girls (15)
    // Q: 3rd Year Total (16)
    // R: 3rd Year Boys (17)
    // S: 3rd Year Girls (18)
    // T: 4th Year Total (19)
    // U: 4th Year Boys (20)
    // V: 4th Year Girls (21)
    // W: Total Expenses (₹) (22)
    // X: Finance Link (23)

    const events = [];
    for (let i = 1; i < data.length; i++) {
      const row = data[i];
      const eventCode = String(row[1] || "").trim();
      const eventName = String(row[4] || "").trim();

      // Skip empty rows
      if (!eventCode && !eventName && !row[0]) continue;

      // Extract report link if text contains URL or rich text hyperlink
      let reportLink = "";
      if (richTextValues[i] && richTextValues[i][6]) {
        reportLink = richTextValues[i][6].getLinkUrl() || "";
      }
      if (!reportLink && row[6]) {
        const val = String(row[6]).trim();
        if (/^https?:\/\//i.test(val)) {
          reportLink = val;
        }
      }

      // Extract finance link if text contains URL or rich text hyperlink (Col X / index 23)
      let financeLink = "";
      if (richTextValues[i] && richTextValues[i][23]) {
        financeLink = richTextValues[i][23].getLinkUrl() || "";
      }
      if (!financeLink && row[23]) {
        const val = String(row[23]).trim();
        if (/^https?:\/\//i.test(val)) {
          financeLink = val;
        }
      }

      // Parse Total Expenses (Col W / index 22)
      let totalExpenses = 0;
      if (row[22] !== null && row[22] !== undefined && row[22] !== "") {
        if (typeof row[22] === "number") {
          totalExpenses = Number(row[22]);
        } else {
          const numStr = String(row[22]).replace(/[^0-9.-]/g, "");
          totalExpenses = numStr ? Number(numStr) : 0;
        }
      }

      // Convert finance link to direct tab PDF export link
      const financePdfLink = convertSheetUrlToPdfUrl(financeLink);

      events.push({
        sNo: row[0],
        eventCode: eventCode,
        academicYear: String(row[2] || "").trim(),
        eventDate: formatDate(row[3]),
        eventName: eventName,
        eventDescription: String(row[5] || "").trim(),
        reportLink: reportLink,
        financeLink: financeLink,
        financePdfLink: financePdfLink,
        totalExpenses: totalExpenses,
        totalParticipants: Number(row[7]) || 0,
        totalBoys: Number(row[8]) || 0,
        totalGirls: Number(row[9]) || 0,
        yearWise: {
          firstYear: {
            total: Number(row[10]) || 0,
            boys: Number(row[11]) || 0,
            girls: Number(row[12]) || 0
          },
          secondYear: {
            total: Number(row[13]) || 0,
            boys: Number(row[14]) || 0,
            girls: Number(row[15]) || 0
          },
          thirdYear: {
            total: Number(row[16]) || 0,
            boys: Number(row[17]) || 0,
            girls: Number(row[18]) || 0
          },
          fourthYear: {
            total: Number(row[19]) || 0,
            boys: Number(row[20]) || 0,
            girls: Number(row[21]) || 0
          }
        }
      });
    }

    return createJsonResponse({ error: false, events: events });
  }

  // -------------------------------------------------------------
  // ACTION 3: Get Batch Attendance List
  // -------------------------------------------------------------
  if (action === "getBatchAttendance") {
    let rawBatch = params.batch || "23";
    // Sanitize batch e.g. "YRC'23" -> "23"
    const match = String(rawBatch).match(/\d{2}/);
    const batch = match ? match[0] : String(rawBatch).replace(/\D/g, "");

    const batchSheet = ss.getSheetByName(`YRC"${batch}`) || ss.getSheetByName(`YRC'${batch}`) || ss.getSheetByName(`YRC${batch}`);
    if (!batchSheet) {
      return createJsonResponse({ error: true, message: "Batch sheet for '" + batch + "' not found." });
    }

    const batchData = batchSheet.getDataRange().getValues();
    if (batchData.length <= 1) {
      return createJsonResponse({ error: false, batch: batch, students: [] });
    }

    const headers = batchData[0];
    let tensureCol = 0;
    let regNoCol = 1;
    let digitalIdCol = 2;
    let nameCol = 3;
    let attendanceCol = 4;
    let deptCol = 5;
    let genderCol = -1;

    headers.forEach((h, idx) => {
      const headerStr = String(h).trim().toLowerCase();
      if (/tens?ure/i.test(headerStr)) {
        tensureCol = idx;
      } else if (/reg(ister)?\s*(no|num|number)?/i.test(headerStr)) {
        regNoCol = idx;
      } else if (/digital\s*id/i.test(headerStr)) {
        digitalIdCol = idx;
      } else if (/^name$/i.test(headerStr)) {
        nameCol = idx;
      } else if (/attendance/i.test(headerStr)) {
        attendanceCol = idx;
      } else if (/dept|department/i.test(headerStr)) {
        deptCol = idx;
      } else if (/gender|sex|m[\/\\]?f/i.test(headerStr)) {
        genderCol = idx;
      }
    });

    const students = [];
    for (let i = 1; i < batchData.length; i++) {
      const row = batchData[i];
      const digitalId = String(row[digitalIdCol] || "").trim();
      const name = String(row[nameCol] || "").trim();
      const regNo = String(row[regNoCol] || "").trim();

      if (!digitalId && !name && !regNo) continue;

      const attendance = Number(row[attendanceCol]) || 0;
      const rawGender = genderCol !== -1 ? String(row[genderCol] || "").trim() : "";
      let formattedGender = rawGender;
      if (/^m(ale)?$/i.test(rawGender)) {
        formattedGender = "Male";
      } else if (/^f(emale)?$/i.test(rawGender)) {
        formattedGender = "Female";
      }

      students.push({
        digitalId: digitalId,
        regNo: regNo,
        name: name || "Volunteer",
        gender: formattedGender || rawGender || "—",
        dept: String(row[deptCol] || "Unknown").trim(),
        tenure: formatValue(row[tensureCol]),
        attendance: attendance
      });
    }

    // Rank & Tier Calculation for this batch
    const activeStudents = students.filter(s => s.attendance > 0);
    activeStudents.sort((a, b) => b.attendance - a.attendance);
    const totalActive = activeStudents.length;

    students.forEach(s => {
      if (s.attendance > 0 && totalActive > 0) {
        const highestTieIndex = activeStudents.findIndex(v => v.attendance === s.attendance);
        const rank = highestTieIndex + 1;
        const rankPercentile = (rank / totalActive) * 100;
        s.rank = rank;
        s.percentile = Math.ceil(rankPercentile);

        const MIN_BADGE_ATTENDANCE = 80;
        if (s.attendance >= MIN_BADGE_ATTENDANCE) {
          if (rankPercentile <= 10) {
            s.badge = "Gold";
          } else if (rankPercentile <= 30) {
            s.badge = "Silver";
          } else {
            s.badge = "Bronze";
          }
        } else {
          s.badge = null;
        }
      } else {
        s.rank = null;
        s.percentile = null;
        s.badge = null;
      }
    });

    return createJsonResponse({
      error: false,
      batch: batch,
      totalStudents: students.length,
      students: students
    });
  }

  // -------------------------------------------------------------
  // DEFAULT / LEGACY: Volunteer Attendance Lookup
  // -------------------------------------------------------------
  const digitalId = params.digitalId;
  const batch = params.batch;

  if (!digitalId || !batch) {
    return createJsonResponse({ error: true, message: "Missing Digital ID or Batch parameters." });
  }

  // Access the respective Batch sheet and Details sheet
  const batchSheet = ss.getSheetByName(`YRC"${batch}`) || ss.getSheetByName(`YRC'${batch}`) || ss.getSheetByName(`YRC${batch}`);
  const detailsSheet = ss.getSheetByName("EVENT DETAILS");

  if (!batchSheet) {
    return createJsonResponse({ error: true, message: "Batch records for '" + batch + "' not found." });
  }
  if (!detailsSheet) {
    return createJsonResponse({ error: true, message: "Event details database not found." });
  }

  const batchData = batchSheet.getDataRange().getValues();
  const headers = batchData[0];

  let tensureCol = 0;
  let regNoCol = 1;
  let digitalIdCol = 2;
  let nameCol = 3;
  let attendanceCol = 4;
  let deptCol = 5;
  let genderCol = -1;
  let eventsStartCol = 6;

  if (headers && headers.length > 0) {
    headers.forEach((h, idx) => {
      const headerStr = String(h).trim().toLowerCase();
      if (/tens?ure/i.test(headerStr)) {
        tensureCol = idx;
      } else if (/reg(ister)?\s*(no|num|number)?/i.test(headerStr)) {
        regNoCol = idx;
      } else if (/digital\s*id/i.test(headerStr)) {
        digitalIdCol = idx;
      } else if (/^name$/i.test(headerStr)) {
        nameCol = idx;
      } else if (/attendance/i.test(headerStr)) {
        attendanceCol = idx;
      } else if (/dept|department/i.test(headerStr)) {
        deptCol = idx;
      } else if (/gender|sex|m[\/\\]?f/i.test(headerStr)) {
        genderCol = idx;
      }
    });
    eventsStartCol = Math.max(tensureCol, regNoCol, digitalIdCol, nameCol, attendanceCol, deptCol, genderCol) + 1;
  }

  const allVolunteers = [];
  let userRow = null;

  for (let i = 1; i < batchData.length; i++) {
    const row = batchData[i];
    const rowId = String(row[digitalIdCol]).trim();
    if (!rowId) continue;

    const attendance = Number(row[attendanceCol]) || 0;
    allVolunteers.push({
      digitalId: rowId,
      name: row[nameCol] || "Volunteer",
      dept: row[deptCol] || "Unknown",
      attendance: attendance,
      rowIndex: i
    });

    if (rowId === String(digitalId).trim()) {
      userRow = row;
    }
  }

  if (!userRow) {
    return createJsonResponse({ error: true, message: "Digital ID not found in batch records." });
  }

  // Calculate Batch Ranking & Badge Tiers
  const activeVolunteers = allVolunteers.filter(v => v.attendance > 0);
  activeVolunteers.sort((a, b) => b.attendance - a.attendance);

  const totalVolunteers = activeVolunteers.length;
  let userRank = null;
  let badgeTier = null;
  let percentileRank = null;

  if (totalVolunteers > 0) {
    const userIndex = activeVolunteers.findIndex(v => v.digitalId === String(digitalId).trim());

    if (userIndex !== -1) {
      const userAttendance = activeVolunteers[userIndex].attendance;
      const highestTieIndex = activeVolunteers.findIndex(v => v.attendance === userAttendance);
      userRank = highestTieIndex + 1;

      const rankPercentile = (userRank / totalVolunteers) * 100;
      percentileRank = Math.ceil(rankPercentile);

      const MIN_BADGE_ATTENDANCE = 80;
      if (userAttendance >= MIN_BADGE_ATTENDANCE) {
        if (rankPercentile <= 10) {
          badgeTier = "Gold";
        } else if (rankPercentile <= 30) {
          badgeTier = "Silver";
        } else {
          badgeTier = "Bronze";
        }
      }
    }
  }

  const studentName = userRow[nameCol] || "Volunteer";
  const totalAttendance = Number(userRow[attendanceCol]) || 0;
  const dept = userRow[deptCol] || "Unknown Department";
  const regNo = String(userRow[regNoCol] || "").trim();
  const tensure = formatValue(userRow[tensureCol]);

  // Find which events the user attended
  const attendedEventIds = [];
  for (let col = eventsStartCol; col < headers.length; col++) {
    const hoursAttended = userRow[col];
    if (hoursAttended && !isNaN(hoursAttended) && hoursAttended > 0) {
      attendedEventIds.push(headers[col]);
    }
  }

  // Map Event IDs to Event Details from the 'EVENT DETAILS' tab
  const detailsData = detailsSheet.getDataRange().getValues();
  const attendedEventsList = [];

  attendedEventIds.forEach(eventId => {
    let eventFound = false;
    for (let j = 3; j < detailsData.length; j++) {
      if (String(detailsData[j][1]) === String(eventId)) {
        attendedEventsList.push({
          id: eventId,
          name: detailsData[j][2] || "Unnamed Event",
          date: formatDate(detailsData[j][3]) || "",
          pdfLink: detailsData[j][6] || ""
        });
        eventFound = true;
        break;
      }
    }

    if (!eventFound) {
      attendedEventsList.push({
        id: eventId,
        name: "Unknown Event",
        date: "",
        pdfLink: ""
      });
    }
  });

  const responsePayload = {
    error: false,
    name: studentName,
    dept: dept,
    regNo: regNo,
    tensure: tensure,
    tenure: tensure,
    attendance: totalAttendance,
    badge: badgeTier,
    rank: userRank,
    totalVolunteers: totalVolunteers,
    percentile: percentileRank,
    events: attendedEventsList
  };

  return createJsonResponse(responsePayload);
}

// Helper function to format values correctly for JSON
function formatValue(val) {
  if (!val && val !== 0) return "";
  if (val instanceof Date) {
    return formatDate(val);
  }
  return String(val).trim();
}

// Helper function to format dates correctly for JSON
function formatDate(dateObj) {
  if (!dateObj) return "";
  if (dateObj instanceof Date) {
    return Utilities.formatDate(dateObj, Session.getScriptTimeZone(), "dd-MM-yyyy");
  }
  return String(dateObj).trim();
}

// Helper function to convert Google Sheets tab URL to direct PDF download URL
function convertSheetUrlToPdfUrl(url) {
  if (!url) return "";
  const str = String(url).trim();
  if (str.indexOf("docs.google.com/spreadsheets") === -1) return str;

  const match = str.match(/(https:\/\/docs\.google\.com\/spreadsheets\/d\/[^/?#]+)/i);
  if (!match) return str;

  const baseUrl = match[1];
  let gid = "";
  const gidMatch = str.match(/gid=([0-9]+)/i);
  if (gidMatch) {
    gid = gidMatch[1];
  }

  let pdfUrl = baseUrl + "/export?format=pdf&size=a4&portrait=true&fitw=true&gridlines=true&printtitle=false&sheetnames=false&fzr=false";
  if (gid) {
    pdfUrl += "&gid=" + gid;
  }
  return pdfUrl;
}

// Helper function to output JSON
function createJsonResponse(data) {
  return ContentService.createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}
