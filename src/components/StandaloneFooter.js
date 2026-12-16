import React from "react";
import "./StandaloneFooter.css";

const SUPPORT_FORM_URL =
  "https://script.google.com/a/macros/ssn.edu.in/s/AKfycbyL7rXbKFdXMFbHjxR3g_lWvGWzQQ6vJNqq11TgSOGogP7oBYqCQWB2hiMkp5W-JVUe5w/exec";

export default function StandaloneFooter() {
  return (
    <footer className="standalone-footer">
      <div className="standalone-footer-container">
        <div className="standalone-footer-left">
          <span className="footer-title">SSN Youth Red Cross</span>
          <span className="footer-dot">•</span>
          <span className="footer-sub">Official Volunteer Portal</span>
        </div>

        <div className="standalone-footer-links">
          <a
            href={SUPPORT_FORM_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="footer-link"
          >
            Contact Support
          </a>
        </div>
      </div>
      <div className="standalone-footer-bottom">
        © SSN Youth Red Cross 2026. All rights reserved.
      </div>
    </footer>
  );
}
