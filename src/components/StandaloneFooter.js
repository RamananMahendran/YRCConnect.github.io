import React from "react";
import { Link } from "react-router-dom";
import "./StandaloneFooter.css";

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
          <Link to="/contact#dashboard-support" className="footer-link">Contact Support</Link>
        </div>
      </div>
      <div className="standalone-footer-bottom">
        © SSN Youth Red Cross 2026. All rights reserved.
      </div>
    </footer>
  );
}
