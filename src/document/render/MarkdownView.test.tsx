// Contract: specs/roadmap-architecture/notes-04-ordinary-markdown.md (D5, Validation: Renderer, Verse)
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  act,
  render,
  renderHook,
  screen,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import MarkdownView from "./MarkdownView";
import { DocumentBody } from "../../components/DocumentBody";
import { useNoteReading } from "../../hooks/useNoteReading";
import { DocumentLinksContext } from "../links";
import { LINK_UNAVAILABLE, LINK_UNSUPPORTED } from "../linkPolicy";
import type { MarkdownViewProps } from "./MarkdownView";

const show = (body: string, props: Partial<MarkdownViewProps> = {}) =>
  render(
    <MemoryRouter>
      <MarkdownView body={body} {...props} />
    </MemoryRouter>,
  );

afterEach(() => vi.restoreAllMocks());

describe("the CommonMark and GFM sample set (criterion 5)", () => {
  it("renders headings below the page title", () => {
    show("# One\n\n## Two\n\n###### Six", { headingOffset: 2 });
    expect(
      screen.getByRole("heading", { level: 3, name: "One" }),
    ).toBeVisible();
    expect(
      screen.getByRole("heading", { level: 4, name: "Two" }),
    ).toBeVisible();
    // Never deeper than h6.
    expect(
      screen.getByRole("heading", { level: 6, name: "Six" }),
    ).toBeVisible();
  });

  it("renders bullet and ordered lists", () => {
    show("- apple\n- pear\n\n3. three\n4. four");
    const lists = screen.getAllByRole("list");
    expect(within(lists[0]).getAllByRole("listitem")).toHaveLength(2);
    expect(lists[1].tagName).toBe("OL");
    expect(lists[1]).toHaveAttribute("start", "3");
  });

  it("keeps fenced code as written and runs nothing in it", () => {
    const { container } = show("```js\nconst a = 1;\n  indented();\n```");
    const pre = container.querySelector("pre.md-code");
    expect(pre?.textContent).toBe("const a = 1;\n  indented();");
  });

  it("renders blockquotes, emphasis, strong, inline code and strikethrough", () => {
    const { container } = show("> *soft* **loud** `tick` ~~gone~~");
    const quote = container.querySelector("blockquote");
    expect(quote?.querySelector("em")).toHaveTextContent("soft");
    expect(quote?.querySelector("strong")).toHaveTextContent("loud");
    expect(quote?.querySelector("code")).toHaveTextContent("tick");
    expect(quote?.querySelector("del")).toHaveTextContent("gone");
  });

  it("opens external links and autolinks in a new tab without a referrer", () => {
    show("[site](https://example.com) and https://auto.example.org");
    for (const name of ["site", "https://auto.example.org"]) {
      const link = screen.getByRole("link", { name });
      expect(link).toHaveAttribute("target", "_blank");
      expect(link).toHaveAttribute("rel", "noopener noreferrer");
    }
  });

  it("resolves reference links through their definitions", () => {
    show("See [the site][ref].\n\n[ref]: https://example.com/ref");
    expect(screen.getByRole("link", { name: "the site" })).toHaveAttribute(
      "href",
      "https://example.com/ref",
    );
  });

  it("renders a table in a scrollable, labelled region", () => {
    show("| Name | Count |\n| --- | ---: |\n| oak | 3 |");
    const region = screen.getByRole("region", { name: "Table" });
    expect(region).toHaveAttribute("tabindex", "0");
    expect(
      within(region).getByRole("columnheader", { name: "Name" }),
    ).toBeVisible();
    expect(within(region).getByRole("cell", { name: "3" })).toBeVisible();
  });

  it("renders task list items as disabled checkboxes", () => {
    show("- [x] done\n- [ ] not yet");
    const boxes = screen.getAllByRole("checkbox");
    expect(boxes).toHaveLength(2);
    expect(boxes[0]).toBeChecked();
    expect(boxes[0]).toBeDisabled();
    expect(boxes[1]).not.toBeChecked();
  });

  it("draws a thematic break as the numbered section break", () => {
    const { container } = show("First part\n\n***\n\nSecond part");
    expect(container.querySelector(".editor__break")).not.toBeNull();
    expect(screen.getByText("Second part")).toBeVisible();
  });

  it("keeps footnote syntax as text rather than dropping it", () => {
    show("A claim[^1].\n\n[^1]: The source.");
    expect(screen.getByText("A claim[^1].")).toBeVisible();
    expect(screen.getByText("[^1]: The source.")).toBeVisible();
  });

  it("leaves out the H1 the title was taken from, and only that one", () => {
    show("# Title\n\nBody\n\n# Later", { omitFirstHeading: true });
    expect(screen.queryByRole("heading", { name: "Title" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Later" })).toBeVisible();
  });

  it("marks search hits inside the text", () => {
    const { container } = show("A quiet *river* bend", { query: "river" });
    expect(container.querySelector("mark")).toHaveTextContent("river");
  });
});

describe("raw HTML stays literal (criterion 8)", () => {
  const hostile = [
    "<script>alert(1)</script>",
    '<img src="x" onerror="alert(1)">',
    '<iframe src="https://evil.example"></iframe>',
    'Inline <a href="javascript:alert(1)">click</a> here',
  ].join("\n\n");

  it("creates no script, image, frame or javascript link", () => {
    const { container } = show(hostile);
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("iframe")).toBeNull();
    expect(container.querySelector('a[href^="javascript"]')).toBeNull();
    expect(container.querySelector("[onerror]")).toBeNull();
  });

  it("shows the HTML as the text it is", () => {
    const { container } = show(hostile);
    const literal = [...container.querySelectorAll("code.md-literal-html")].map(
      (el) => el.textContent,
    );
    expect(literal.join(" ")).toContain("<script>");
    expect(literal.join(" ")).toContain("onerror");
    expect(literal.join(" ")).toContain("<iframe");
  });

  it("turns unsafe link targets into inert text with a reason", () => {
    show(
      "[bad](javascript:alert(1)) [up](../../etc/passwd) [file](report.pdf)",
    );
    expect(screen.queryAllByRole("link")).toHaveLength(0);
    expect(screen.getByText("bad")).toHaveAttribute("title", LINK_UNSUPPORTED);
    expect(screen.getByText("up")).toHaveAttribute("title", LINK_UNSUPPORTED);
    expect(screen.getByText("file")).toHaveAttribute("title", LINK_UNAVAILABLE);
  });

  it("links a relative .md target to the loaded document it names", () => {
    render(
      <MemoryRouter>
        <MarkdownView
          body="[next](Other%20Note.md)"
          resolveDocument={(path) =>
            path === "Other Note.md" ? "doc-7" : null
          }
        />
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: "next" })).toHaveAttribute(
      "href",
      "/note/doc-7",
    );
  });
});

