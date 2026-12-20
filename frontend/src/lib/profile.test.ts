import { describe, expect, it, vi } from "vitest";
import {
  confirmationProblem,
  countdown,
  displayNameProblem,
  emailProblem,
  formatMemberDate,
  isValidEmail,
  isValidUsername,
  isVideoBanner,
  maskEmail,
  newPasswordProblem,
  readBannerFile,
  reviewPassword,
  usernameProblem,
} from "./profile";

describe("profile helpers", () => {
  it("formats created_at without falling back to today", () => {
    expect(formatMemberDate("2024-03-14T09:21:00Z")).toBe("March 14, 2024");
    expect(formatMemberDate("not-a-date")).toBe("Unknown");
  });

  it("masks the address but keeps the first letters and the TLD", () => {
    expect(maskEmail("john@example.com")).toBe("j•••@e••••••.com");
    expect(maskEmail("")).toBe("••••@•••••••");
  });

  it("scores password strength by four rules", () => {
    expect(reviewPassword("").tone).toBe("empty");
    expect(reviewPassword("abc").tone).toBe("weak");
    expect(reviewPassword("abcdefghij").tone).toBe("weak");
    expect(reviewPassword("Abcdefghij").tone).toBe("fair");
    expect(reviewPassword("Abcdefghi1").tone).toBe("good");
    expect(reviewPassword("Abcdefgh1!").tone).toBe("strong");
    expect(reviewPassword("Abcdefgh1!").acceptable).toBe(true);
    expect(reviewPassword("Abcdefghij").acceptable).toBe(false);
  });

  it("reports field problems with the dialog copy", () => {
    expect(displayNameProblem("A")).toBe("Enter at least 2 characters.");
    expect(displayNameProblem("Al")).toBeNull();
    expect(usernameProblem("no spaces!")).toBe(
      "Use 3–24 letters, numbers, dots or underscores."
    );
    expect(usernameProblem("vincent.van_gogh")).toBeNull();
    expect(emailProblem("not-an-email")).toBe("Enter a valid email address.");
    expect(emailProblem("vincent@example.com")).toBeNull();
  });

  it("validates the new password and its confirmation", () => {
    expect(newPasswordProblem("")).toBe("Enter a new password.");
    expect(newPasswordProblem("short")).toBe(
      "Use 10+ characters with upper/lower case, plus a number or symbol."
    );
    expect(newPasswordProblem("NewPassword!23")).toBeNull();
    expect(confirmationProblem("NewPassword!23", "")).toBe("Re-enter the new password.");
    expect(confirmationProblem("NewPassword!23", "OtherPassword!23")).toBe(
      "The passwords do not match."
    );
    expect(confirmationProblem("NewPassword!23", "NewPassword!23")).toBeNull();
  });

  it("accepts simple emails and usernames", () => {
    expect(isValidEmail("vincent@example.com")).toBe(true);
    expect(isValidEmail("vincent@example")).toBe(false);
    expect(isValidUsername("vincent")).toBe(true);
    expect(isValidUsername("vincent.van_gogh")).toBe(true);
    expect(isValidUsername("v!")).toBe(false);
  });

  it("formats the OTP countdowns", () => {
    expect(countdown(0)).toBe("00:00");
    expect(countdown(299_000)).toBe("04:59");
    expect(countdown(300_000)).toBe("05:00");
    expect(countdown(-1)).toBe("00:00");
  });

  it("tells a cover clip from a cover photo by its data URI", () => {
    expect(isVideoBanner("data:video/webm;base64,AA")).toBe(true);
    expect(isVideoBanner("data:image/png;base64,AA")).toBe(false);
    expect(isVideoBanner(null)).toBe(false);
  });

  it("rejects a cover file that is neither an image nor a video", () => {
    const notify = vi.fn();
    const onLoad = vi.fn();
    readBannerFile(new File(["x"], "notes.txt", { type: "text/plain" }), notify, onLoad);
    expect(notify).toHaveBeenCalledWith("Choose an image or video file.");
    expect(onLoad).not.toHaveBeenCalled();
  });
});
