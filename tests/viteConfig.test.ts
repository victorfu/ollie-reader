// @vitest-environment node
import { describe, expect, it } from "vitest";
import config from "../vite.config";

describe("vite dependency scan", () => {
  it("only scans the web app entries, not HTML pages of sibling packages", () => {
    // Without explicit entries Vite scans every HTML file in the repo and can
    // pre-bundle react-dom from extension/node_modules next to the root React.
    expect(config.optimizeDeps?.entries).toEqual(["index.html", "ms-auth.html"]);
  });
});
