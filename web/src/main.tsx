import { CSPProvider } from "@base-ui/react/csp-provider";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Router } from "wouter";
import { ApiError } from "./api/errors";
import { App } from "./app";
import { base } from "./lib/base";
import "./styles/app.css";

const client = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      // events.ts compares what changed while the tab was hidden
      refetchOnWindowFocus: false,
      // a refusal stays a refusal, only a lost connection is worth another try
      retry: (n, e) => n < 1 && e instanceof ApiError && e.code === "unreachable",
      retryDelay: 1000,
      refetchInterval: (query) => (query.state.error instanceof ApiError && query.state.error.code === "unreachable" ? 10_000 : false),
    },
  },
});

// the page has its files by a relative address, right for the address it was loaded at.
// The browser asks for the icon again after a move to another depth, so it gets the whole address
const icon = document.querySelector<HTMLLinkElement>("link[rel=icon]");
if (icon) icon.href = icon.href;

if (import.meta.env.DEV) {
  // ?mock=bad,viewer picks what the mock server answers, see mock/server.ts
  const mock = new URLSearchParams(location.search).get("mock");
  if (mock !== null) document.cookie = `mock=${mock};path=/admin`;
  if (mock !== null && !/out|first/.test(mock)) sessionStorage.setItem("ay-admin-tab", "mock");
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <CSPProvider disableStyleElements>
      <QueryClientProvider client={client}>
        <Router base={base}>
          <App client={client} />
        </Router>
      </QueryClientProvider>
    </CSPProvider>
  </StrictMode>,
);
