import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openProfile } from "../../app/actions";
import { getState, resetStore, setState } from "../../app/store";
import { mockAuth } from "../../lib/mockAuth";
import { Header } from "../shell/Header";
import { ProfileView } from "./ProfileView";

beforeEach(() => {
  resetStore();
  // The page under the profile: these cases assert a round-trip to the grid.
  setState((state) => ({ ...state, view: "browse" }));
  mockAuth.reset();
  vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function openEditor() {
  fireEvent.click(screen.getByRole("button", { name: /edit profile/i }));
}

/** The header owns profile mode's Back/Edit actions, so render the shell too. */
function renderProfile() {
  return render(
    <>
      <Header domain="movie" />
      <ProfileView hidden={false} />
    </>
  );
}

function fillChangePassword(current: string, next: string, confirm = next) {
  fireEvent.change(screen.getByLabelText("Current password"), {
    target: { value: current },
  });
  fireEvent.change(screen.getByLabelText("New password"), {
    target: { value: next },
  });
  fireEvent.change(screen.getByLabelText("Confirm new password"), {
    target: { value: confirm },
  });
}

describe("ProfileView", () => {
  it("paints the identity and the universe numbers from the sketch", () => {
    openProfile();
    renderProfile();

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("John");
    expect(screen.getByText("Member since March 14, 2024")).toBeTruthy();
    expect(screen.getByText("My Entertainment Universe")).toBeTruthy();
    expect(screen.getByText("230")).toBeTruthy();
    expect(screen.getByText("12")).toBeTruthy();
    expect(screen.getByText("1,034")).toBeTruthy();
  });

  it("paints the themed cover band until a banner is chosen", () => {
    openProfile();
    const { container } = render(<ProfileView hidden={false} />);

    expect(container.querySelector(".profile-cover-band")).not.toBeNull();
    expect(container.querySelector("#profileCoverImg")).toBeNull();
  });

  it("shows the chosen banner photo in place of the themed band", () => {
    openProfile();
    setState((state) => ({
      ...state,
      profile: { ...state.profile, banner: "data:image/png;base64,AAAA" },
    }));
    const { container } = render(<ProfileView hidden={false} />);

    const cover = container.querySelector<HTMLImageElement>("#profileCoverImg");
    expect(cover?.getAttribute("src")).toBe("data:image/png;base64,AAAA");
    expect(container.querySelector(".profile-cover-band")).toBeNull();
    expect(container.querySelector(".profile-cover-blur")).not.toBeNull();
    expect(container.querySelector(".profile-hero.has-cover")).not.toBeNull();
  });

  it("paints the page ambient layer from a decoded banner tone", async () => {
    const rgba = new Uint8ClampedArray(48 * 27 * 4);
    for (let i = 0; i < rgba.length; i += 4) {
      rgba[i] = 24;
      rgba[i + 1] = 96;
      rgba[i + 2] = 224;
      rgba[i + 3] = 255;
    }
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      drawImage: vi.fn(),
      getImageData: () => ({ data: rgba }),
    } as never);
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue(
      "data:image/jpeg;base64,WASH"
    );
    class FakeImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      decoding = "";
      naturalWidth = 1600;
      naturalHeight = 900;
      set src(_value: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
    vi.stubGlobal("Image", FakeImage);

    openProfile();
    setState((state) => ({
      ...state,
      profile: { ...state.profile, banner: "data:image/png;base64,AAAA" },
    }));
    const { container } = render(<ProfileView hidden={false} />);

    await waitFor(() =>
      expect(container.querySelector(".profile-ambient-layer")).not.toBeNull()
    );
    const layer = container.querySelector<HTMLElement>(".profile-ambient-layer");
    expect(layer!.style.getPropertyValue("--profile-ambient-deep")).toMatch(/^#[0-9a-f]{6}$/);
    expect(
      container.querySelector<HTMLElement>(".profile-ambient-wash")?.style.backgroundImage
    ).toContain("data:image/jpeg;base64,WASH");
    const view = container.querySelector<HTMLElement>("#profileView");
    expect(view!.style.getPropertyValue("--profile-ambient-border")).toContain("rgba(");
  });

  it("falls back to the theme backdrop when the banner cannot be sampled", () => {
    openProfile();
    setState((state) => ({
      ...state,
      profile: { ...state.profile, banner: "data:image/png;base64,AAAA" },
    }));
    const { container } = render(<ProfileView hidden={false} />);

    expect(container.querySelector(".profile-cover-blur")).not.toBeNull();
    expect(container.querySelector(".profile-ambient")).toBeNull();
  });

  it("shows a chosen banner clip as a muted loop without controls", () => {
    openProfile();
    setState((state) => ({
      ...state,
      profile: { ...state.profile, banner: "data:video/webm;base64,AAAA" },
    }));
    const { container } = render(<ProfileView hidden={false} />);

    const cover = container.querySelector<HTMLVideoElement>("#profileCoverVideo");
    expect(cover?.getAttribute("src")).toBe("data:video/webm;base64,AAAA");
    expect(cover?.muted).toBe(true);
    expect(cover?.loop).toBe(true);
    expect(cover?.autoplay).toBe(true);
    expect(cover?.controls).toBe(false);
    expect(cover?.hasAttribute("playsinline")).toBe(true);
    expect(container.querySelector("#profileCoverImg")).toBeNull();
    expect(container.querySelector(".profile-cover-blur")).not.toBeNull();
  });

  it("holds the banner clip still under reduced motion", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("prefers-reduced-motion"),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    openProfile();
    setState((state) => ({
      ...state,
      profile: { ...state.profile, banner: "data:video/webm;base64,AAAA" },
    }));
    const { container } = render(<ProfileView hidden={false} />);

    const cover = container.querySelector<HTMLVideoElement>("#profileCoverVideo");
    expect(cover?.autoplay).toBe(false);
    expect(cover?.hasAttribute("autoplay")).toBe(false);
  });

  it("shows four collection tiles with disabled preview links", () => {
    openProfile();
    const { container } = render(<ProfileView hidden={false} />);

    expect(container.querySelectorAll(".profile-collection")).toHaveLength(4);
    expect(screen.getByText("Movies Collection")).toBeTruthy();
    expect(screen.getByText("Music Collection")).toBeTruthy();
    expect(screen.getByText("TV Shows Collection")).toBeTruthy();
    expect(screen.getByText("Books Collection")).toBeTruthy();
    expect(screen.getByText("112 items")).toBeTruthy();

    const links = screen.getAllByRole("button", { name: /view collection/i });
    expect(links).toHaveLength(4);
    expect(links.every((link) => (link as HTMLButtonElement).disabled)).toBe(true);
  });

  it("opens the Edit Profile dialog prefilled with the personal information", () => {
    openProfile();
    renderProfile();
    openEditor();

    expect(screen.getByRole("dialog", { name: "Edit Profile" })).toBeTruthy();
    expect((screen.getByLabelText("Display name") as HTMLInputElement).value).toBe("John");
    expect((screen.getByLabelText("Username") as HTMLInputElement).value).toBe("john");
    expect(
      (screen.getByLabelText("Email address") as HTMLInputElement).value
    ).toBe("john@example.com");
    expect(screen.getByText("Read-only")).toBeTruthy();
    expect(screen.getByText("March 14, 2024")).toBeTruthy();
    expect(screen.getByText("Active")).toBeTruthy();
    expect(screen.getByLabelText("Password is set")).toBeTruthy();
    expect(document.body.classList.contains("modal-open")).toBe(true);
  });

  it("saves the trimmed identity and closes the dialog", () => {
    openProfile();
    renderProfile();
    openEditor();

    fireEvent.change(screen.getByLabelText("Display name"), {
      target: { value: "  Vincent  " },
    });
    fireEvent.change(screen.getByLabelText("Username"), {
      target: { value: "vincent" },
    });
    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "vincent@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));

    expect(getState().profile).toMatchObject({
      name: "Vincent",
      username: "vincent",
      email: "vincent@example.com",
      editing: false,
    });
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Vincent");
    expect(screen.getByText("Member since March 14, 2024")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText("Profile updated in this session.")).toBeTruthy();
    expect(document.body.classList.contains("modal-open")).toBe(false);
  });

  it("previews a chosen banner clip in the editor", () => {
    openProfile();
    setState((state) => ({
      ...state,
      profile: { ...state.profile, banner: "data:video/webm;base64,AAAA" },
    }));
    renderProfile();
    openEditor();

    const input = document.getElementById("bannerInput") as HTMLInputElement;
    expect(input.accept).toContain("video/*");
    expect(document.getElementById("editBannerVideo")?.getAttribute("src")).toBe(
      "data:video/webm;base64,AAAA"
    );
    expect(document.getElementById("editBannerImg")).toBeNull();
  });

  it("removes the banner from the editor and falls back to the band", () => {
    openProfile();
    setState((state) => ({
      ...state,
      profile: { ...state.profile, banner: "data:image/png;base64,AAAA" },
    }));
    renderProfile();
    openEditor();

    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));

    expect(getState().profile.banner).toBeNull();
    expect(document.querySelector("#profileCoverImg")).toBeNull();
    expect(document.querySelector(".profile-cover-band")).not.toBeNull();
  });

  it("reports field problems and keeps the stored identity", () => {
    openProfile();
    renderProfile();
    openEditor();

    fireEvent.change(screen.getByLabelText("Display name"), {
      target: { value: "A" },
    });
    fireEvent.change(screen.getByLabelText("Username"), {
      target: { value: "no spaces!" },
    });
    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "not-an-email" },
    });
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));

    expect(screen.getByText("Enter at least 2 characters.")).toBeTruthy();
    expect(screen.getByText("Use 3–24 letters, numbers, dots or underscores.")).toBeTruthy();
    expect(screen.getByText("Enter a valid email address.")).toBeTruthy();
    expect(screen.getByRole("dialog", { name: "Edit Profile" })).toBeTruthy();
    expect(getState().profile.name).toBe("John");
    expect(getState().profile.editing).toBe(true);
  });

  it("cancels an edit and keeps the stored identity", () => {
    openProfile();
    renderProfile();
    openEditor();

    fireEvent.change(screen.getByLabelText("Display name"), {
      target: { value: "Vincent" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("John");
    expect(getState().profile.name).toBe("John");
  });

  it("stacks Change Password over the still-open editor", () => {
    openProfile();
    renderProfile();
    openEditor();

    fireEvent.click(screen.getByRole("button", { name: "Change password" }));

    expect(screen.getByRole("dialog", { name: "Change password" })).toBeTruthy();
    expect(screen.getByRole("dialog", { name: "Edit Profile" })).toBeTruthy();
    expect(screen.getByRole("dialog", { name: "Edit Profile" }).className).toContain(
      "pm-dialog-behind"
    );
    expect(screen.getByText("Mock auth")).toBeTruthy();
    expect(screen.getByText("Mock inbox:")).toBeTruthy();
  });

  it("changes the password after verifying the current one", async () => {
    const change = vi
      .spyOn(mockAuth, "changePassword")
      .mockResolvedValue({ ok: true });
    openProfile();
    renderProfile();
    openEditor();
    fireEvent.click(screen.getByRole("button", { name: "Change password" }));

    fillChangePassword("Vangogh!Starry24", "NewPassword!23");
    fireEvent.click(screen.getByRole("button", { name: /save new password/i }));

    expect(await screen.findByRole("heading", { name: "Password updated" })).toBeTruthy();
    expect(change).toHaveBeenCalledWith("Vangogh!Starry24", "NewPassword!23");

    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("dialog", { name: "Change password" })).toBeNull();
    expect(screen.getByRole("dialog", { name: "Edit Profile" })).toBeTruthy();
  });

  it("rejects a wrong current password", async () => {
    vi.spyOn(mockAuth, "changePassword").mockResolvedValue({
      ok: false,
      code: "current_password_invalid",
    });
    openProfile();
    renderProfile();
    openEditor();
    fireEvent.click(screen.getByRole("button", { name: "Change password" }));

    fillChangePassword("wrong-password", "NewPassword!23");
    fireEvent.click(screen.getByRole("button", { name: /save new password/i }));

    expect(
      await screen.findByText("That current password is not correct.")
    ).toBeTruthy();
    expect(screen.getByText("The mock backend rejected the current password.")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Password updated" })).toBeNull();
  });

  it("validates the new password and its confirmation before calling auth", () => {
    const change = vi.spyOn(mockAuth, "changePassword");
    openProfile();
    renderProfile();
    openEditor();
    fireEvent.click(screen.getByRole("button", { name: "Change password" }));

    fillChangePassword("Vangogh!Starry24", "short", "different");
    fireEvent.click(screen.getByRole("button", { name: /save new password/i }));

    expect(
      screen.getByText("Use 10+ characters with upper/lower case, plus a number or symbol.")
    ).toBeTruthy();
    expect(screen.getByText("The passwords do not match.")).toBeTruthy();
    expect(change).not.toHaveBeenCalled();
  });

  it("runs the OTP reset flow through the labelled demo inbox", async () => {
    const request = vi.spyOn(mockAuth, "requestOtp").mockResolvedValue({
      ok: true,
      maskedEmail: "j•••@e••••••.com",
      expiresAt: Date.now() + 5 * 60 * 1000,
      resendAt: Date.now() + 45 * 1000,
      inboxCode: "123456",
    });
    const verify = vi.spyOn(mockAuth, "verifyOtp").mockResolvedValue({ ok: true });
    const reset = vi.spyOn(mockAuth, "resetPassword").mockResolvedValue({ ok: true });

    openProfile();
    renderProfile();
    openEditor();
    fireEvent.click(screen.getByRole("button", { name: "Change password" }));
    fireEvent.click(screen.getByRole("button", { name: "Forgot current password?" }));

    expect(await screen.findByText("Email verification")).toBeTruthy();
    expect(request).toHaveBeenCalled();
    expect(screen.getByText("j•••@e••••••.com")).toBeTruthy();
    expect(screen.getByText("123456")).toBeTruthy();
    expect(screen.getByText(/Resend in \d+s/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText("One-time code"), {
      target: { value: "123456" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Verify code" }));

    expect(await screen.findByText("Email verified")).toBeTruthy();
    expect(verify).toHaveBeenCalledWith("123456");

    fireEvent.change(screen.getByLabelText("New password"), {
      target: { value: "ResetPassword!23" },
    });
    fireEvent.change(screen.getByLabelText("Confirm new password"), {
      target: { value: "ResetPassword!23" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Reset password" }));

    expect(await screen.findByRole("heading", { name: "Password updated" })).toBeTruthy();
    expect(reset).toHaveBeenCalledWith("ResetPassword!23");
  });

  it("shows the remaining OTP attempts when the code is wrong", async () => {
    vi.spyOn(mockAuth, "requestOtp").mockResolvedValue({
      ok: true,
      maskedEmail: "j•••@e••••••.com",
      expiresAt: Date.now() + 5 * 60 * 1000,
      resendAt: Date.now() + 45 * 1000,
      inboxCode: "123456",
    });
    vi.spyOn(mockAuth, "verifyOtp").mockResolvedValue({
      ok: false,
      code: "otp_invalid",
      attemptsLeft: 4,
    });

    openProfile();
    renderProfile();
    openEditor();
    fireEvent.click(screen.getByRole("button", { name: "Change password" }));
    fireEvent.click(screen.getByRole("button", { name: "Forgot current password?" }));
    await screen.findByText("Email verification");

    fireEvent.change(screen.getByLabelText("One-time code"), {
      target: { value: "000000" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Verify code" }));

    expect(await screen.findByText("That code is not right. 4 attempts left.")).toBeTruthy();
    expect(screen.queryByText("Email verified")).toBeNull();
  });

  it("swaps the search bar for Back and Edit Profile in the header", () => {
    const { container } = renderProfile();
    const header = () => container.querySelector(".app-header") as HTMLElement;

    expect(header().classList.contains("profile-mode")).toBe(false);
    // Back stays mounted like the search bar; profile-mode is what shows it.
    expect(container.querySelector("#profileBack")?.closest(".app-header")).toBe(header());

    fireEvent.click(screen.getByRole("button", { name: "Profile" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /profile/i }));

    expect(header().classList.contains("profile-mode")).toBe(true);
    const back = screen.getByRole("button", { name: /back/i });
    const edit = screen.getByRole("button", { name: /edit profile/i });
    expect(back.closest(".app-header")).toBe(header());
    expect(edit.closest(".app-header")).toBe(header());
    expect(header().querySelector(".search-bar")).toBeTruthy();
    expect(container.querySelector("#profileView #editProfile")).toBeNull();

    fireEvent.click(back);

    expect(header().classList.contains("profile-mode")).toBe(false);
    expect(getState().view).toBe("browse");
    expect(container.querySelector("#editProfile")?.closest(".app-header")).toBe(header());
  });

  it("closes back to the view it covered", () => {
    openProfile();
    renderProfile();

    fireEvent.click(screen.getByRole("button", { name: /back/i }));
    expect(getState().view).toBe("browse");
  });

  it("stays in the DOM but hidden when another view is showing", () => {
    openProfile();
    const { container } = render(<ProfileView hidden />);

    expect(container.querySelector("#profileView")?.classList.contains("hidden")).toBe(
      true
    );
    expect(screen.getByText("Movies Collection")).toBeTruthy();
  });
});
