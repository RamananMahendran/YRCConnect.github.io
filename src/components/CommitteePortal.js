import React, { useState, useEffect, useCallback, useMemo } from "react";
import { Link, useLocation } from "react-router-dom";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import "./CommitteePortal.css";
import Header from "./Header";
import Footer from "./Footer";
import StandaloneHeader from "./StandaloneHeader";
import StandaloneFooter from "./StandaloneFooter";
import { auth } from "../firebase";
import {
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged
} from "firebase/auth";

// Google Apps Script API endpoint
const API_URL =
  "https://script.google.com/macros/s/AKfycbyjU39HZ1-qXK7FwlTmvvYwbNdiFUCAQD2RlC4C1Devyt3yk__FLQe7k5mva5BVu6K2/exec";

// Google Auth provider without domain restrictions
const committeeGoogleProvider = new GoogleAuthProvider();
committeeGoogleProvider.setCustomParameters({
  prompt: "select_account"
});

// Helper to transform Google Sheets URL to direct PDF export URL
function getPdfDownloadUrl(financeLink, financePdfLink) {
  if (financePdfLink) return financePdfLink;
  if (!financeLink) return "";
  const str = String(financeLink).trim();
  if (str.indexOf("docs.google.com/spreadsheets") === -1) return str;

  const match = str.match(/(https:\/\/docs\.google\.com\/spreadsheets\/d\/[^/?#]+)/i);
  if (!match) return str;

  const baseUrl = match[1];
  let gid = "";
  const gidMatch = str.match(/gid=([0-9]+)/i);
  if (gidMatch) {
    gid = gidMatch[1];
  }

  let pdfUrl = `${baseUrl}/export?format=pdf&size=a4&portrait=true&fitw=true&gridlines=true&printtitle=false&sheetnames=false&fzr=false`;
  if (gid) {
    pdfUrl += `&gid=${gid}`;
  }
  return pdfUrl;
}

export default function CommitteePortal({ isStandalone }) {
  const location = useLocation();
  const standaloneMode =
    typeof isStandalone === "boolean"
      ? isStandalone
      : location.pathname === "/committee-portal";

  // Auth States
  const [user, setUser] = useState(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState(null);
  const [isAuthorized, setIsAuthorized] = useState(false);
  const [committeeName, setCommitteeName] = useState("");

  // Tab State
  const [activeTab, setActiveTab] = useState("events"); // 'events' | 'attendance'

  // Events Tab State
  const [events, setEvents] = useState([]);
  const [eventsLoading, setEventsLoading] = useState(false);
  const [eventsError, setEventsError] = useState(null);
  const [eventSearch, setEventSearch] = useState("");
  const [selectedAcademicYear, setSelectedAcademicYear] = useState("All");
  const [expandedEvents, setExpandedEvents] = useState({}); // { [eventCode]: boolean }

  // Attendance Tab State
  const [selectedBatch, setSelectedBatch] = useState("23"); // '23' | '24' | '25'
  const [batchCache, setBatchCache] = useState({});
  const [batchLoading, setBatchLoading] = useState(false);
  const [batchError, setBatchError] = useState(null);
  const [attendanceSearch, setAttendanceSearch] = useState("");
  const [sortField, setSortField] = useState("attendance"); // 'attendance' | 'name' | 'rank' | 'regNo'
  const [sortDirection, setSortDirection] = useState("desc"); // 'asc' | 'desc'

  // -------------------------------------------------------------
  // Verify Committee Authorization with Apps Script
  // -------------------------------------------------------------
  const verifyCommitteeAuth = useCallback(async (email) => {
    if (!email) return;

    setAuthLoading(true);
    setAuthError(null);

    try {
      const url = `${API_URL}?action=committeeAuth&email=${encodeURIComponent(email)}`;
      const res = await fetch(url, { method: "GET", redirect: "follow" });
      if (!res.ok) {
        throw new Error(`Server returned HTTP ${res.status}`);
      }
      const data = await res.json();

      if (data.authorized) {
        setIsAuthorized(true);
        setCommitteeName(data.name || "Committee Member");
        setAuthError(null);
      } else {
        setIsAuthorized(false);
        setCommitteeName("");
        setAuthError(
          data.message ||
          `Access restricted: Account "${email}" is not listed in the Committee directory.`
        );
      }
    } catch (err) {
      console.error("Committee Auth API Error:", err);
      setIsAuthorized(false);
      setAuthError(
        "Failed to verify committee credentials with the database. Please try again."
      );
    } finally {
      setAuthLoading(false);
    }
  }, []);

  // -------------------------------------------------------------
  // Monitor Firebase Auth State
  // -------------------------------------------------------------
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);
      if (currentUser && currentUser.email) {
        await verifyCommitteeAuth(currentUser.email);
      } else {
        setIsAuthorized(false);
        setCommitteeName("");
        setAuthError(null);
      }
      setAuthChecking(false);
    });

    return () => unsubscribe();
  }, [verifyCommitteeAuth]);

  // -------------------------------------------------------------
  // Google Sign In
  // -------------------------------------------------------------
  const handleGoogleSignIn = async () => {
    setAuthError(null);
    setAuthLoading(true);

    try {
      const result = await signInWithPopup(auth, committeeGoogleProvider);
      setUser(result.user);
      if (result.user?.email) {
        await verifyCommitteeAuth(result.user.email);
      }
    } catch (err) {
      console.error("Google Sign In Error:", err);
      if (err.code === "auth/popup-closed-by-user") {
        setAuthError("Sign-in popup was closed before completing.");
      } else if (err.code === "auth/network-request-failed") {
        setAuthError("Network connection error. Check your internet connection.");
      } else {
        setAuthError(err.message || "Failed to sign in. Please try again.");
      }
      setAuthLoading(false);
    }
  };

  // -------------------------------------------------------------
  // Sign Out
  // -------------------------------------------------------------
  const handleSignOut = async () => {
    try {
      await signOut(auth);
      setUser(null);
      setIsAuthorized(false);
      setCommitteeName("");
      setAuthError(null);
      setEvents([]);
      setBatchCache({});
      setExpandedEvents({});
    } catch (err) {
      console.error("Sign Out Error:", err);
    }
  };

  // -------------------------------------------------------------
  // Fetch Admin Events
  // -------------------------------------------------------------
  const fetchAdminEvents = useCallback(async () => {
    setEventsLoading(true);
    setEventsError(null);

    try {
      const url = `${API_URL}?action=getAdminEvents`;
      const res = await fetch(url, { method: "GET", redirect: "follow" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();

      if (data.error) {
        setEventsError(data.message || "Failed to load admin events.");
      } else {
        setEvents(data.events || []);
      }
    } catch (err) {
      console.error("Admin Events Fetch Error:", err);
      setEventsError("Unable to connect to events database.");
    } finally {
      setEventsLoading(false);
    }
  }, []);

  // -------------------------------------------------------------
  // Fetch Batch Attendance
  // -------------------------------------------------------------
  const fetchBatchAttendance = useCallback(
    async (batch) => {
      if (batchCache[batch]) return; // Use cached data if available

      setBatchLoading(true);
      setBatchError(null);

      try {
        const url = `${API_URL}?action=getBatchAttendance&batch=${batch}`;
        const res = await fetch(url, { method: "GET", redirect: "follow" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();

        if (data.error) {
          setBatchError(data.message || `Failed to fetch Batch ${batch} data.`);
        } else {
          setBatchCache((prev) => ({
            ...prev,
            [batch]: data.students || []
          }));
        }
      } catch (err) {
        console.error(`Batch ${batch} Fetch Error:`, err);
        setBatchError(`Unable to connect to Batch ${batch} database.`);
      } finally {
        setBatchLoading(false);
      }
    },
    [batchCache]
  );

  // Load initial tab data when authorized
  useEffect(() => {
    if (isAuthorized) {
      if (activeTab === "events" && events.length === 0) {
        fetchAdminEvents();
      } else if (activeTab === "attendance") {
        fetchBatchAttendance(selectedBatch);
      }
    }
  }, [isAuthorized, activeTab, selectedBatch, events.length, fetchAdminEvents, fetchBatchAttendance]);

  // Handle batch pill switch
  const handleBatchChange = (batch) => {
    setSelectedBatch(batch);
    fetchBatchAttendance(batch);
  };

  // Toggle event dropdown expansion
  const toggleEventExpand = (eventKey) => {
    setExpandedEvents((prev) => ({
      ...prev,
      [eventKey]: !prev[eventKey]
    }));
  };

  // -------------------------------------------------------------
  // Events Filtering & Computed Stats
  // -------------------------------------------------------------
  const academicYears = useMemo(() => {
    const years = new Set();
    events.forEach((ev) => {
      if (ev.academicYear) years.add(ev.academicYear);
    });
    return ["All", ...Array.from(years)];
  }, [events]);

  const filteredEvents = useMemo(() => {
    return events.filter((ev) => {
      const matchesYear =
        selectedAcademicYear === "All" ||
        ev.academicYear === selectedAcademicYear;
      const q = eventSearch.toLowerCase();
      const matchesSearch =
        !q ||
        (ev.eventName && ev.eventName.toLowerCase().includes(q)) ||
        (ev.eventCode && ev.eventCode.toLowerCase().includes(q)) ||
        (ev.eventDescription && ev.eventDescription.toLowerCase().includes(q));
      return matchesYear && matchesSearch;
    });
  }, [events, selectedAcademicYear, eventSearch]);

  const eventsMetrics = useMemo(() => {
    const totalEvents = filteredEvents.length;
    let participants = 0;
    let boys = 0;
    let girls = 0;
    let totalExpenses = 0;

    filteredEvents.forEach((e) => {
      participants += Number(e.totalParticipants) || 0;
      boys += Number(e.totalBoys) || 0;
      girls += Number(e.totalGirls) || 0;
      totalExpenses += Number(e.totalExpenses) || 0;
    });

    return { totalEvents, participants, boys, girls, totalExpenses };
  }, [filteredEvents]);

  // -------------------------------------------------------------
  // Attendance Filtering, Sorting & Computed Stats
  // -------------------------------------------------------------
  const currentBatchStudents = useMemo(
    () => batchCache[selectedBatch] || [],
    [batchCache, selectedBatch]
  );

  const filteredStudents = useMemo(() => {
    const q = attendanceSearch.toLowerCase().trim();
    if (!q) return currentBatchStudents;

    return currentBatchStudents.filter((s) => {
      return (
        (s.name && s.name.toLowerCase().includes(q)) ||
        (s.digitalId && s.digitalId.toLowerCase().includes(q)) ||
        (s.regNo && s.regNo.toLowerCase().includes(q)) ||
        (s.dept && s.dept.toLowerCase().includes(q)) ||
        (s.gender && s.gender.toLowerCase().includes(q))
      );
    });
  }, [currentBatchStudents, attendanceSearch]);

  // Sort students based on selected sortField & sortDirection
  const sortedStudents = useMemo(() => {
    const list = [...filteredStudents];
    list.sort((a, b) => {
      let aVal = a[sortField];
      let bVal = b[sortField];

      if (sortField === "attendance") {
        aVal = Number(aVal) || 0;
        bVal = Number(bVal) || 0;
      } else if (sortField === "rank") {
        aVal = aVal != null ? Number(aVal) : 999999;
        bVal = bVal != null ? Number(bVal) : 999999;
      } else {
        aVal = String(aVal || "").toLowerCase();
        bVal = String(bVal || "").toLowerCase();
      }

      if (aVal < bVal) return sortDirection === "asc" ? -1 : 1;
      if (aVal > bVal) return sortDirection === "asc" ? 1 : -1;
      return 0;
    });
    return list;
  }, [filteredStudents, sortField, sortDirection]);

  const handleSortToggle = (field) => {
    if (sortField === field) {
      setSortDirection((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDirection(field === "attendance" ? "desc" : "asc");
    }
  };

  const attendanceMetrics = useMemo(() => {
    const total = currentBatchStudents.length;
    const active = currentBatchStudents.filter((s) => s.attendance > 0).length;
    const goldCount = currentBatchStudents.filter((s) => s.badge === "Gold").length;
    const silverCount = currentBatchStudents.filter((s) => s.badge === "Silver").length;
    const bronzeCount = currentBatchStudents.filter((s) => s.badge === "Bronze").length;
    const totalHours = currentBatchStudents.reduce(
      (sum, s) => sum + (Number(s.attendance) || 0),
      0
    );

    return {
      total,
      active,
      totalHours,
      badgeHolders: goldCount + silverCount + bronzeCount
    };
  }, [currentBatchStudents]);

  // -------------------------------------------------------------
  // Export Attendance to CSV
  // -------------------------------------------------------------
  const handleExportCSV = () => {
    if (sortedStudents.length === 0) return;

    const headers = [
      "S.No",
      "Register Number",
      "Digital ID",
      "Name",
      "Gender",
      "Department",
      "Attendance Hours",
      "Rank",
      "Honor Badge"
    ];

    const rows = sortedStudents.map((s, idx) => [
      idx + 1,
      `"${s.regNo || ""}"`,
      `"${s.digitalId || ""}"`,
      `"${s.name || ""}"`,
      `"${s.gender || "—"}"`,
      `"${s.dept || ""}"`,
      s.attendance || 0,
      s.rank || "N/A",
      s.badge ? `${s.badge} Badge` : "Contributor"
    ]);

    const csvContent =
      "data:text/csv;charset=utf-8," +
      [headers.join(","), ...rows.map((e) => e.join(","))].join("\n");

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute(
      "download",
      `SSN_YRC_Batch_${selectedBatch}_Attendance.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Helper to load image for PDF embedding
  const loadImage = (url) => {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = url;
    });
  };

  // -------------------------------------------------------------
  // Export Students with < 80 Hours Attendance (Department-Wise PDF)
  // -------------------------------------------------------------
  const handleExportBelow80PDF = async () => {
    if (currentBatchStudents.length === 0) return;

    const below80Students = currentBatchStudents.filter(
      (s) => (Number(s.attendance) || 0) < 80
    );

    // Group by department
    const deptMap = {};
    below80Students.forEach((s) => {
      const deptName = (s.dept || "Unknown Department").trim() || "Unknown Department";
      if (!deptMap[deptName]) {
        deptMap[deptName] = [];
      }
      deptMap[deptName].push(s);
    });

    const sortedDepts = Object.keys(deptMap).sort((a, b) =>
      a.localeCompare(b)
    );

    const doc = new jsPDF();
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();

    // Brand Header Bar
    doc.setFillColor(30, 58, 138); // #1e3a8a
    doc.rect(0, 0, pageWidth, 24, "F");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(255, 255, 255);
    doc.text("YOUTH RED CROSS (YRC) — SSN COLLEGE OF ENGINEERING", 12, 15);

    try {
      const logoUrl = `${process.env.PUBLIC_URL || ""}/ssn yrc logo.jpeg`;
      const logoImg = await loadImage(logoUrl);
      if (logoImg) {
        doc.addImage(logoImg, "JPEG", 162, 2, 40, 20);
      }
    } catch (err) {
      console.warn("Could not load SSN YRC logo for PDF:", err);
    }

    // Document Title
    doc.setFont("helvetica", "bold");
    doc.setFontSize(15);
    doc.setTextColor(30, 58, 138);
    doc.text(
      `Volunteers Below 80 Hours Attendance — YRC '${selectedBatch}`,
      14,
      36
    );

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    doc.setTextColor(100, 116, 139);
    const generatedDate = new Date().toLocaleDateString("en-US", {
      year: "numeric",
      month: "long",
      day: "numeric"
    });
    doc.text(
      `Department-Wise Report  •  Generated on: ${generatedDate}  •  Total Students (< 80 hrs): ${below80Students.length} across ${sortedDepts.length} Department${sortedDepts.length === 1 ? "" : "s"}`,
      14,
      43
    );

    let currentY = 52;

    if (sortedDepts.length === 0) {
      doc.setFont("helvetica", "italic");
      doc.setFontSize(11);
      doc.setTextColor(22, 163, 74);
      doc.text(
        `All volunteers in YRC '${selectedBatch} have 80 or more hours of attendance.`,
        14,
        currentY
      );
    } else {
      sortedDepts.forEach((deptName) => {
        const studentsInDept = [...deptMap[deptName]].sort((a, b) => {
          const diff = (Number(b.attendance) || 0) - (Number(a.attendance) || 0);
          if (diff !== 0) return diff;
          return String(a.name || "").localeCompare(String(b.name || ""));
        });

        // Ensure enough room for department header + table header + at least 1 row
        if (currentY > pageHeight - 45) {
          doc.addPage();
          currentY = 20;
        }

        // Department Section Header
        doc.setFont("helvetica", "bold");
        doc.setFontSize(11.5);
        doc.setTextColor(30, 58, 138);
        doc.text(
          `${deptName} (${studentsInDept.length} Volunteer${studentsInDept.length === 1 ? "" : "s"})`,
          14,
          currentY
        );

        const tableRows = studentsInDept.map((s, idx) => [
          idx + 1,
          s.regNo || "—",
          s.digitalId || "—",
          s.name || "Volunteer",
          s.gender || "—",
          `${Number(s.attendance) || 0} hrs`
        ]);

        autoTable(doc, {
          startY: currentY + 4,
          head: [["#", "Register No", "Digital ID", "Name", "Gender", "Attendance"]],
          body: tableRows,
          margin: { left: 14, right: 14, bottom: 20 },
          headStyles: {
            fillColor: [30, 58, 138],
            textColor: [255, 255, 255],
            fontStyle: "bold"
          },
          alternateRowStyles: {
            fillColor: [248, 250, 252]
          },
          styles: {
            fontSize: 8.5,
            cellPadding: 3
          },
          columnStyles: {
            0: { cellWidth: 10, halign: "center" },
            1: { cellWidth: 34 },
            2: { cellWidth: 24 },
            3: { cellWidth: 62 },
            4: { cellWidth: 22, halign: "center" },
            5: { cellWidth: 30, halign: "center" }
          }
        });

        currentY = (doc.lastAutoTable ? doc.lastAutoTable.finalY : currentY + 20) + 12;
      });
    }

    // Add page footers
    const totalPages = doc.internal.getNumberOfPages();
    for (let i = 1; i <= totalPages; i++) {
      doc.setPage(i);
      doc.setFont("helvetica", "italic");
      doc.setFontSize(8);
      doc.setTextColor(100, 116, 139);
      doc.text(
        "Issued by SSN Youth Red Cross Committee Portal — Volunteers with < 80 Attendance Hours",
        14,
        pageHeight - 10
      );
      doc.text(
        `Page ${i} of ${totalPages}`,
        pageWidth - 14,
        pageHeight - 10,
        { align: "right" }
      );
    }

    doc.save(`SSN_YRC_Batch_${selectedBatch}_Below_80_Hours_Dept_Wise.pdf`);
  };

  return (
    <div className="committee-portal-container">
      {standaloneMode ? (
        <StandaloneHeader
          user={user}
          digitalId={committeeName || "Committee"}
          onSignOut={handleSignOut}
          titleBadge="COMMITTEE PORTAL"
          subtitle="Youth Red Cross • Committee Administration"
          homeLink="/committee-portal"
        />
      ) : (
        <Header />
      )}

      <main className="committee-main-content">
        {authChecking ? (
          <div className="committee-card loading-card">
            <div className="committee-spinner"></div>
            <p>Initializing Committee Portal...</p>
          </div>
        ) : !user ? (
          /* ==============================================================
             UNAUTHENTICATED STATE: SIGN IN
             ============================================================== */
          <div className="committee-card committee-auth-card">
            <div className="committee-auth-badge">🏛️ YRC Executive Administration</div>
            <h2>Committee Portal Login</h2>
            <p className="committee-subtitle">
              Authorized access for SSN Youth Red Cross Committee members.
            </p>

            <div className="committee-login-action">
              <button
                type="button"
                className="committee-google-btn"
                onClick={handleGoogleSignIn}
                disabled={authLoading}
              >
                <svg className="google-icon" viewBox="0 0 48 48">
                  <path
                    fill="#EA4335"
                    d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                  />
                  <path
                    fill="#4285F4"
                    d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                  />
                  <path
                    fill="#34A853"
                    d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                  />
                </svg>
                <span>{authLoading ? "Verifying Credentials..." : "Sign in with Google"}</span>
              </button>

              <div className="committee-login-note">
                <span>🔐</span> Access is strictly restricted to emails registered in the Committee Directory.
              </div>
            </div>

            {authError && (
              <div className="committee-alert error">
                <span>⚠️</span>
                <div>{authError}</div>
              </div>
            )}

            <div className="committee-auth-footer">
              <span>Looking for individual student records? </span>
              <Link to="/volunteer">Go to Volunteer Portal →</Link>
            </div>
          </div>
        ) : !isAuthorized ? (
          /* ==============================================================
             UNAUTHORIZED / ACCESS DENIED STATE
             ============================================================== */
          <div className="committee-card committee-auth-card denied-card">
            <div className="denied-icon">🚫</div>
            <h2>Access Restricted</h2>
            <p className="committee-subtitle">
              The Google account <strong>{user.email}</strong> is not registered as a Committee member.
            </p>

            <div className="committee-denied-box">
              <p>Only verified emails listed in the Committee roster can view committee records.</p>
              <p>If you believe this is an error, please contact the YRC faculty coordinator or secretary to add your email to the database.</p>
            </div>

            <div className="committee-denied-actions">
              <button
                type="button"
                className="committee-btn primary"
                onClick={handleGoogleSignIn}
              >
                🔄 Switch Google Account
              </button>
              <button
                type="button"
                className="committee-btn secondary"
                onClick={handleSignOut}
              >
                🚪 Sign Out
              </button>
            </div>

            <div className="committee-auth-footer">
              <Link to="/volunteer">Return to Volunteer Portal →</Link>
            </div>
          </div>
        ) : (
          /* ==============================================================
             AUTHORIZED COMMITTEE DASHBOARD
             ============================================================== */
          <div className="committee-dashboard-card">
            {/* Header Profile Bar */}
            <header className="committee-header-bar">
              <div className="committee-user-info">
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={committeeName}
                    className="committee-avatar"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div className="committee-avatar placeholder">
                    {committeeName.charAt(0).toUpperCase()}
                  </div>
                )}
                <div>
                  <div className="committee-member-name">
                    {committeeName}
                    <span className="committee-role-badge">Committee Member</span>
                  </div>
                  <div className="committee-member-meta">
                    <span className="online-indicator"></span>
                    <span>{user.email}</span>
                  </div>
                </div>
              </div>

              <div className="committee-top-actions">
                <button
                  type="button"
                  className="committee-btn outline-danger"
                  onClick={handleSignOut}
                  title="Sign Out"
                >
                  🚪 Sign Out
                </button>
              </div>
            </header>

            {/* Main Tabs Navigation */}
            <nav className="committee-tabs">
              <button
                type="button"
                className={`committee-tab-btn ${activeTab === "events" ? "active" : ""}`}
                onClick={() => setActiveTab("events")}
              >
                📅 Events Management
              </button>
              <button
                type="button"
                className={`committee-tab-btn ${activeTab === "attendance" ? "active" : ""}`}
                onClick={() => setActiveTab("attendance")}
              >
                👥 Volunteer Attendance
              </button>
            </nav>

            {/* TAB CONTENT: EVENTS */}
            {activeTab === "events" && (
              <section className="committee-tab-panel">
                {/* Metric Summary Cards */}
                <div className="committee-kpi-grid">
                  <div className="committee-kpi-card blue">
                    <div className="kpi-icon">📋</div>
                    <div className="kpi-data">
                      <span className="kpi-value">{eventsMetrics.totalEvents}</span>
                      <span className="kpi-label">Total Events</span>
                    </div>
                  </div>
                  <div className="committee-kpi-card green">
                    <div className="kpi-icon">🤝</div>
                    <div className="kpi-data">
                      <span className="kpi-value">{eventsMetrics.participants}</span>
                      <span className="kpi-label">Total Participants</span>
                    </div>
                  </div>
                  <div className="committee-kpi-card purple">
                    <div className="kpi-icon">👦</div>
                    <div className="kpi-data">
                      <span className="kpi-value">{eventsMetrics.boys}</span>
                      <span className="kpi-label">Total Boys</span>
                    </div>
                  </div>
                  <div className="committee-kpi-card pink">
                    <div className="kpi-icon">👧</div>
                    <div className="kpi-data">
                      <span className="kpi-value">{eventsMetrics.girls}</span>
                      <span className="kpi-label">Total Girls</span>
                    </div>
                  </div>
                  <div className="committee-kpi-card emerald">
                    <div className="kpi-icon">💰</div>
                    <div className="kpi-data">
                      <span className="kpi-value">₹{eventsMetrics.totalExpenses.toLocaleString("en-IN")}</span>
                      <span className="kpi-label">Total Expenditure</span>
                    </div>
                  </div>
                </div>

                {/* Search & Filter Toolbar */}
                <div className="committee-toolbar">
                  <div className="toolbar-search">
                    <span className="search-icon">🔍</span>
                    <input
                      type="text"
                      placeholder="Search by event name, code, or description..."
                      value={eventSearch}
                      onChange={(e) => setEventSearch(e.target.value)}
                    />
                    {eventSearch && (
                      <button
                        type="button"
                        className="clear-search-btn"
                        onClick={() => setEventSearch("")}
                      >
                        ✕
                      </button>
                    )}
                  </div>

                  <div className="toolbar-filter">
                    <label htmlFor="academic-year-select">Academic Year:</label>
                    <select
                      id="academic-year-select"
                      value={selectedAcademicYear}
                      onChange={(e) => setSelectedAcademicYear(e.target.value)}
                    >
                      {academicYears.map((yr) => (
                        <option key={yr} value={yr}>
                          {yr}
                        </option>
                      ))}
                    </select>
                  </div>

                  <button
                    type="button"
                    className="committee-btn refresh-btn"
                    onClick={fetchAdminEvents}
                    disabled={eventsLoading}
                    title="Reload from Google Sheets"
                  >
                    🔄 {eventsLoading ? "Refreshing..." : "Refresh"}
                  </button>
                </div>

                <div className="events-hint-note">
                  💡 <em>Click any event row to expand batch-wise participant demographics (YRC '26, YRC '25, YRC '24, YRC '23).</em>
                </div>

                {eventsLoading && events.length === 0 ? (
                  <div className="panel-loading">
                    <div className="committee-spinner"></div>
                    <p>Loading Admin Board events from Google Sheets...</p>
                  </div>
                ) : eventsError ? (
                  <div className="committee-alert error">
                    <span>⚠️</span>
                    <div>{eventsError}</div>
                    <button
                      type="button"
                      className="committee-btn small"
                      onClick={fetchAdminEvents}
                    >
                      Retry
                    </button>
                  </div>
                ) : filteredEvents.length === 0 ? (
                  <div className="empty-state">
                    <span>📭</span>
                    <h4>No events matched your search or filter.</h4>
                    <p>Try clearing your search query or selecting 'All' Academic Years.</p>
                  </div>
                ) : (
                  <div className="committee-table-container">
                    <table className="committee-table">
                      <thead>
                        <tr>
                          <th style={{ width: "36px" }}></th>
                          <th>S.No</th>
                          <th>Event Code</th>
                          <th>Academic Year</th>
                          <th>Date</th>
                          <th>Event Name</th>
                          <th>Total Attendance</th>
                          <th>Report</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredEvents.map((ev, index) => {
                          const eventKey = ev.eventCode || `event-${index}`;
                          const isExpanded = !!expandedEvents[eventKey];
                          const yw = ev.yearWise || {
                            firstYear: { total: 0, boys: 0, girls: 0 },
                            secondYear: { total: 0, boys: 0, girls: 0 },
                            thirdYear: { total: 0, boys: 0, girls: 0 },
                            fourthYear: { total: 0, boys: 0, girls: 0 }
                          };

                          return (
                            <React.Fragment key={eventKey}>
                              <tr
                                className={`clickable-event-row ${isExpanded ? "expanded" : ""} ${ev.eventDescription ? "has-desc" : ""}`}
                                onClick={() => toggleEventExpand(eventKey)}
                                title="Click to view year-wise breakdown"
                              >
                                <td className="expand-indicator-cell">
                                  <span className={`expand-chevron ${isExpanded ? "open" : ""}`}>
                                    ▶
                                  </span>
                                </td>
                                <td className="center-cell">{ev.sNo || index + 1}</td>
                                <td>
                                  <span className="code-badge">{ev.eventCode}</span>
                                </td>
                                <td>{ev.academicYear || "—"}</td>
                                <td>{ev.eventDate || "—"}</td>
                                <td className="bold-cell">{ev.eventName}</td>
                                <td>
                                  <div className="event-metrics-cell">
                                    <div
                                      className="participant-pill"
                                      title={`Boys: ${ev.totalBoys} | Girls: ${ev.totalGirls}`}
                                    >
                                      <strong>{ev.totalParticipants} Participants</strong>
                                      <span className="sub-counts">
                                        ({ev.totalBoys} Boys • {ev.totalGirls} Girls)
                                      </span>
                                    </div>
                                    {ev.totalExpenses > 0 && (
                                      <span
                                        className="expense-pill active"
                                        title={`Total Budget Expenses: ₹${Number(ev.totalExpenses).toLocaleString("en-IN")}`}
                                      >
                                        💰 ₹{Number(ev.totalExpenses).toLocaleString("en-IN")}
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td
                                  className="center-cell"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  {ev.reportLink ? (
                                    <a
                                      href={ev.reportLink}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="report-link-btn"
                                      title="Open Official Event Report"
                                    >
                                      📄 Report ↗
                                    </a>
                                  ) : (
                                    <span className="no-link">—</span>
                                  )}
                                </td>
                              </tr>

                              {/* Horizontal Description Row */}
                              {ev.eventDescription && (
                                <tr
                                  className={`event-desc-row ${isExpanded ? "expanded" : ""}`}
                                  onClick={() => toggleEventExpand(eventKey)}
                                  title="Click to view year-wise breakdown"
                                >
                                  <td className="desc-spacer-cell"></td>
                                  <td colSpan="7">
                                    <div className="event-horizontal-description">
                                      <span className="desc-tag">Description:</span>
                                      <span className="desc-text">{ev.eventDescription}</span>
                                    </div>
                                  </td>
                                </tr>
                              )}

                              {/* Expandable Dropdown Row */}
                              {isExpanded && (
                                <tr className="event-dropdown-row">
                                  <td colSpan="8">
                                    <div className="event-dropdown-content">
                                      <div className="dropdown-header">
                                        <div className="dropdown-title">
                                          📊 Event Breakdown • <span>{ev.eventName}</span> ({ev.eventCode})
                                        </div>
                                        <div className="dropdown-close" onClick={() => toggleEventExpand(eventKey)}>
                                          ✕ Close Breakdown
                                        </div>
                                      </div>

                                      {/* Finance & Budget Banner (only shown if finance info or link exists) */}
                                      {(ev.totalExpenses > 0 || ev.financeLink) && (
                                        <div className="finance-budget-banner">
                                          <div className="finance-banner-left">
                                            <div className="finance-banner-icon">💰</div>
                                            <div className="finance-banner-info">
                                              <span className="finance-banner-label">
                                                Event Budget & Total Cost
                                              </span>
                                              <div className="finance-amount-display">
                                                {ev.totalExpenses > 0 ? (
                                                  <span className="finance-amount-val">
                                                    ₹{Number(ev.totalExpenses).toLocaleString("en-IN")}
                                                  </span>
                                                ) : (
                                                  <span className="finance-amount-empty">
                                                    ₹0
                                                  </span>
                                                )}
                                                <span className="finance-event-code">({ev.eventCode})</span>
                                              </div>
                                            </div>
                                          </div>

                                          <div
                                            className="finance-banner-actions"
                                            onClick={(e) => e.stopPropagation()}
                                          >
                                            {getPdfDownloadUrl(ev.financeLink, ev.financePdfLink) && (
                                              <>
                                                <a
                                                  href={getPdfDownloadUrl(ev.financeLink, ev.financePdfLink)}
                                                  target="_blank"
                                                  rel="noopener noreferrer"
                                                  className="finance-action-btn download-pdf"
                                                  title="Download Budget & Expense Sheet Tab as PDF"
                                                >
                                                  📥 Download Budget PDF
                                                </a>
                                                {ev.financeLink && (
                                                  <a
                                                    href={ev.financeLink}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="finance-action-btn open-sheet"
                                                    title="Open Event Finance Tab in Google Sheets"
                                                  >
                                                    📊 Open Sheet ↗
                                                  </a>
                                                )}
                                              </>
                                            )}
                                          </div>
                                        </div>
                                      )}

                                      <div className="year-wise-grid">
                                        {/* YRC '26 Card (1st Year) */}
                                        <div className="year-breakdown-card">
                                          <div className="year-card-header">
                                            <span className="year-badge">YRC '26</span>
                                            <span className="year-total-pill">{yw.firstYear?.total || 0} Total</span>
                                          </div>
                                          <div className="year-card-body">
                                            <div className="demographic-item">
                                              <span className="demo-label">👦 Boys:</span>
                                              <span className="demo-val">{yw.firstYear?.boys || 0}</span>
                                            </div>
                                            <div className="demographic-item">
                                              <span className="demo-label">👧 Girls:</span>
                                              <span className="demo-val">{yw.firstYear?.girls || 0}</span>
                                            </div>
                                          </div>
                                        </div>

                                        {/* YRC '25 Card (2nd Year) */}
                                        <div className="year-breakdown-card">
                                          <div className="year-card-header">
                                            <span className="year-badge">YRC '25</span>
                                            <span className="year-total-pill">{yw.secondYear?.total || 0} Total</span>
                                          </div>
                                          <div className="year-card-body">
                                            <div className="demographic-item">
                                              <span className="demo-label">👦 Boys:</span>
                                              <span className="demo-val">{yw.secondYear?.boys || 0}</span>
                                            </div>
                                            <div className="demographic-item">
                                              <span className="demo-label">👧 Girls:</span>
                                              <span className="demo-val">{yw.secondYear?.girls || 0}</span>
                                            </div>
                                          </div>
                                        </div>

                                        {/* YRC '24 Card (3rd Year) */}
                                        <div className="year-breakdown-card">
                                          <div className="year-card-header">
                                            <span className="year-badge">YRC '24</span>
                                            <span className="year-total-pill">{yw.thirdYear?.total || 0} Total</span>
                                          </div>
                                          <div className="year-card-body">
                                            <div className="demographic-item">
                                              <span className="demo-label">👦 Boys:</span>
                                              <span className="demo-val">{yw.thirdYear?.boys || 0}</span>
                                            </div>
                                            <div className="demographic-item">
                                              <span className="demo-label">👧 Girls:</span>
                                              <span className="demo-val">{yw.thirdYear?.girls || 0}</span>
                                            </div>
                                          </div>
                                        </div>

                                        {/* YRC '23 Card (4th Year) */}
                                        <div className="year-breakdown-card">
                                          <div className="year-card-header">
                                            <span className="year-badge">YRC '23</span>
                                            <span className="year-total-pill">{yw.fourthYear?.total || 0} Total</span>
                                          </div>
                                          <div className="year-card-body">
                                            <div className="demographic-item">
                                              <span className="demo-label">👦 Boys:</span>
                                              <span className="demo-val">{yw.fourthYear?.boys || 0}</span>
                                            </div>
                                            <div className="demographic-item">
                                              <span className="demo-label">👧 Girls:</span>
                                              <span className="demo-val">{yw.fourthYear?.girls || 0}</span>
                                            </div>
                                          </div>
                                        </div>
                                      </div>

                                      {/* Mini Comparison Table */}
                                      <div className="year-table-wrapper">
                                        <table className="year-mini-table">
                                          <thead>
                                            <tr>
                                              <th>Metric</th>
                                              <th>YRC '26</th>
                                              <th>YRC '25</th>
                                              <th>YRC '24</th>
                                              <th>YRC '23</th>
                                              <th className="highlight-col">All Batches Combined</th>
                                            </tr>
                                          </thead>
                                          <tbody>
                                            <tr>
                                              <td className="bold-cell">👦 Boys</td>
                                              <td>{yw.firstYear?.boys || 0}</td>
                                              <td>{yw.secondYear?.boys || 0}</td>
                                              <td>{yw.thirdYear?.boys || 0}</td>
                                              <td>{yw.fourthYear?.boys || 0}</td>
                                              <td className="highlight-col bold-cell">{ev.totalBoys}</td>
                                            </tr>
                                            <tr>
                                              <td className="bold-cell">👧 Girls</td>
                                              <td>{yw.firstYear?.girls || 0}</td>
                                              <td>{yw.secondYear?.girls || 0}</td>
                                              <td>{yw.thirdYear?.girls || 0}</td>
                                              <td>{yw.fourthYear?.girls || 0}</td>
                                              <td className="highlight-col bold-cell">{ev.totalGirls}</td>
                                            </tr>
                                            <tr className="summary-row">
                                              <td className="bold-cell">Total Participants</td>
                                              <td className="bold-cell">{yw.firstYear?.total || 0}</td>
                                              <td className="bold-cell">{yw.secondYear?.total || 0}</td>
                                              <td className="bold-cell">{yw.thirdYear?.total || 0}</td>
                                              <td className="bold-cell">{yw.fourthYear?.total || 0}</td>
                                              <td className="highlight-col grand-total">{ev.totalParticipants}</td>
                                            </tr>
                                          </tbody>
                                        </table>
                                      </div>
                                    </div>
                                  </td>
                                </tr>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            )}

            {/* TAB CONTENT: ATTENDANCE */}
            {activeTab === "attendance" && (
              <section className="committee-tab-panel">
                {/* Batch Selector Pills */}
                <div className="batch-switcher-bar">
                  <div className="batch-pills">
                    <button
                      type="button"
                      className={`batch-pill-btn ${selectedBatch === "23" ? "active" : ""}`}
                      onClick={() => handleBatchChange("23")}
                    >
                      🎓 YRC '23 Batch
                    </button>
                    <button
                      type="button"
                      className={`batch-pill-btn ${selectedBatch === "24" ? "active" : ""}`}
                      onClick={() => handleBatchChange("24")}
                    >
                      🎓 YRC '24 Batch
                    </button>
                    <button
                      type="button"
                      className={`batch-pill-btn ${selectedBatch === "25" ? "active" : ""}`}
                      onClick={() => handleBatchChange("25")}
                    >
                      🎓 YRC '25 Batch
                    </button>
                  </div>

                  <div className="batch-export-actions">
                    <button
                      type="button"
                      className="committee-btn export-pdf-btn"
                      onClick={handleExportBelow80PDF}
                      disabled={currentBatchStudents.length === 0}
                      title="Export department-wise PDF of students with less than 80 hours attendance"
                    >
                      📄 Export &lt; 80 Hrs PDF (Dept-wise)
                    </button>
                    <button
                      type="button"
                      className="committee-btn export-btn"
                      onClick={handleExportCSV}
                      disabled={sortedStudents.length === 0}
                      title="Export Current Filtered List to CSV"
                    >
                      📥 Export CSV
                    </button>
                  </div>
                </div>

                {/* Batch Summary Stats */}
                <div className="committee-kpi-grid">
                  <div className="committee-kpi-card blue">
                    <div className="kpi-icon">👥</div>
                    <div className="kpi-data">
                      <span className="kpi-value">{attendanceMetrics.total}</span>
                      <span className="kpi-label">Total Volunteers (20{selectedBatch})</span>
                    </div>
                  </div>
                  <div className="committee-kpi-card green">
                    <div className="kpi-icon">⚡</div>
                    <div className="kpi-data">
                      <span className="kpi-value">{attendanceMetrics.active}</span>
                      <span className="kpi-label">Active Volunteers (&gt; 0 hrs)</span>
                    </div>
                  </div>
                  <div className="committee-kpi-card gold">
                    <div className="kpi-icon">🏅</div>
                    <div className="kpi-data">
                      <span className="kpi-value">{attendanceMetrics.badgeHolders}</span>
                      <span className="kpi-label">Badge Earners (≥ 80 hrs)</span>
                    </div>
                  </div>
                  <div className="committee-kpi-card purple">
                    <div className="kpi-icon">⏱️</div>
                    <div className="kpi-data">
                      <span className="kpi-value">{attendanceMetrics.totalHours}</span>
                      <span className="kpi-label">Total Batch Hours</span>
                    </div>
                  </div>
                </div>

                {/* Search & Refresh Toolbar */}
                <div className="committee-toolbar">
                  <div className="toolbar-search">
                    <span className="search-icon">🔍</span>
                    <input
                      type="text"
                      placeholder="Search student by name, digital ID, register no, or dept..."
                      value={attendanceSearch}
                      onChange={(e) => setAttendanceSearch(e.target.value)}
                    />
                    {attendanceSearch && (
                      <button
                        type="button"
                        className="clear-search-btn"
                        onClick={() => setAttendanceSearch("")}
                      >
                        ✕
                      </button>
                    )}
                  </div>

                  <div className="results-count">
                    Showing <strong>{sortedStudents.length}</strong> of {currentBatchStudents.length} volunteers
                    {sortField && (
                      <span className="current-sort-tag">
                        Sorted by: <strong>{sortField === "attendance" ? "Attendance Hours" : sortField}</strong> ({sortDirection.toUpperCase()})
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    className="committee-btn refresh-btn"
                    onClick={() => {
                      setBatchCache((prev) => {
                        const copy = { ...prev };
                        delete copy[selectedBatch];
                        return copy;
                      });
                      fetchBatchAttendance(selectedBatch);
                    }}
                    disabled={batchLoading}
                    title="Reload batch from Google Sheets"
                  >
                    🔄 {batchLoading ? "Refreshing..." : "Refresh Batch"}
                  </button>
                </div>

                <div className="events-hint-note">
                  💡 <em>Click the <strong>Attendance (Hrs)</strong> column header to sort in ascending or descending order.</em>
                </div>

                {batchLoading && !batchCache[selectedBatch] ? (
                  <div className="panel-loading">
                    <div className="committee-spinner"></div>
                    <p>Loading YRC'{selectedBatch} attendance roster from Google Sheets...</p>
                  </div>
                ) : batchError ? (
                  <div className="committee-alert error">
                    <span>⚠️</span>
                    <div>{batchError}</div>
                    <button
                      type="button"
                      className="committee-btn small"
                      onClick={() => fetchBatchAttendance(selectedBatch)}
                    >
                      Retry
                    </button>
                  </div>
                ) : sortedStudents.length === 0 ? (
                  <div className="empty-state">
                    <span>🔍</span>
                    <h4>No students found matching "{attendanceSearch}"</h4>
                    <p>Try searching by partial name, digital ID or department.</p>
                  </div>
                ) : (
                  <div className="committee-table-container">
                    <table className="committee-table">
                      <thead>
                        <tr>
                          <th>S.No</th>
                          <th
                            className="sortable-th"
                            onClick={() => handleSortToggle("regNo")}
                            title="Click to sort by Register Number"
                          >
                            Register No {sortField === "regNo" ? (sortDirection === "asc" ? "▲" : "▼") : ""}
                          </th>
                          <th>Digital ID</th>
                          <th
                            className="sortable-th"
                            onClick={() => handleSortToggle("name")}
                            title="Click to sort by Name"
                          >
                            Name {sortField === "name" ? (sortDirection === "asc" ? "▲" : "▼") : ""}
                          </th>
                          <th
                            className="sortable-th"
                            onClick={() => handleSortToggle("gender")}
                            title="Click to sort by Gender"
                          >
                            Gender {sortField === "gender" ? (sortDirection === "asc" ? "▲" : "▼") : ""}
                          </th>
                          <th>Department</th>
                          <th
                            className="sortable-th active-sort-th"
                            onClick={() => handleSortToggle("attendance")}
                            title="Click to sort by Attendance Hours"
                          >
                            Attendance (Hrs) {sortField === "attendance" ? (sortDirection === "asc" ? "▲" : "▼") : "↕"}
                          </th>
                          <th
                            className="sortable-th"
                            onClick={() => handleSortToggle("rank")}
                            title="Click to sort by Batch Rank"
                          >
                            Batch Rank {sortField === "rank" ? (sortDirection === "asc" ? "▲" : "▼") : ""}
                          </th>
                          <th>Honor Tier</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sortedStudents.map((st, index) => (
                          <tr key={st.digitalId || index}>
                            <td className="center-cell">{index + 1}</td>
                            <td className="mono-cell">{st.regNo || "—"}</td>
                            <td>
                              <span className="digital-id-chip">{st.digitalId}</span>
                            </td>
                            <td className="bold-cell">{st.name}</td>
                            <td className="center-cell">
                              <span className={`gender-chip ${(st.gender || "").toLowerCase()}`}>
                                {st.gender || "—"}
                              </span>
                            </td>
                            <td>{st.dept}</td>
                            <td className="center-cell">
                              <span className="attendance-hours-badge highlight">
                                {st.attendance} hrs
                              </span>
                            </td>
                            <td className="center-cell">
                              {st.rank ? (
                                <span className="rank-badge">#{st.rank}</span>
                              ) : (
                                "—"
                              )}
                            </td>
                            <td className="center-cell">
                              {st.badge === "Gold" && (
                                <span className="tier-badge gold">🥇 Gold</span>
                              )}
                              {st.badge === "Silver" && (
                                <span className="tier-badge silver">🥈 Silver</span>
                              )}
                              {st.badge === "Bronze" && (
                                <span className="tier-badge bronze">🥉 Bronze</span>
                              )}
                              {!st.badge && (
                                <span className="tier-badge none">Contributor</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            )}
          </div>
        )}
      </main>

      {standaloneMode ? <StandaloneFooter /> : <Footer />}
    </div>
  );
}
