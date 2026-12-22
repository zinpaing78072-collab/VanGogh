import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { App } from "../../app/App";
import { getState, resetStore, setState } from "../../app/store";
import type { AccountReply } from "../../bridge/types";
import { AccountGate } from "./AccountGate";

/**
 * A scripted stand-in for `AccountController`: the launch read answers the
 * scenario, and each request parks two `pending` polls before its settled
 * reply, exactly like the IO worker on the Java side.
 */

const ACCOUNT = {
  id: 1,
  name: "Vincent van Gogh",
  email: "vincent@example.com",
  createdAt: 1710408060,
  username: "vincent.van.gogh",
  photo: null,
  banner: null,
};

function reply(
  status: AccountReply["status"],
  extra: Partial<AccountReply> = {}
): AccountReply {
  return { status, error: null, account: null, notice: null, ...extra };
}

const PENDING = reply("pending");

let load: AccountReply;
let signup: AccountReply;
let resend: AccountReply;
let confirm: (code: string) => AccountReply;
let signIn: (email: string, password: string, remember: boolean) => AccountReply;
let resetRequest: AccountReply;
let resetConfirm: (email: string, code: string, password: string) => AccountReply;
let signOut: AccountReply;
let calls: Array<{ command: string; args: unknown }>;
let generation: number;
let slots: Map<number, AccountReply[]>;

beforeEach(() => {
  resetStore();
  calls = [];
  generation = 0;
  slots = new Map();
  load = reply("signup");
  signup = reply("code-sent", { notice: "check your inbox" });
  resend = reply("code-sent", { notice: "another code is on its way" });
  confirm = (code) =>
    code === "123456"
      ? reply("ok", { account: ACCOUNT })
      : reply("error", { error: "That code is wrong or has expired." });
  signIn = (_email, password, _remember) =>
    password === "Starry-Night-1889"
      ? reply("ok", { account: ACCOUNT })
      : reply("error", { error: "email or password is incorrect" });
  resetRequest = reply("code-sent", {
    notice: "if that address has an account, a code is on its way",
  });
  resetConfirm = (_email, code, password) =>
    code === "654321" && password === "new-password-9"
      ? reply("ok", {
          notice: "your password has been updated — sign in with your new password",
        })
      : reply("error", { error: "that code is wrong or has expired" });
  signOut = reply("signed-out");

  window.krema = {
    invoke: async (command: string, args?: unknown) => {
      const fields = (args ?? {}) as Record<string, unknown>;
      calls.push({ command, args: fields });

      switch (command) {
        case "loadAccount":
          return load;

        case "requestSignUp":
        case "requestResendSignUpCode":
        case "requestConfirmSignUp":
        case "requestPasswordReset":
        case "requestConfirmPasswordReset": {
          generation += 1;
          const settled =
            command === "requestSignUp"
              ? signup
              : command === "requestResendSignUpCode"
                ? resend
                : command === "requestConfirmSignUp"
                  ? confirm(String(fields.code ?? ""))
                  : command === "requestPasswordReset"
                    ? resetRequest
                    : resetConfirm(
                        String(fields.email ?? ""),
                        String(fields.code ?? ""),
                        String(fields.password ?? "")
                      );
          slots.set(generation, [PENDING, PENDING, settled]);
          return generation;
        }

        case "pollSignUp":
        case "pollPasswordReset":
          return slots.get(Number(fields.generation))?.shift() ?? PENDING;

        case "requestSignIn": {
          generation += 1;
          const settled = signIn(
            String(fields.email ?? ""),
            String(fields.password ?? ""),
            Boolean(fields.remember)
          );
          slots.set(generation, [PENDING, PENDING, settled]);
          return generation;
        }

        case "pollSignIn":
          return slots.get(Number(fields.generation))?.shift() ?? PENDING;

        case "requestSignOut":
          return signOut;

        default:
          throw new Error("unmocked command: " + command);
      }
    },
  };
});

afterEach(() => {
  cleanup();
  delete window.krema;
});

/** Put the store on one gate screen, as the launch read would have. */
function seed(
  status: "signup" | "verify" | "signed-out" | "forgot" | "reset" | "error",
  pendingEmail = ""
) {
  setState((state) => ({
    ...state,
    account: { ...state.account, status, pendingEmail },
  }));
}

