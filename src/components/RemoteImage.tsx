// Contract: specs/roadmap-architecture/notes-04-ordinary-markdown.md (D5, images)
import { useEffect, useRef, useState } from "react";
import "../styles/NoteImage.css";
import "../styles/RemoteImage.css";

interface RemoteImageProps {
  src: string;
  host: string;
  alt: string;
  /** Inside a line of text, so only phrasing elements may be used. */
  inline?: boolean;
}

/* Addresses the reader chose to load, remembered until the tab closes so the
   same picture is not asked about again on every note that shows it. */
const loaded = new Set<string>();

/**
 * A picture on someone else's server. Opening a note never contacts that
 * server: the reader sees what the picture is and where it lives, and the
 * request is made only when they press the button.
 */
export const RemoteImage = ({
  src,
  host,
  alt,
  inline = false,
}: RemoteImageProps) => {
  const [shown, setShown] = useState(() => loaded.has(src));
  const [asked, setAsked] = useState(false);
  const imgRef = useRef<HTMLImageElement>(null);
  const Wrap = inline ? "span" : "div";

  /* The button goes away when pressed, so focus moves to what replaced it
     rather than falling back to the top of the page. */
  useEffect(() => {
    if (asked) imgRef.current?.focus();
  }, [asked]);

  if (shown)
    return (
      <img
        ref={imgRef}
        tabIndex={asked ? -1 : undefined}
        className={`note-image${inline ? " note-image--inline" : ""}`}
        src={src}
        alt={alt}
        decoding="async"
        referrerPolicy="no-referrer"
      />
    );

  return (
    <Wrap
      className={`remote-image${inline ? " remote-image--inline" : ""}`}
      role="group"
      aria-label={`Image from ${host}`}
    >
      <span className="remote-image__alt">{alt || "Untitled image"}</span>
      <span className="remote-image__host">{host}</span>
      <button
        type="button"
        className="remote-image__load"
        onClick={() => {
          loaded.add(src);
          setShown(true);
          setAsked(true);
        }}
      >
        Load image
      </button>
    </Wrap>
  );
};
