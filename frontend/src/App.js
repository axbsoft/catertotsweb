import React, { Suspense, lazy, useEffect } from "react";
import { BrowserRouter, Routes, Route, Navigate, useLocation } from "react-router-dom";
import Navbar from "./components/Navbar";
import Footer from "./components/Footer";
import Home from "./pages/Home";
import About from "./pages/About";
import Menus from "./pages/Menus";
import Dietitian from "./pages/Dietitian";
import Contact from "./pages/Contact";
import Faq from "./pages/Faq";
import Terms from "./pages/Terms";
import { NewsList, NewsPost } from "./pages/News";
import { FamilyTrays, BirthdayTreat } from "./pages/OrderPages";
import NotFound from "./pages/NotFound";
import { legacyTarget } from "./lib/legacy";
import { ORDER_SITE } from "./lib/site";

// The staff back end is its own bundle: visitors never download it.
const Admin = lazy(() => import("./admin/Admin"));

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

// Anything that isn't a page: an address from the previous site is sent to its new
// home; everything else gets the not-found page (it used to render blank).
function Fallback() {
  const { pathname } = useLocation();
  const target = legacyTarget(pathname);
  useEffect(() => {
    if (target?.external) window.location.replace(ORDER_SITE[target.external]);
  }, [target]);
  if (target?.to) return <Navigate to={target.to} replace />;
  if (target?.external) return <div className="container-x py-32 text-center text-stone-500">Taking you to the ordering site…</div>;
  return <NotFound />;
}

function Site() {
  return (
    <div className="flex min-h-screen flex-col bg-brand-cream">
      <Navbar />
      <main className="flex-1">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/about" element={<About />} />
          <Route path="/menus" element={<Menus />} />
          <Route path="/our-dietitian" element={<Dietitian />} />
          <Route path="/contact" element={<Contact />} />
          <Route path="/faq" element={<Faq />} />
          <Route path="/terms" element={<Terms />} />
          <Route path="/news" element={<NewsList />} />
          <Route path="/news/:slug" element={<NewsPost />} />
          <Route path="/emergency-lunch" element={<Navigate to="/menus?category=emergency-meal" replace />} />
          <Route path="/family-trays" element={<FamilyTrays />} />
          <Route path="/birthday-treat" element={<BirthdayTreat />} />
          <Route path="*" element={<Fallback />} />
        </Routes>
      </main>
      <Footer />
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <ScrollToTop />
      <Routes>
        <Route path="/admin/*" element={<Suspense fallback={<div className="p-10 text-center text-stone-400">Loading…</div>}><Admin /></Suspense>} />
        <Route path="*" element={<Site />} />
      </Routes>
    </BrowserRouter>
  );
}
