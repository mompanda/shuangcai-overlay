import { createRoot } from "react-dom/client";
import OverlayClient from "./overlay-client";
import "./globals.css";

createRoot(document.getElementById("root")!).render(<OverlayClient />);
