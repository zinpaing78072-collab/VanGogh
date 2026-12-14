import { beforeEach, describe, expect, it } from "vitest";
import {
  enterHiatus,
  exitHiatus,
  hiatusActiveFor,
  hiatusSnapshot,
  noteRunningGame,
  reloadHiatusForTest,
  resetHiatusForTest,
  setHiatusEnabled,
  setHiatusKeepMusic,
  showVanGogh,
} from "./hiatus";

beforeEach(() => {
  resetHiatusForTest();
});

describe("hiatus mode", () => {
  it("starts armed and pauses music", () => {
    expect(hiatusSnapshot()).toMatchObject({
      enabled: true,
      keepMusic: false,
      suspendedFor: null,
    });
  });

  it("needs a live game before it hides anything", () => {
    expect(hiatusActiveFor(hiatusSnapshot(), null)).toBe(false);
    expect(hiatusActiveFor(hiatusSnapshot(), "thegamesdb:1024")).toBe(true);
  });

  it("is disarmed by its switch without forgetting the running row", () => {
    setHiatusEnabled(false);
    expect(hiatusActiveFor(hiatusSnapshot(), "thegamesdb:1024")).toBe(false);

    setHiatusEnabled(true);
    expect(hiatusActiveFor(hiatusSnapshot(), "thegamesdb:1024")).toBe(true);
  });

  it("shows Van Gogh for the current game only", () => {
    showVanGogh("a");
    expect(hiatusActiveFor(hiatusSnapshot(), "a")).toBe(false);
    expect(hiatusActiveFor(hiatusSnapshot(), "b")).toBe(true);
  });

  it("keeps the gesture while that game keeps running", () => {
    showVanGogh("a");
    noteRunningGame("a");
    expect(hiatusActiveFor(hiatusSnapshot(), "a")).toBe(false);
  });

  it("re-arms when the game stops or another one starts", () => {
    showVanGogh("a");
    noteRunningGame(null);
    expect(hiatusActiveFor(hiatusSnapshot(), "a")).toBe(true);

    showVanGogh("a");
    noteRunningGame("b");
    expect(hiatusActiveFor(hiatusSnapshot(), "b")).toBe(true);
  });

  it("parks the app by hand with no game running", () => {
    expect(hiatusActiveFor(hiatusSnapshot(), null)).toBe(false);
    enterHiatus();
    expect(hiatusActiveFor(hiatusSnapshot(), null)).toBe(true);
    exitHiatus();
    expect(hiatusActiveFor(hiatusSnapshot(), null)).toBe(false);
  });

  it("keeps manual hiatus even when the automatic switch is off", () => {
    setHiatusEnabled(false);
    enterHiatus();
    expect(hiatusActiveFor(hiatusSnapshot(), null)).toBe(true);
  });

  it("Show Van Gogh lifts manual hiatus as well", () => {
    enterHiatus();
    showVanGogh("a");
    expect(hiatusActiveFor(hiatusSnapshot(), null)).toBe(false);
  });

  it("never stores the manual gesture", () => {
    enterHiatus();
    setHiatusKeepMusic(true);

    const stored = JSON.parse(window.localStorage.getItem("vangogh.hiatus") ?? "{}") as {
      manual?: boolean;
    };
    expect(stored.manual).toBeUndefined();
  });

  it("writes only the two switches to storage", () => {
    setHiatusKeepMusic(true);
    showVanGogh("a");

    const stored = JSON.parse(window.localStorage.getItem("vangogh.hiatus") ?? "{}") as {
      enabled?: boolean;
      keepMusic?: boolean;
      suspendedFor?: string;
    };
    expect(stored).toEqual({ enabled: true, keepMusic: true });
  });

  it("keeps the defaults on a broken storage entry", () => {
    window.localStorage.setItem("vangogh.hiatus", "{not json");
    reloadHiatusForTest();
    expect(hiatusSnapshot()).toMatchObject({ enabled: true, keepMusic: false });
  });

  it("restores what the switches wrote", () => {
    setHiatusEnabled(false);
    setHiatusKeepMusic(true);
    reloadHiatusForTest();
    expect(hiatusSnapshot()).toMatchObject({ enabled: false, keepMusic: true });
  });
});
