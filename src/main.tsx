import { createRoot } from "react-dom/client";
import "./styles/base.css";
import "./styles/layout.css";
import "./styles/pages.css";
import "./styles/admin.css";
import App from "./App";

createRoot(document.getElementById("root")!).render(<App />);
