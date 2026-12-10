import { describe, expect, it } from "@jest/globals";
import { pageWindow } from "./pagination";

describe("pageWindow", () => {
  it("returns nothing when there are no pages and one page when there is one", () => {
    expect(pageWindow(1, 0)).toEqual([]);
    expect(pageWindow(1, 1)).toEqual([1]);
  });

  it("lists every page when there are few", () => {
    expect(pageWindow(1, 2)).toEqual([1, 2]);
    expect(pageWindow(3, 5)).toEqual([1, 2, 3, 4, 5]);
    expect(pageWindow(4, 7)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("collapses the far end behind an ellipsis on the first page", () => {
    expect(pageWindow(1, 40)).toEqual([1, 2, 3, "ellipsis", 40]);
    expect(pageWindow(2, 40)).toEqual([1, 2, 3, 4, "ellipsis", 40]);
  });

  it("shows ellipses on both sides in the middle", () => {
    expect(pageWindow(6, 40)).toEqual([1, "ellipsis", 4, 5, 6, 7, 8, "ellipsis", 40]);
  });

  it("collapses the near end behind an ellipsis on the last page", () => {
    expect(pageWindow(40, 40)).toEqual([1, "ellipsis", 38, 39, 40]);
    expect(pageWindow(39, 40)).toEqual([1, "ellipsis", 37, 38, 39, 40]);
  });

  it("fills a one-page gap with the page number instead of an ellipsis", () => {
    expect(pageWindow(5, 10)).toEqual([1, 2, 3, 4, 5, 6, 7, "ellipsis", 10]);
    expect(pageWindow(4, 10)).toEqual([1, 2, 3, 4, 5, 6, "ellipsis", 10]);
    expect(pageWindow(7, 10)).toEqual([1, "ellipsis", 5, 6, 7, 8, 9, 10]);
  });

  it("clamps a current page outside the range", () => {
    expect(pageWindow(999, 3)).toEqual([1, 2, 3]);
    expect(pageWindow(0, 3)).toEqual([1, 2, 3]);
  });

  it("honours a custom sibling count", () => {
    expect(pageWindow(6, 40, 1)).toEqual([1, "ellipsis", 5, 6, 7, "ellipsis", 40]);
  });
});
