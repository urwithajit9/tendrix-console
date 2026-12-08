import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createClient } from "./api/client";
import { App } from "./App";

const queryClient = new QueryClient();
// A refused refresh ends the session; a reload brings back the sign-in page.
const api = createClient({ baseUrl: "", onSignedOut: () => location.reload() });

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App api={api} />
    </QueryClientProvider>
  </StrictMode>,
);
