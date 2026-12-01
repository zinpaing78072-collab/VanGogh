// The mock backend runs PBKDF2/SHA-256 through WebCrypto, which jsdom lacks.
// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockAuth } from "./mockAuth";

beforeEach(() => {
  mockAuth.reset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("mockAuth", () => {
  it("keeps the fixture as a PBKDF2 digest and verifies it", async () => {
    await mockAuth.ready();
    expect(await mockAuth.verifyCurrentPassword(mockAuth.getFixturePassword())).toBe(true);
    expect(await mockAuth.verifyCurrentPassword("not-the-password")).toBe(false);
  });

  it("changes the password only when the current one matches", async () => {
    const rejected = await mockAuth.changePassword("not-the-password", "NewPassword!23");
    expect(rejected).toEqual({ ok: false, code: "current_password_invalid" });

    const changed = await mockAuth.changePassword(
      mockAuth.getFixturePassword(),
      "NewPassword!23"
    );
    expect(changed).toEqual({ ok: true });
    expect(await mockAuth.verifyCurrentPassword("NewPassword!23")).toBe(true);
    expect(await mockAuth.verifyCurrentPassword(mockAuth.getFixturePassword())).toBe(false);
  });

  it("issues a random OTP, masks the address, verifies, then resets", async () => {
    const sent = await mockAuth.requestOtp();
    expect(sent.ok).toBe(true);
    if (!sent.ok) return;

    expect(sent.inboxCode).toMatch(/^\d{6}$/);
    expect(sent.maskedEmail).toBe("j•••@e••••••.com");

    const wrong = await mockAuth.verifyOtp("000000");
    expect(wrong).toMatchObject({ ok: false, code: "otp_invalid" });

    expect(await mockAuth.verifyOtp(sent.inboxCode)).toEqual({ ok: true });
    expect(await mockAuth.resetPassword("ResetPassword!23")).toEqual({ ok: true });
    expect(await mockAuth.verifyCurrentPassword("ResetPassword!23")).toBe(true);
  });

  it("enforces the 45s resend cooldown", async () => {
    const first = await mockAuth.requestOtp();
    const second = await mockAuth.requestOtp();

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(false);
    if (!second.ok) {
      expect(second.code).toBe("cooldown");
      expect(second.resendInMs).toBeGreaterThan(0);
      expect(second.resendInMs).toBeLessThanOrEqual(45_000);
    }
  });

  it("expires the code after five minutes", async () => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    const sent = await mockAuth.requestOtp();
    if (!sent.ok) throw new Error("OTP request failed");

    clock.mockReturnValue(1_000_000 + 5 * 60 * 1000 + 1);
    expect(await mockAuth.verifyOtp(sent.inboxCode)).toEqual({
      ok: false,
      code: "otp_expired",
    });
  });

  it("counts down five attempts and then refuses the code", async () => {
    const sent = await mockAuth.requestOtp();
    if (!sent.ok) throw new Error("OTP request failed");

    for (let left = 4; left >= 0; left -= 1) {
      expect(await mockAuth.verifyOtp("111111")).toMatchObject({
        ok: false,
        code: "otp_invalid",
        attemptsLeft: left,
      });
    }
    expect(await mockAuth.verifyOtp(sent.inboxCode)).toEqual({
      ok: false,
      code: "otp_attempts",
    });
  });

  it("never resets without an OTP-verified session", async () => {
    expect(await mockAuth.resetPassword("ResetPassword!23")).toEqual({
      ok: false,
      code: "session_invalid",
    });
  });
});
