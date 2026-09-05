// Entry point React. Terhubung ke: App.jsx, styles/variables.css, index.css
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import "./styles/variables.css"; // palet warna global, harus diimport paling atas
import './index.css';

import App from "./App.jsx";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <App />
  </StrictMode>
);
