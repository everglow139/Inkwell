import { createRoot } from "react-dom/client";
import App from "./App";
import { book } from "./workspace/workspace";
createRoot(document.getElementById("root")!).render(<App />);
void book.start();
