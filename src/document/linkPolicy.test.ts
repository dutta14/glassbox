// Contract: specs/roadmap-architecture/notes-04-ordinary-markdown.md (D5 link policy, criterion 9)
import { describe, expect, it } from "vitest";
import { classifyImage, classifyLink } from "./linkPolicy";

describe("classifyLink", () => {
  it.each([
    [
      "https://example.com/a",
      { kind: "external", href: "https://example.com/a" },
    ],
    ["http://example.com", { kind: "external", href: "http://example.com" }],
    [
      "mailto:me@example.com",
      { kind: "external", href: "mailto:me@example.com" },
    ],
    ["javascript:alert(1)", { kind: "refused" }],
    ["JavaScript:alert(1)", { kind: "refused" }],
    ["data:text/html,<script>", { kind: "refused" }],
    ["file:///etc/passwd", { kind: "refused" }],
    ["vbscript:msgbox", { kind: "refused" }],
    ["../secret.md", { kind: "refused" }],
    ["..%2fsecret.md", { kind: "refused" }],
    ["%252e%252e/secret.md", { kind: "refused" }],
    ["%25252e%25252e%25252fsecret.md", { kind: "refused" }],
    ["/etc/passwd", { kind: "refused" }],
    ["C:\\Windows\\win.ini", { kind: "refused" }],
    ["c:/Windows/win.ini", { kind: "refused" }],
    ["notes\\other.md", { kind: "refused" }],
    ["a%00.md", { kind: "refused" }],
    ["other.md", { kind: "document", path: "other.md" }],
    ["./Other%20Note.md#part", { kind: "document", path: "Other Note.md" }],
    ["picture.pdf", { kind: "unavailable" }],
  ])("%s", (url, expected) => {
    expect(classifyLink(url)).toEqual(expected);
  });
});

describe("classifyImage", () => {
  it.each([
    [
      "https://cdn.example.com/a.png",
      {
        kind: "remote",
        href: "https://cdn.example.com/a.png",
        host: "cdn.example.com",
      },
    ],
    ["images/a.png", { kind: "asset", path: "images/a.png" }],
    ["../a.png", { kind: "refused" }],
    ["%2e%2e/a.png", { kind: "refused" }],
    ["data:image/png;base64,AAAA", { kind: "refused" }],
    ["file:///a.png", { kind: "refused" }],
    ["javascript:alert(1)", { kind: "refused" }],
  ])("%s", (url, expected) => {
    expect(classifyImage(url)).toEqual(expected);
  });
});
