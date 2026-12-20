// Contract: specs/roadmap-architecture/notes-04-ordinary-markdown.md (D5, images)
//
// A web address in a note's leading image, sorted by the link policy. Loaded
// with React.lazy from NoteImage, so the policy and the load-on-request
// placeholder stay out of the initial route until a note has such an image.

import { classifyImage } from "../document/linkPolicy";
import { RemoteImage } from "./RemoteImage";

interface RemoteNoteImageProps {
  src: string;
  alt: string;
  inline?: boolean;
}

const RemoteNoteImage = ({ src, alt, inline }: RemoteNoteImageProps) => {
  const remote = classifyImage(src);
  if (remote.kind === "remote")
    return (
      <RemoteImage
        src={remote.href}
        host={remote.host}
        alt={alt}
        inline={inline}
      />
    );
  const Block = inline ? "span" : "p";
  return <Block className="note-image__missing">{alt}</Block>;
};

export default RemoteNoteImage;
