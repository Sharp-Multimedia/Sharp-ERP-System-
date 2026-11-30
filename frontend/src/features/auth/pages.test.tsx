import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import i18n from "@/i18n";

import { LoginPage } from "./pages";
import { AuthProvider } from "./session";

function renderLogin() {
  globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({ error: { code: "not_authenticated", message: "x" } }), { status: 403 }));
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <AuthProvider>
        <MemoryRouter>
          <LoginPage />
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

describe("LoginPage localisation", () => {
  afterEach(async () => {
    await i18n.changeLanguage("en");
  });

  it.each([
    ["en", "Sign in to your store", "Password"],
    ["mr", "तुमच्या दुकानात साइन इन करा", "पासवर्ड"],
    ["hi", "अपने स्टोर में साइन इन करें", "पासवर्ड"],
  ])("renders in %s", async (lang, heading, password) => {
    await i18n.changeLanguage(lang);
    renderLogin();
    expect(screen.getByRole("heading", { name: heading })).toBeInTheDocument();
    expect(screen.getByLabelText(new RegExp(password), { selector: "input" })).toBeInTheDocument();
    expect(document.documentElement.lang).toBe(lang);
  });
});