describe("remote images (criterion 9)", () => {
  it("make no request until Load image is pressed", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const imageSpy = vi.spyOn(window, "Image");
    const user = userEvent.setup();

    const { container } = show(
      "![A heron](https://images.example.net/heron.jpg)",
    );

    expect(container.querySelector('img[src^="http"]')).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(imageSpy).not.toHaveBeenCalled();
    const placeholder = screen.getByRole("group", {
      name: "Image from images.example.net",
    });
    expect(placeholder).toHaveTextContent("A heron");

    await user.click(
      within(placeholder).getByRole("button", { name: "Load image" }),
    );

    expect(container.querySelector("img")).toHaveAttribute(
      "src",
      "https://images.example.net/heron.jpg",
    );
    vi.unstubAllGlobals();
  });

  it("shows an image with another scheme as its alt text", () => {
    const { container } = show("![tiny](data:image/png;base64,AAAA)");
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText("tiny")).toBeVisible();
  });
});

describe("verse keeps the literal view (criterion 7)", () => {
  it("does not render a verse note as Markdown", () => {
    const body = "  indented line\n# not a heading\n- not a list";
    const { result } = renderHook(() =>
      useNoteReading({ body, format: "verse" }),
    );
    const { container } = render(
      <DocumentLinksContext.Provider value={() => null}>
        <DocumentBody reading={result.current} />
      </DocumentLinksContext.Provider>,
    );
    expect(container.querySelector("[data-markdown]")).toBeNull();
    expect(screen.queryByRole("heading")).toBeNull();
    expect(screen.queryByRole("list")).toBeNull();
    expect(container.textContent).toContain("  indented line\n# not a heading");
  });

  it("renders a prose note as Markdown once the renderer loads", async () => {
    const { result } = renderHook(() =>
      useNoteReading({ body: "- one\n- two", format: undefined }),
    );
    render(
      <MemoryRouter>
        <DocumentBody reading={result.current} />
      </MemoryRouter>,
    );
    expect(await screen.findByRole("list")).toBeVisible();
  });
});

describe("the feed parses only what the reader can reach", () => {
  const original = window.IntersectionObserver;
  let near: (() => void)[] = [];

  afterEach(() => {
    window.IntersectionObserver = original;
    near = [];
  });

  const watchViewport = () => {
    class FakeIO {
      private cb: IntersectionObserverCallback;
      constructor(cb: IntersectionObserverCallback) {
        this.cb = cb;
      }
      observe(target: Element) {
        near.push(() =>
          this.cb(
            [{ isIntersecting: true, target } as IntersectionObserverEntry],
            this as unknown as IntersectionObserver,
          ),
        );
      }
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return [];
      }
    }
    window.IntersectionObserver =
      FakeIO as unknown as typeof IntersectionObserver;
  };

  it("shows the placeholder, not Markdown, until the body nears the viewport", () => {
    watchViewport();
    const { container } = render(
      <div>
        <MarkdownView body="- one\n- two" placeholder={<p>literal</p>} />
      </div>,
    );
    expect(screen.getByText("literal")).toBeVisible();
    expect(container.querySelector("[data-markdown]")).toBeNull();

    act(() => near.forEach((cross) => cross()));
    expect(screen.getByRole("list")).toBeVisible();
    expect(screen.queryByText("literal")).toBeNull();
  });

  it("renders at once when there is no placeholder", () => {
    watchViewport();
    show("- one\n- two");
    expect(screen.getByRole("list")).toBeVisible();
  });
});
