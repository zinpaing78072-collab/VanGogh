import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetSearches } from "../../app/actions";
import { resetStore } from "../../app/store";
import { Header } from "./Header";

beforeEach(() => resetStore());
afterEach(cleanup);

describe("Header search box", () => {
  it("empties when the sidebar reset drops the stored queries", () => {
    const { container } = render(<Header domain="movie" />);
    const input = container.querySelector<HTMLInputElement>("#searchInput");
    if (!input) throw new Error("no search input");
    // Typed but never submitted: the store query is still empty, so only the
    // reset counter can clear the uncontrolled field.
    input.value = "dune";

    act(() => resetSearches());

    expect(input.value).toBe("");
  });
});
