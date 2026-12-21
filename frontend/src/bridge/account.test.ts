import { beforeEach, describe, expect, it } from "vitest";
import {
  loadAccount,
  pollPasswordReset,
  pollSignIn,
  pollSignUp,
  requestConfirmPasswordReset,
  requestConfirmSignUp,
  requestPasswordReset,
  requestResendSignUpCode,
  requestSignIn,
  requestSignOut,
  requestSignUp,
  saveProfile,
} from "./account";
import type { AccountReply, AccountStatus } from "./types";

/**
 * The command names and payload keys below are the Java side's contract
 * (vangogh/controller/AccountController.java and AccountReply.java). Krema
 * binds arguments by name, so a renamed key is a silent broken IPC call; every
 * one is pinned here.
 */

const calls: Array<{ command: string; args: unknown }> = [];

let reply: AccountReply;

beforeEach(() => {
  calls.length = 0;
  reply = {
    status: "ok",
    error: null,
    account: {
      id: 7,
      name: "Ada Lovelace",
      email: "ada@example.com",
      createdAt: 1_700_000_000,
      username: "ada.lovelace",
      photo: null,
      banner: null,
    },
    notice: null,
  };
  window.krema = {
    invoke: async (command: string, args?: unknown) => {
      calls.push({ command, args });
      return command === "loadAccount"
        || command === "pollSignUp"
        || command === "pollSignIn"
        || command === "pollPasswordReset"
        ? reply
        : 42;
    },
  };
});

describe("loadAccount", () => {
  it("calls the synchronous read with an empty argument object", async () => {
    await expect(loadAccount()).resolves.toBe(reply);

    expect(calls).toEqual([{ command: "loadAccount", args: {} }]);
  });
});

describe("requestSignUp", () => {
  it("sends email, password, name in the Java parameter order", async () => {
    await expect(
      requestSignUp("ada@example.com", "correct horse", "Ada Lovelace")
    ).resolves.toBe(42);

    expect(calls).toEqual([
      {
        command: "requestSignUp",
        args: {
          email: "ada@example.com",
          password: "correct horse",
          name: "Ada Lovelace",
        },
      },
    ]);
  });

  it("pins the argument key order by object shape", async () => {
    await requestSignUp("ada@example.com", "correct horse", "Ada Lovelace");

    expect(Object.keys(calls[0]?.args as Record<string, unknown>)).toEqual([
      "email",
      "password",
      "name",
    ]);
  });
});

describe("requestResendSignUpCode", () => {
  it("calls the resend command with an empty argument object", async () => {
    await expect(requestResendSignUpCode()).resolves.toBe(42);

    expect(calls).toEqual([{ command: "requestResendSignUpCode", args: {} }]);
  });
});

describe("requestConfirmSignUp", () => {
  it("carries the mailed code under the key the controller reads", async () => {
    await expect(requestConfirmSignUp("428913")).resolves.toBe(42);

    expect(calls).toEqual([
      { command: "requestConfirmSignUp", args: { code: "428913" } },
    ]);
  });
});

describe("pollSignUp", () => {
  it("drains the one slot by generation and returns the whole reply", async () => {
    reply = {
      status: "code-sent",
      error: null,
      account: null,
      notice: "check your inbox for the code",
    };

    await expect(pollSignUp(42)).resolves.toBe(reply);

    expect(calls).toEqual([{ command: "pollSignUp", args: { generation: 42 } }]);
  });
});

describe("requestSignIn", () => {
  it("sends email, password and remember in the controller's parameter order", async () => {
    await expect(
      requestSignIn("ada@example.com", "correct horse", true)
    ).resolves.toBe(42);

    expect(calls).toEqual([
      {
        command: "requestSignIn",
        args: { email: "ada@example.com", password: "correct horse", remember: true },
      },
    ]);
    expect(Object.keys(calls[0]?.args as Record<string, unknown>)).toEqual([
      "email",
      "password",
      "remember",
    ]);
  });

  it("carries an unchecked box as remember false", async () => {
    await requestSignIn("ada@example.com", "correct horse", false);

    expect(calls[0]?.args).toMatchObject({ remember: false });
  });
});