function fillSignUp(email = "vincent@example.com", password = "Starry-Night-1889") {
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Vincent" } });
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: email } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: password } });
}

describe("AccountGate", () => {
  it("shows the splash while the launch read is in flight", () => {
    render(<AccountGate />);

    expect(screen.getByText(/opening your gallery/i)).toBeTruthy();
    expect(screen.queryByLabelText("Email")).toBeNull();
  });

  it("opens first run on the signup form", () => {
    seed("signup");
    render(<AccountGate />);

    expect(screen.getByRole("heading", { name: /create your profile/i })).toBeTruthy();
    expect(screen.getByLabelText("Name")).toBeTruthy();
    expect(screen.getByLabelText("Email")).toBeTruthy();
    expect(screen.getByLabelText("Password")).toBeTruthy();
  });

  it("mounts nothing but the gate before sign-in", async () => {
    render(<App />);

    await screen.findByRole("heading", { name: /create your profile/i });

    // The shell's hooks would issue their own commands; only the launch read ran.
    expect(calls.map((call) => call.command)).toEqual(["loadAccount"]);
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(document.getElementById("searchInput")).toBeNull();
    expect(document.getElementById("homeView")).toBeNull();
  });

  it("paints the sign-in form from a signed-out launch read", async () => {
    load = reply("signed-out");
    render(<App />);

    await screen.findByRole("heading", { name: /welcome back/i });
    expect(calls.map((call) => call.command)).toEqual(["loadAccount"]);
    expect(document.getElementById("sidebarNav")).toBeNull();
  });

  it("switches between sign-in and signup from the form links", () => {
    seed("signed-out");
    render(<AccountGate />);

    fireEvent.click(screen.getByRole("button", { name: /sign up/i }));

    expect(screen.getByRole("heading", { name: /create your profile/i })).toBeTruthy();
    expect(getState().account.status).toBe("signup");

    fireEvent.click(screen.getByRole("button", { name: /^sign in$/i }));

    expect(screen.getByRole("heading", { name: /welcome back/i })).toBeTruthy();
    expect(getState().account.status).toBe("signed-out");
  });

  it("retries the launch read from the error card", async () => {
    load = reply("error", { error: "The account database is locked." });
    render(<App />);

    await screen.findByText("The account database is locked.");

    load = reply("signup");
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));

    await screen.findByRole("heading", { name: /create your profile/i });
    expect(calls.filter((call) => call.command === "loadAccount")).toHaveLength(2);
  });

  it("sends the form to requestSignUp and drains to the code screen", async () => {
    seed("signup");
    render(<AccountGate />);

    fillSignUp();
    fireEvent.click(screen.getByRole("button", { name: /send my code/i }));

    expect(calls[0]).toEqual({
      command: "requestSignUp",
      args: {
        email: "vincent@example.com",
        password: "Starry-Night-1889",
        name: "Vincent",
      },
    });

    await screen.findByLabelText("Six-digit code", {}, { timeout: 4000 });
    expect(getState().account.status).toBe("verify");
    expect(getState().account.pendingEmail).toBe("vincent@example.com");
    expect(calls.some((call) => call.command === "pollSignUp")).toBe(true);
  });

  it("submits the signup form on Enter", async () => {
    seed("signup");
    render(<AccountGate />);

    fillSignUp();
    const form = screen.getByLabelText("Name").closest("form");
    expect(form).not.toBeNull();
    fireEvent.submit(form as HTMLFormElement);

    await screen.findByLabelText("Six-digit code", {}, { timeout: 4000 });
    expect(calls[0]?.command).toBe("requestSignUp");
  });

  it("keeps the wrong code on screen under the error", async () => {
    seed("verify", "vincent@example.com");
    render(<AccountGate />);

    const field = screen.getByLabelText("Six-digit code") as HTMLInputElement;
    fireEvent.change(field, { target: { value: "000000" } });
    fireEvent.click(screen.getByRole("button", { name: /confirm code/i }));

    await screen.findByText("That code is wrong or has expired.", {}, { timeout: 4000 });
    expect(field.value).toBe("000000");
    expect(getState().account.status).toBe("verify");
    expect(getState().account.error).toBe("That code is wrong or has expired.");
  });

  it("opens the shell when the mailed code is accepted", async () => {
    seed("verify", "vincent@example.com");
    render(<AccountGate />);

    fireEvent.change(screen.getByLabelText("Six-digit code"), {
      target: { value: "123456" },
    });
    fireEvent.click(screen.getByRole("button", { name: /confirm code/i }));

    await waitFor(() => expect(getState().account.status).toBe("signed-in"), {
      timeout: 4000,
    });
    expect(getState().account.user).toEqual(ACCOUNT);
    expect(calls[0]).toEqual({
      command: "requestConfirmSignUp",
      args: { code: "123456" },
    });
  });

  it("resends through requestResendSignUpCode, never the signup form", async () => {
    seed("verify", "vincent@example.com");
    render(<AccountGate />);

    fireEvent.click(screen.getByRole("button", { name: /resend code/i }));

    await screen.findByText("another code is on its way", {}, { timeout: 4000 });
    expect(calls[0]).toEqual({ command: "requestResendSignUpCode", args: {} });
    expect(calls.some((call) => call.command === "requestSignUp")).toBe(false);
    expect(getState().account.status).toBe("verify");

    // The cooldown starts only now, on a real send.
    const button = screen.getByRole("button", {
      name: /resend in \d+s/i,
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
  });

  it("leaves Resend pressable when the send fails", async () => {
    resend = reply("error", { error: "The mail service is not configured." });
    seed("verify", "vincent@example.com");
    render(<AccountGate />);

    fireEvent.click(screen.getByRole("button", { name: /resend code/i }));

    await screen.findByText("The mail service is not configured.", {}, { timeout: 4000 });
    const button = screen.getByRole("button", {
      name: /resend code/i,
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    expect(getState().account.busy).toBe(false);
  });

  it("opens the sign-in form when a claimed profile has no session", () => {
    seed("signed-out");
    render(<AccountGate />);

    expect(screen.getByRole("heading", { name: /welcome back/i })).toBeTruthy();
    expect(screen.getByLabelText("Email")).toBeTruthy();
    expect(screen.getByLabelText("Password")).toBeTruthy();
  });

  it("opens the shell on F8 without a sign-in round trip", () => {
    seed("signed-out");
    render(<AccountGate />);

    fireEvent.keyDown(window, { key: "F8" });

    expect(getState().account.status).toBe("signed-in");
    expect(getState().account.user).toMatchObject({
      name: "Dev",
      email: "dev@localhost",
    });
    expect(calls).toEqual([]);
  });

  it("opens the shell on Ctrl+Shift+D when macOS consumes the F-key", () => {
    seed("signed-out");
    render(<AccountGate />);

    fireEvent.keyDown(window, { key: "D", ctrlKey: true, shiftKey: true });

    expect(getState().account.status).toBe("signed-in");
    expect(getState().account.user).toMatchObject({
      name: "Dev",
      email: "dev@localhost",
    });
    expect(calls).toEqual([]);
  });

  it("ignores Ctrl+D without Shift so normal shortcuts stay inert", () => {
    seed("signed-out");
    render(<AccountGate />);

    fireEvent.keyDown(window, { key: "d", ctrlKey: true });

    expect(getState().account.status).toBe("signed-out");
    expect(calls).toEqual([]);
  });

  it("signs in through requestSignIn and drains to the shell", async () => {
    seed("signed-out");
    render(<AccountGate />);

    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "vincent@example.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "Starry-Night-1889" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^sign in$/i }));

    expect(calls[0]).toEqual({
      command: "requestSignIn",
      args: {
        email: "vincent@example.com",
        password: "Starry-Night-1889",
        remember: false,
      },
    });

    await waitFor(() => expect(getState().account.status).toBe("signed-in"), {
      timeout: 4000,
    });
    expect(getState().account.user).toEqual(ACCOUNT);
    expect(calls.some((call) => call.command === "pollSignIn")).toBe(true);
  });

  it("sends remember true when the box is ticked", async () => {
    seed("signed-out");
    render(<AccountGate />);

    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "vincent@example.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "Starry-Night-1889" },
    });
    fireEvent.click(screen.getByLabelText("Remember me"));
    fireEvent.click(screen.getByRole("button", { name: /^sign in$/i }));

    expect(calls[0]).toEqual({
      command: "requestSignIn",
      args: {
        email: "vincent@example.com",
        password: "Starry-Night-1889",
        remember: true,
      },
    });
    await waitFor(() => expect(getState().account.status).toBe("signed-in"), {
      timeout: 4000,
    });
  });

  it("forgot password mails a code, resets, and returns to sign-in with a notice", async () => {
    seed("signed-out");
    render(<AccountGate />);

    fireEvent.click(screen.getByRole("button", { name: /forgot password/i }));
    expect(screen.getByRole("heading", { name: /forgot your password/i })).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "vincent@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: /send reset code/i }));

    await screen.findByRole("heading", { name: /set a new password/i }, { timeout: 4000 });
    expect(calls[0]).toEqual({
      command: "requestPasswordReset",
      args: { email: "vincent@example.com" },
    });
    expect(getState().account.status).toBe("reset");
    expect(getState().account.pendingEmail).toBe("vincent@example.com");

    fireEvent.change(screen.getByLabelText("Six-digit code"), {
      target: { value: "654321" },
    });
    fireEvent.change(screen.getByLabelText("New password"), {
      target: { value: "new-password-9" },
    });
    fireEvent.change(screen.getByLabelText("Confirm new password"), {
      target: { value: "new-password-9" },
    });
    fireEvent.click(screen.getByRole("button", { name: /reset password/i }));

    await screen.findByRole("heading", { name: /welcome back/i }, { timeout: 4000 });
    expect(calls).toContainEqual({
      command: "requestConfirmPasswordReset",
      args: {
        email: "vincent@example.com",
        code: "654321",
        password: "new-password-9",
      },
    });
    expect(calls.some((call) => call.command === "pollPasswordReset")).toBe(true);
    expect(getState().account.status).toBe("signed-out");
    expect(screen.getByText(/password has been updated/i)).toBeTruthy();
  });

  it("keeps the reset form and reports a refused code", async () => {
    seed("signed-out");
    render(<AccountGate />);

    fireEvent.click(screen.getByRole("button", { name: /forgot password/i }));
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "vincent@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: /send reset code/i }));
    await screen.findByRole("heading", { name: /set a new password/i }, { timeout: 4000 });

    fireEvent.change(screen.getByLabelText("Six-digit code"), {
      target: { value: "000000" },
    });
    fireEvent.change(screen.getByLabelText("New password"), {
      target: { value: "new-password-9" },
    });
    fireEvent.change(screen.getByLabelText("Confirm new password"), {
      target: { value: "new-password-9" },
    });
    fireEvent.click(screen.getByRole("button", { name: /reset password/i }));

    await screen.findByText("that code is wrong or has expired", {}, { timeout: 4000 });
    expect(getState().account.status).toBe("reset");
    expect((screen.getByLabelText("Six-digit code") as HTMLInputElement).value).toBe(
      "000000"
    );
  });

  it("resends a reset code and starts the cooldown on a real send", async () => {
    seed("reset", "vincent@example.com");
    setState((state) => ({
      ...state,
      account: { ...state.account, notice: "if that address has an account, a code is on its way" },
    }));
    render(<AccountGate />);

    fireEvent.click(screen.getByRole("button", { name: /resend code/i }));

    await waitFor(
      () =>
        expect(
          (screen.getByRole("button", { name: /resend in \d+s/i }) as HTMLButtonElement)
            .disabled
        ).toBe(true),
      { timeout: 4000 }
    );
    expect(calls.some((call) => call.command === "requestPasswordReset")).toBe(true);
  });

  it("keeps the sign-in form and the address under a refusal", async () => {
    seed("signed-out");
    render(<AccountGate />);

    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "vincent@example.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "not-the-password" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^sign in$/i }));

    await screen.findByText("email or password is incorrect", {}, { timeout: 4000 });
    expect(getState().account.status).toBe("signed-out");
    expect((screen.getByLabelText("Email") as HTMLInputElement).value).toBe(
      "vincent@example.com"
    );
  });
});
