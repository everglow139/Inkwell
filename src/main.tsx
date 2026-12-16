import { createRoot } from "react-dom/client";
import App from "./App";
import { book } from "./workspace";
createRoot(document.getElementById("root")!).render(<App />);
void book.start();