describe("requestPasswordReset", () => {
  it("sends the address under the email key", async () => {
    await expect(requestPasswordReset("ada@example.com")).resolves.toBe(42);

    expect(calls).toEqual([
      { command: "requestPasswordReset", args: { email: "ada@example.com" } },
    ]);
  });
});

describe("requestConfirmPasswordReset", () => {
  it("sends email, code and password in the controller's order", async () => {
    await expect(
      requestConfirmPasswordReset("ada@example.com", "428913", "new-password-9")
    ).resolves.toBe(42);

    expect(calls).toEqual([
      {
        command: "requestConfirmPasswordReset",
        args: {
          email: "ada@example.com",
          code: "428913",
          password: "new-password-9",
        },
      },
    ]);
    expect(Object.keys(calls[0]?.args as Record<string, unknown>)).toEqual([
      "email",
      "code",
      "password",
    ]);
  });
});

describe("pollPasswordReset", () => {
  it("drains the shared slot by generation", async () => {
    await expect(pollPasswordReset(11)).resolves.toBe(reply);

    expect(calls).toEqual([
      { command: "pollPasswordReset", args: { generation: 11 } },
    ]);
  });
});

describe("pollSignIn", () => {
  it("drains the shared slot by generation", async () => {
    await expect(pollSignIn(9)).resolves.toBe(reply);

    expect(calls).toEqual([{ command: "pollSignIn", args: { generation: 9 } }]);
  });
});

describe("requestSignOut", () => {
  it("calls the synchronous sign-out with an empty argument object", async () => {
    window.krema = {
      invoke: async (command: string, args?: unknown) => {
        calls.push({ command, args });
        return { status: "signed-out", error: null, account: null, notice: null };
      },
    };

    await expect(requestSignOut()).resolves.toEqual({
      status: "signed-out",
      error: null,
      account: null,
      notice: null,
    });

    expect(calls).toEqual([{ command: "requestSignOut", args: {} }]);
  });
});

describe("saveProfile", () => {
  it("sends identity then media under the Java parameter names, in order", async () => {
    await expect(
      saveProfile(
        "Ada Lovelace",
        "ada.lovelace",
        "ada@example.com",
        "data:image/png;base64,AA",
        "data:video/webm;base64,BB"
      )
    ).resolves.toBe(42);

    expect(calls).toEqual([
      {
        command: "saveProfile",
        args: {
          name: "Ada Lovelace",
          username: "ada.lovelace",
          email: "ada@example.com",
          photo: "data:image/png;base64,AA",
          banner: "data:video/webm;base64,BB",
        },
      },
    ]);
    expect(Object.keys(calls[0]?.args as Record<string, unknown>)).toEqual([
      "name",
      "username",
      "email",
      "photo",
      "banner",
    ]);
  });

  it("returns the whole reply so the caller can read the saved account or error", async () => {
    window.krema = {
      invoke: async () => reply,
    };

    await expect(saveProfile("Ada", "ada", "ada@example.com", null, null)).resolves.toBe(reply);
  });
});

describe("AccountStatus", () => {
  it("is the six-value union the Java status strings use, not a bare string", () => {
    // A widened `string` would make this annotation fail to compile.
    const widened: string extends AccountStatus ? true : false = false;

    // Compile fails if the union gains or loses a status.
    const screens: Record<AccountStatus, string> = {
      pending: "poll again",
      ok: "signed in",
      "code-sent": "verify",
      signup: "signup",
      "signed-out": "signed out",
      error: "error",
    };

    expect(widened).toBe(false);
    expect(Object.keys(screens)).toEqual([
      "pending",
      "ok",
      "code-sent",
      "signup",
      "signed-out",
      "error",
    ]);
  });
});
