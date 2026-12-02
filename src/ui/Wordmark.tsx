import { Highlight } from "./Highlight";

interface Props {
  className?: string;
  /** Play the marker stroke once (landing page). Static everywhere else. */
  draw?: boolean;
}

/** The logo: the name, highlighted. */
export function Wordmark({ className = "", draw = false }: Props) {
  return (
    <span
      className={`inline-block text-title font-bold text-ink ${className}`}
      aria-label="Lumi AI"
    >
      {/* The logo is not a control: its stroke stays the colour it is when
          the link around it is hovered. */}
      <Highlight draw={draw} delay={draw ? 200 : 0} className="hl-still">
        Lumi
      </Highlight>{" "}
      AI
    </span>
  );
}
