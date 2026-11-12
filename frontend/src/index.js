import React from "react";
import ReactDOM from "react-dom/client";
import "./index.css";
import App from "./App";

// Visitor analytics, off unless a Google Analytics ID is set for the build
// (REACT_APP_GA_ID=G-XXXXXXX). The staff back end is never tracked.
const GA_ID = process.env.REACT_APP_GA_ID;
if (GA_ID && !window.location.pathname.startsWith("/admin")) {
  const tag = document.createElement("script");
  tag.async = true;
  tag.src = `https://www.googletagmanager.com/gtag/js?id=${GA_ID}`;
  document.head.appendChild(tag);
  window.dataLayer = window.dataLayer || [];
  window.gtag = function gtag() { window.dataLayer.push(arguments); };
  window.gtag("js", new Date());
  window.gtag("config", GA_ID);
}

const root = ReactDOM.createRoot(document.getElementById("root"));
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
