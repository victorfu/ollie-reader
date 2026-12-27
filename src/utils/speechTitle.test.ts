import { expect, it } from "vitest";
import { speechDisplayTitle } from "./speechTitle";

it("uses the title when set, otherwise the version name", () => {
  expect(speechDisplayTitle({ name: "2026 市賽", title: "  Why Is Being Nice So Hard?  " }))
    .toBe("Why Is Being Nice So Hard?");
  expect(speechDisplayTitle({ name: "2026 市賽", title: "   " })).toBe("2026 市賽");
  expect(speechDisplayTitle({ name: "2026 市賽" })).toBe("2026 市賽");
});
