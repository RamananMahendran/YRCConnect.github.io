// src/App.js
import React from "react";
import { BrowserRouter as Router, Routes, Route } from "react-router-dom";
import AboutPage from "./components/AboutPage";
import EventsPage from "./components/EventsPage";
import VolunteerPortal from "./components/VolunteerPortal";
import CommitteePortal from "./components/CommitteePortal";
import ContactPage from "./components/ContactPage";

function App() {
  return (
    <Router basename={process.env.PUBLIC_URL}>
      <Routes>
        {/*<Route path="/" element={<HomePage />} />*/}
        <Route path="/" element={<VolunteerPortal isStandalone={true} />} />
        <Route path="/about" element={<AboutPage />} />
        <Route path="/events" element={<EventsPage />} />
        <Route path="/volunteer" element={<VolunteerPortal isStandalone={false} />} />
        <Route path="/portal" element={<VolunteerPortal isStandalone={true} />} />
        <Route path="/committee" element={<CommitteePortal isStandalone={false} />} />
        <Route path="/committee-portal" element={<CommitteePortal isStandalone={true} />} />
        <Route path="/contact" element={<ContactPage />} />
      </Routes>
    </Router>
  );
}

export default App;
